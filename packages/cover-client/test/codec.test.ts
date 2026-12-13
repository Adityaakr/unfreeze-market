import { address, getAddressDecoder, getAddressEncoder, verifySignature } from "@solana/kit";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

import {
  accountDiscriminator,
  decodePolicy,
  decodePool,
  decodePosition,
  decodeSeries,
  decodeStock,
  dropPpb,
  ed25519VerifyInstruction,
  encodeStock,
  instructionDiscriminator,
  maxPayout,
  payout,
  quoteMessage,
  signedQuoteFromJson,
  signedQuoteToJson,
  seriesWindow,
  type InstructionName,
} from "../src";
import idl from "../src/idl/gap_cover.json" with { type: "json" };
import { createQuoteSigner, parseSecret, signQuote } from "../src/server";

const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const k = (n: number) => getAddressDecoder().decode(new Uint8Array(32).fill(n));

describe("quote message", () => {
  it("matches the Rust golden vector byte for byte", () => {
    const m = quoteMessage(
      {
        pool: k(2),
        series: k(3),
        buyer: k(4),
        stock: "NVDA",
        notional: 10_000_000_000n,
        strikeBps: 1_000,
        widthBps: 500,
        premium: 12_345_678n,
        expiry: 1_765_000_600n,
        nonce: 42n,
      },
      k(1),
    );
    expect(m.length).toBe(180);
    expect(hex(m)).toBe(
      "554e46525a435631" +
        "01".repeat(32) +
        "02".repeat(32) +
        "03".repeat(32) +
        "04".repeat(32) +
        "4e56444100000000" +
        "00e40b5402000000" +
        "e803" +
        "f401" +
        "4e61bc0000000000" +
        "98c5336900000000" +
        "2a00000000000000",
    );
  });

  it("signs, verifies and survives the JSON round trip", async () => {
    const signer = await createQuoteSigner(
      JSON.stringify(Array.from({ length: 32 }, (_, i) => i + 1)),
    );
    const terms = {
      pool: k(2),
      series: k(3),
      buyer: k(4),
      stock: "TSLA",
      notional: 5n,
      strikeBps: 100,
      widthBps: 200,
      premium: 1n,
      expiry: 2n,
      nonce: 18446744073709551615n,
    };
    const q = await signQuote(signer, terms);
    const back = signedQuoteFromJson(JSON.parse(JSON.stringify(signedQuoteToJson(q))));
    expect(back).toEqual(q);
    const pub = await crypto.subtle.importKey(
      "raw",
      Uint8Array.from(getAddressEncoder().encode(signer.address)),
      "Ed25519",
      true,
      ["verify"],
    );
    expect(await verifySignature(pub, q.signature as never, quoteMessage(terms))).toBe(true);

    const ix = ed25519VerifyInstruction(q.signer, q.signature, quoteMessage(terms));
    const d = ix.data!;
    const v = new DataView(d.buffer, d.byteOffset);
    expect(d[0]).toBe(1);
    expect([2, 4, 6, 8, 10, 12, 14].map((o) => v.getUint16(o, true))).toEqual([
      48, 0xffff, 16, 0xffff, 112, 180, 0xffff,
    ]);
    expect(hex(d.slice(16, 48))).toBe(
      hex(Uint8Array.from(getAddressEncoder().encode(signer.address))),
    );
    expect(hex(d.slice(48, 112))).toBe(hex(q.signature));
    expect(d.length).toBe(112 + 180);
  });

  it("parses base58 and JSON secrets", () => {
    expect(parseSecret("[" + Array(64).fill(1).join(",") + "]").length).toBe(64);
    expect(() => parseSecret("[1,2,3]")).toThrow();
  });
});

