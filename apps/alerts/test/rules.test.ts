import { describe, expect, it } from "vitest";
import { composeMessage, decide, linksFor, pickLoan, type LoanSnapshot, type Rule } from "../src/rules";
import { checkWebhookUrl, isPrivateAddress } from "../src/webhook";
import { inFreezeWindow } from "../src/schedule";

function loan(id: string, shadow: number | null, opts: Partial<LoanSnapshot> = {}): LoanSnapshot {
  return {
    id,
    protocol: "kamino",
    marketName: "Kamino xStocks",
    owner: "UnsfpGYSj9aBBtvE4Bvn7XHMmv8C258rJr28pKuuSYR",
    collateral: [{ symbol: "NVDAx", isStock: true, shadow: 180, oracle: 185, grade: "A" }],
    debt: [{ symbol: "USDC", amount: 1000, valueUsd: 1000 }],
    debtUsd: 1000,
    health: { now: 1.3, shadow, conservative: shadow === null ? null : shadow - 0.03 },
    lowConfidence: false,
    probability: { t1: { p: 0.04 }, t2: { p: 0.12 } },
    fixes: [{ kind: "repay-from-wallet", feasible: true, amountUsd: 120, amountToken: 120, asset: "USDC", costUsd: 0.01, healthAfter: 1.25 }],
    bindingCheckpoint: "T2",
    ...opts,
  };
}

const rule = (o: Partial<Rule> = {}): Rule => ({
  id: "r1",
  wallet: "UnsfpGYSj9aBBtvE4Bvn7XHMmv8C258rJr28pKuuSYR",
  loan: null,
  metric: "health_shadow",
  threshold: 1.1,
  target: 1.25,
  state: "armed",
  lastFiredAt: null,
  ...o,
});
const now = new Date("2026-12-13T12:00:00Z");

describe("decide", () => {
  it("fires once when projected health crosses under the line", () => {
    expect(decide(rule(), [loan("a", 1.2)], now, 6).action).toBe("none");
    const d = decide(rule(), [loan("a", 1.2), loan("b", 1.05)], now, 6);
    expect(d.action).toBe("fire");
    expect(d.loan?.id).toBe("b");
  });
  it("stays quiet while fired, reminds after the reminder window, re-arms with a margin", () => {
    const fired = rule({ state: "fired", lastFiredAt: new Date(now.getTime() - 3600_000) });
    expect(decide(fired, [loan("a", 1.05)], now, 6).action).toBe("none");
    expect(decide(fired, [loan("a", 1.05)], new Date(now.getTime() + 6 * 3600_000), 6).action).toBe("remind");
    expect(decide(fired, [loan("a", 1.11)], now, 6).action).toBe("none");
    expect(decide(fired, [loan("a", 1.13)], now, 6).action).toBe("clear");
  });
  it("watches only the named loan", () => {
    expect(decide(rule({ loan: "a" }), [loan("a", 1.2), loan("b", 1.0)], now, 6).action).toBe("none");
    expect(decide(rule({ loan: "zz" }), [loan("a", 1.0)], now, 6)).toMatchObject({ action: "none", reason: "loan not found (repaid?)" });
  });
  it("never fires on a grade C shadow or a missing number", () => {
    expect(decide(rule(), [loan("a", 1.0, { lowConfidence: true })], now, 6).action).toBe("none");
    expect(decide(rule(), [loan("a", null)], now, 6).action).toBe("none");
  });
  it("p_liq uses the larger of T1 and T2 and fires above the line", () => {
    const r = rule({ metric: "p_liq", threshold: 0.1 });
    expect(pickLoan(r, [loan("a", 1.2)])?.value).toBe(0.12);
    expect(decide(r, [loan("a", 1.2)], now, 6).action).toBe("fire");
    expect(decide(rule({ metric: "p_liq", threshold: 0.2 }), [loan("a", 1.2)], now, 6).action).toBe("none");
  });
});

describe("messages and links", () => {
  it("carries the Action link, the Blink link and the fix", () => {
    const l = linksFor("https://unfreeze-market.vercel.app", "W1", "kamino:abc", 1.25);
    expect(l.action).toBe("https://unfreeze-market.vercel.app/api/actions/fix?wallet=W1&loan=kamino%3Aabc&target=1.25");
    expect(l.blink).toContain("https://dial.to/?action=solana-action%3Ahttps%3A%2F%2Funfreeze-market.vercel.app%2Fapi%2Factions%2Ffix");
    const m = composeMessage("fired", rule(), loan("a", 1.05), 1.05, l);
    expect(m.title).toBe("Alert: NVDAx loan on Kamino xStocks");
    expect(m.body).toContain("Projected health at the shadow price: 1.05 (rule: health at shadow under 1.10)");
    expect(m.body).toContain("repay 120 USDC");
    expect(m.body).toContain(l.blink);
    expect(m.body).toContain("CoinGecko");
    expect(composeMessage("cleared", rule(), loan("a", 1.2), 1.2, l).body).not.toContain("dial.to");
  });
});

describe("webhook guard", () => {
  it("allows public https only", () => {
    expect(checkWebhookUrl("https://hooks.slack.com/services/x").ok).toBe(true);
    for (const bad of ["http://example.com", "https://127.0.0.1/x", "https://10.0.0.2", "https://localhost/x", "https://u:p@example.com", "https://postgres.railway.internal", "nope"])
      expect(checkWebhookUrl(bad).ok, bad).toBe(false);
    expect(isPrivateAddress("169.254.169.254")).toBe(true);
    expect(isPrivateAddress("::ffff:192.168.1.1")).toBe(true);
    expect(isPrivateAddress("8.8.8.8")).toBe(false);
  });
});

describe("schedule", () => {
  it("is in the minute window from Fri 19:00 ET to Mon 10:30 ET", () => {
    expect(inFreezeWindow(new Date("2026-12-13T06:00:00Z"))).toBe(true); // Sun
    expect(inFreezeWindow(new Date("2026-12-14T15:00:00Z"))).toBe(true); // Mon 10:00 ET
    expect(inFreezeWindow(new Date("2026-12-14T16:00:00Z"))).toBe(false); // Mon 11:00 ET
    expect(inFreezeWindow(new Date("2026-12-11T23:30:00Z"))).toBe(false); // Fri 18:30 ET
  });
});
