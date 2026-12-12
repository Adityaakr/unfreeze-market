import { getAddressEncoder, type Address } from "@solana/kit";

import { buyCoverArgsEncoder, encodeStock, type BuyCoverArgs } from "./codec";
import { DOMAIN, GAP_COVER_PROGRAM_ADDRESS, QUOTE_LEN } from "./constants";

/** The terms a quote signs; the same bytes the program rebuilds in buy_cover. */
export interface QuoteTerms extends BuyCoverArgs {
  pool: Address;
  series: Address;
  buyer: Address;
  stock: string;
}

/**
 * The 180-byte message: "UNFRZCV1" | program | pool | series | buyer | stock[8]
 * | notional u64 | strike_bps u16 | width_bps u16 | premium u64 | expiry i64 | nonce u64,
 * little-endian. Mirrors programs/gap-cover/src/quote.rs.
 */
export function quoteMessage(
  t: QuoteTerms,
  program: Address = GAP_COVER_PROGRAM_ADDRESS,
): Uint8Array {
  const a = getAddressEncoder();
  const parts: Uint8Array[] = [
    DOMAIN,
    Uint8Array.from(a.encode(program)),
    Uint8Array.from(a.encode(t.pool)),
    Uint8Array.from(a.encode(t.series)),
    Uint8Array.from(a.encode(t.buyer)),
    encodeStock(t.stock),
    Uint8Array.from(
      buyCoverArgsEncoder.encode({
        notional: t.notional,
        strikeBps: t.strikeBps,
        widthBps: t.widthBps,
        premium: t.premium,
        expiry: t.expiry,
        nonce: t.nonce,
      }),
    ),
  ];
  const out = new Uint8Array(QUOTE_LEN);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  if (o !== QUOTE_LEN) throw new Error(`quote message is ${o} bytes, expected ${QUOTE_LEN}`);
  return out;
}

/** A quote as it travels from the server to the browser: bigints as decimal strings. */
export interface SignedQuoteJson {
  pool: string;
  series: string;
  buyer: string;
  stock: string;
  notional: string;
  strikeBps: number;
  widthBps: number;
  premium: string;
  expiry: string;
  nonce: string;
  /** Quote signer public key (base58). */
  signer: string;
  /** ed25519 signature over quoteMessage(terms), base64. */
  signature: string;
}

export interface SignedQuote {
  terms: QuoteTerms;
  signer: Address;
  signature: Uint8Array;
}

export function signedQuoteToJson(q: SignedQuote): SignedQuoteJson {
  const t = q.terms;
  return {
    pool: t.pool,
    series: t.series,
    buyer: t.buyer,
    stock: t.stock,
    notional: t.notional.toString(),
    strikeBps: t.strikeBps,
    widthBps: t.widthBps,
    premium: t.premium.toString(),
    expiry: t.expiry.toString(),
    nonce: t.nonce.toString(),
    signer: q.signer,
    signature: toBase64(q.signature),
  };
}

export function signedQuoteFromJson(j: SignedQuoteJson): SignedQuote {
  return {
    terms: {
      pool: j.pool as Address,
      series: j.series as Address,
      buyer: j.buyer as Address,
      stock: j.stock,
      notional: BigInt(j.notional),
      strikeBps: j.strikeBps,
      widthBps: j.widthBps,
      premium: BigInt(j.premium),
      expiry: BigInt(j.expiry),
      nonce: BigInt(j.nonce),
    },
    signer: j.signer as Address,
    signature: fromBase64(j.signature),
  };
}

export function toBase64(b: Uint8Array): string {
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s);
}

export function fromBase64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