describe("IDL agreement", () => {
  it("uses Anchor's sha256 discriminators", () => {
    for (const i of idl.instructions) {
      const want = createHash("sha256").update(`global:${i.name}`).digest().subarray(0, 8);
      expect(hex(instructionDiscriminator(i.name as InstructionName))).toBe(hex(want));
    }
    for (const a of idl.accounts) {
      const want = createHash("sha256").update(`account:${a.name}`).digest().subarray(0, 8);
      expect(hex(accountDiscriminator(a.name as never))).toBe(hex(want));
    }
  });

  // Encode an account from the IDL's own field list with a distinct value per
  // field, then decode it with the hand-written decoder: any order or width
  // mismatch shows up as a wrong value.
  type T = string | { array: [T, number] } | { defined: { name: string } };
  const types = Object.fromEntries(idl.types.map((t) => [t.name, t.type])) as Record<
    string,
    { kind: string; fields?: { name: string; type: T }[] }
  >;
  let counter = 0;
  function enc(t: T, out: number[]): unknown {
    counter++;
    const n = counter;
    const le = (v: bigint, w: number) => {
      for (let i = 0; i < w; i++) out.push(Number((v >> BigInt(8 * i)) & 0xffn));
    };
    if (t === "pubkey") {
      const b = new Uint8Array(32).fill(n % 250);
      out.push(...b);
      return getAddressDecoder().decode(b);
    }
    if (t === "u64" || t === "i64") return (le(BigInt(n) * 1_000_003n, 8), BigInt(n) * 1_000_003n);
    if (t === "u32") return (le(BigInt(n), 4), n);
    if (t === "u16") return (le(BigInt(n), 2), n);
    if (t === "u8") return (le(BigInt(n), 1), n);
    if (t === "bool") return (out.push(1), true);
    if (typeof t === "object" && "array" in t) {
      const [inner, len] = t.array;
      if (inner === "u8") {
        const s = "S" + String(n).padStart(3, "0");
        const b = encodeStock(s);
        out.push(...b);
        return s;
      }
      return Array.from({ length: len }, () => enc(inner, out));
    }
    if (typeof t === "object" && "defined" in t) {
      const def = types[t.defined.name]!;
      if (def.kind === "enum") return (out.push(1), "frozen");
      return Object.fromEntries(def.fields!.map((f) => [camel(f.name), enc(f.type, out)]));
    }
    throw new Error(`type ${JSON.stringify(t)}`);
  }
  const camel = (s: string) => s.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());

  it.each([
    ["Pool", decodePool],
    ["Series", decodeSeries],
    ["Policy", decodePolicy],
    ["UnderwriterPosition", decodePosition],
  ] as const)("decodes %s in IDL field order", (name, decode) => {
    const out: number[] = [...accountDiscriminator(name)];
    const want = enc({ defined: { name } }, out) as Record<string, unknown>;
    const got = decode(Uint8Array.from(out)) as unknown as Record<string, unknown>;
    expect(Object.keys(got).sort()).toEqual(Object.keys(want).sort());
    for (const key of Object.keys(want)) {
      if (key === "caps") {
        expect(got.caps).toEqual(want.caps);
      } else {
        expect([key, got[key]]).toEqual([key, want[key]]);
      }
    }
  });

  it("refuses another account type", () => {
    expect(() => decodePool(new Uint8Array(400))).toThrow(/not a gap_cover Pool/);
  });
});

describe("payout math (mirrors state.rs tests)", () => {
  const n = 1_000_000_000n;
  it("has the put-spread shape", () => {
    expect(payout(n, 1000, 1000, 0n)).toBe(0n);
    expect(payout(n, 1000, 1000, 100_000_000n)).toBe(0n);
    expect(payout(n, 1000, 1000, 150_000_000n)).toBe(50_000_000n);
    expect(payout(n, 1000, 1000, 200_000_000n)).toBe(100_000_000n);
    expect(payout(n, 1000, 1000, 900_000_000n)).toBe(100_000_000n);
    expect(maxPayout(n, 1000)).toBe(100_000_000n);
  });
  it("measures the drop from the reference close", () => {
    expect(dropPpb(180_000_000n, 162_000_000n)).toBe(100_000_000n);
    expect(dropPpb(180_000_000n, 200_000_000n)).toBe(0n);
  });
});

describe("tickers", () => {
  it("round-trip and reject junk", () => {
    expect(decodeStock(encodeStock("nvda"))).toBe("NVDA");
    expect(() => encodeStock("TOOLONGTICKER")).toThrow();
  });
});

describe("series window (engine calendar)", () => {
  const u = (s: string) => Date.parse(s) / 1000;
  it("finds the weekend in progress (EST)", () => {
    // Sunday 13 Dec 2026: frozen since Fri 11 Dec 20:00 EST.
    expect(seriesWindow(u("2026-12-13T12:00:00Z"))).toEqual({
      freezeTs: u("2026-12-12T01:00:00Z"),
      t1Ts: u("2026-12-14T02:00:00Z"), // Sun 21:00 ET under 23/5
      settleTs: u("2026-12-14T14:30:00Z"),
    });
  });
  it("rolls to the next weekend after Monday's open, and handles EDT", () => {
    expect(seriesWindow(u("2026-12-14T15:00:00Z")).freezeTs).toBe(u("2026-12-19T01:00:00Z"));
    expect(seriesWindow(u("2026-07-08T12:00:00Z"))).toEqual({
      freezeTs: u("2026-07-11T00:00:00Z"),
      t1Ts: u("2026-07-13T00:00:00Z"),
      settleTs: u("2026-07-13T13:30:00Z"),
    });
  });
  it("Friday before the freeze belongs to that weekend", () => {
    expect(seriesWindow(u("2026-12-11T20:00:00Z")).freezeTs).toBe(u("2026-12-12T01:00:00Z"));
  });
});

it("program address is the deployed id", () => {
  expect(idl.address).toBe(address("8drrAqAg5nXsNYAXkKJVdbE9ac82wNQsaQz5rZuvXXYc"));
});
