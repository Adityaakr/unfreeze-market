import { describe, expect, it } from "vitest";
import { TtlCache } from "../src/cache";
import { assertNoKey, sanitizeSample } from "../src/sanitize";

describe("TtlCache", () => {
  it("serves a fresh value without calling again", async () => {
    let t = 0;
    const c = new TtlCache({ now: () => t });
    let calls = 0;
    const fn = async () => ++calls;
    expect(await c.get("k", 1000, fn)).toBe(1);
    t = 500;
    expect(await c.get("k", 1000, fn)).toBe(1);
    expect(calls).toBe(1);
    expect(c.stats.hits).toBe(1);
  });

  it("de-duplicates concurrent misses", async () => {
    const c = new TtlCache();
    let calls = 0;
    const fn = () => new Promise<number>((r) => setTimeout(() => r(++calls), 5));
    const [a, b] = await Promise.all([c.get("k", 1000, fn), c.get("k", 1000, fn)]);
    expect([a, b]).toEqual([1, 1]);
    expect(calls).toBe(1);
  });

  it("serves stale while one refresh runs, then the new value", async () => {
    let t = 0;
    const c = new TtlCache({ now: () => t });
    let n = 0;
    const fn = async () => ++n;
    await c.get("k", 100, fn);
    t = 200;
    expect(await c.get("k", 100, fn)).toBe(1); // stale served
    await new Promise((r) => setTimeout(r, 0));
    expect(await c.get("k", 100, fn)).toBe(2);
  });

  it("keeps the old value when a refresh fails", async () => {
    let t = 0;
    const c = new TtlCache({ now: () => t });
    await c.get("k", 100, async () => "ok");
    t = 200;
    expect(await c.get("k", 100, async () => Promise.reject(new Error("429")))).toBe("ok");
    await new Promise((r) => setTimeout(r, 0));
    expect(c.stats.errors).toBe(1);
    expect(await c.get("k", 100, async () => "new")).toBe("ok"); // still stale, refresh started
    await new Promise((r) => setTimeout(r, 0));
    expect(await c.get("k", 100, async () => "unused")).toBe("new");
  });

  it("throws on a cold failure and does not cache it", async () => {
    const c = new TtlCache();
    await expect(c.get("k", 100, async () => Promise.reject(new Error("boom")))).rejects.toThrow(
      "boom",
    );
    expect(c.size).toBe(0);
  });

  it("drops values older than ttl + maxStale instead of serving them", async () => {
    let t = 0;
    const c = new TtlCache({ now: () => t, maxStaleMs: 1000 });
    await c.get("k", 100, async () => "old");
    t = 5000;
    expect(await c.get("k", 100, async () => "fresh")).toBe("fresh");
  });

  it("evicts the oldest entries past maxEntries", async () => {
    let t = 0;
    const c = new TtlCache({ now: () => t, maxEntries: 2 });
    for (const k of ["a", "b", "c"]) {
      t++;
      await c.get(k, 1000, async () => k);
    }
    expect(c.size).toBe(2);
    expect(c.age("a")).toBeNull();
  });
});

describe("sanitizeSample", () => {
  it("cuts arrays and long strings and marks what was dropped", () => {
    const out = sanitizeSample(
      { a: [1, 2, 3, 4], s: "x".repeat(300) },
      { maxItems: 2, maxString: 10 },
    ) as {
      a: unknown[];
      s: string;
    };
    expect(out.a).toEqual([1, 2, "… 2 more"]);
    expect(out.s.startsWith("xxxxxxxxxx…")).toBe(true);
  });

  it("removes credential-looking fields", () => {
    const out = sanitizeSample({ api_key: "k", x_cg_pro_api_key: "k", price: 1 }) as Record<
      string,
      unknown
    >;
    expect(out).toEqual({ price: 1 });
  });

  it("caps nesting depth", () => {
    const deep = { a: { b: { c: { d: 1 } } } };
    expect(sanitizeSample(deep, { maxDepth: 2 })).toEqual({ a: { b: "{…}" } });
  });

  it("assertNoKey refuses text with the key", () => {
    expect(() => assertNoKey('{"x":"CG-secret-123"}', "CG-secret-123")).toThrow();
    expect(() => assertNoKey('{"x":1}', "CG-secret-123")).not.toThrow();
  });
});
