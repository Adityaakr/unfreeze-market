import { describe, expect, it } from "vitest";
import {
  checkpoints,
  currentOrNextFreeze,
  effectiveMultiplier,
  etToUnix,
  freezeWindowsBetween,
  hasPendingMultiplierChange,
  isEtDst,
  isFeedFrozen,
  isTradingDay,
  nextTradingDay,
  previousTradingDay,
  rawToUiAmount,
  toPerShare,
  tradingSession,
  uiToRawAmount,
  unixToEt,
} from "../src";

const utc = (s: string): number => Date.parse(s) / 1000;

describe("units", () => {
  // Recorded mint state of NVDAx (Token-2022 scaledUiAmountConfig) on 2026-12-12.
  const nvdax = {
    multiplier: "1.001701196801074",
    newMultiplier: "1.0028200945446666",
    newMultiplierEffectiveTimestamp: 1796175000,
  };

  it("uses the new multiplier once it is effective", () => {
    expect(effectiveMultiplier(nvdax, 1796174999).toString()).toBe("1.001701196801074");
    expect(effectiveMultiplier(nvdax, 1796175000).toString()).toBe("1.0028200945446666");
    expect(effectiveMultiplier(null, 0).toString()).toBe("1");
    expect(
      effectiveMultiplier(
        { multiplier: "1", newMultiplier: "1", newMultiplierEffectiveTimestamp: 0 },
        1797108650,
      ).toString(),
    ).toBe("1");
  });

  it("rejects a non-positive multiplier", () => {
    expect(() =>
      effectiveMultiplier(
        { multiplier: "0", newMultiplier: "0", newMultiplierEffectiveTimestamp: 0 },
        1,
      ),
    ).toThrow();
  });

  it("flags a pending multiplier change", () => {
    expect(hasPendingMultiplierChange(nvdax, 1796174000)).toBe(true);
    expect(hasPendingMultiplierChange(nvdax, 1797108650)).toBe(false);
    expect(hasPendingMultiplierChange(undefined, 1)).toBe(false);
  });

  it("converts raw and UI amounts", () => {
    const ui = rawToUiAmount("1000000000", 8, "1.0028200945446666");
    expect(ui.toString()).toBe("10.028200945446666");
    expect(uiToRawAmount(ui, 8, "1.0028200945446666").toString()).toBe("1000000000");
    expect(uiToRawAmount("1", 8, "1.0028200945446666").toString()).toBe("99718783");
  });

  it("divides only raw-basis prices", () => {
    expect(toPerShare("128.36", "raw", "1.0028").toFixed(4)).toBe("128.0016");
    expect(toPerShare("128.36", "ui", "1.0028").toString()).toBe("128.36");
    expect(toPerShare("128.36", "share").toString()).toBe("128.36");
  });
});

describe("calendar", () => {
  it("knows DST edges", () => {
    expect(isEtDst({ year: 2026, month: 3, day: 8 }, 3 * 60)).toBe(true);
    expect(isEtDst({ year: 2026, month: 3, day: 8 }, 60)).toBe(false);
    expect(isEtDst({ year: 2026, month: 11, day: 1 }, 60)).toBe(true);
    expect(isEtDst({ year: 2026, month: 11, day: 1 }, 3 * 60)).toBe(false);
    expect(isEtDst({ year: 2026, month: 12, day: 13 }, 0)).toBe(false);
    expect(isEtDst({ year: 2027, month: 7, day: 1 }, 0)).toBe(true);
  });

  it("converts ET to UTC both ways", () => {
    expect(etToUnix({ year: 2026, month: 12, day: 13 }, 20 * 60)).toBe(utc("2026-12-14T01:00:00Z"));
    expect(etToUnix({ year: 2026, month: 7, day: 10 }, 20 * 60)).toBe(utc("2026-07-11T00:00:00Z"));
    const r = unixToEt(utc("2026-12-14T14:30:00Z"));
    expect(r).toEqual({ date: { year: 2026, month: 12, day: 14 }, minutes: 9 * 60 + 30 });
    const s = unixToEt(utc("2026-07-11T00:00:00Z"));
    expect(s).toEqual({ date: { year: 2026, month: 7, day: 10 }, minutes: 20 * 60 });
  });

  it("knows trading days and holidays", () => {
    expect(isTradingDay({ year: 2026, month: 12, day: 11 })).toBe(true);
    expect(isTradingDay({ year: 2026, month: 12, day: 12 })).toBe(false);
    expect(isTradingDay({ year: 2026, month: 12, day: 25 })).toBe(false);
    expect(isTradingDay({ year: 2027, month: 3, day: 26 })).toBe(false);
    expect(isTradingDay({ year: 2027, month: 7, day: 5 })).toBe(false);
    expect(nextTradingDay({ year: 2026, month: 12, day: 24 })).toEqual({
      year: 2026,
      month: 12,
      day: 28,
    });
    expect(previousTradingDay({ year: 2027, month: 1, day: 4 })).toEqual({
      year: 2026,
      month: 12,
      day: 31,
    });
    expect(() => isTradingDay({ year: 2030, month: 1, day: 2 })).toThrow();
  });

  it("gives session times with early closes", () => {
    const s = tradingSession({ year: 2026, month: 12, day: 24 })!;
    expect(s.earlyClose).toBe(true);
    expect(s.close).toBe(utc("2026-12-24T18:00:00Z"));
    expect(s.open).toBe(utc("2026-12-24T14:30:00Z"));
    expect(tradingSession({ year: 2026, month: 12, day: 25 })).toBeNull();
  });

  it("resolves this weekend's checkpoints (spec fixed clock)", () => {
    const now = 1797108650; // Sat 2026-12-12 20:50 UTC
    const c = checkpoints(now);
    expect(c.phase).toBe("frozen");
    expect(c.window.freezeStart).toBe(utc("2026-12-12T01:00:00Z")); // Fri 20:00 ET
    expect(c.window.t1).toBe(utc("2026-12-14T02:00:00Z")); // Sun 21:00 ET (23/5) = Mon 07:30 IST
    expect(c.window.t2).toBe(utc("2026-12-14T14:30:00Z")); // Mon 09:30 ET = Mon 20:00 IST
    expect(c.window.closedDays).toEqual(["2026-12-12", "2026-12-13"]);
    expect(isFeedFrozen(now)).toBe(true);
  });

  it("moves through the phases", () => {
    expect(checkpoints(utc("2026-12-11T15:00:00Z")).phase).toBe("open");
    expect(checkpoints(utc("2026-12-14T03:00:00Z")).phase).toBe("between-t1-t2");
    // After T2 the next weekend is the window.
    expect(currentOrNextFreeze(utc("2026-12-14T15:00:00Z")).freezeStart).toBe(
      utc("2026-12-19T01:00:00Z"),
    );
    expect(isFeedFrozen(utc("2026-12-15T12:00:00Z"))).toBe(false);
  });

  it("moves T1 and T2 for holidays", () => {
    // Christmas Friday 2026: freeze from Thu Dec 24 20:00 ET to Sun 21:00, open Mon Dec 28.
    const xmas = currentOrNextFreeze(utc("2026-12-24T12:00:00Z"));
    expect(xmas.freezeStart).toBe(utc("2026-12-25T01:00:00Z"));
    expect(xmas.t1).toBe(utc("2026-12-28T02:00:00Z"));
    expect(xmas.t2).toBe(utc("2026-12-28T14:30:00Z"));
    // MLK Monday 2027: T1 Mon Jan 18 21:00 ET, T2 Tue Jan 19 09:30 ET.
    const mlk = currentOrNextFreeze(utc("2027-01-16T12:00:00Z"));
    expect(mlk.t1).toBe(utc("2027-01-19T02:00:00Z"));
    expect(mlk.t2).toBe(utc("2027-01-19T14:30:00Z"));
    // Before 23/5 (6 Dec 2026) the reopen was 20:00 ET. A weekday holiday mid-week (Thanksgiving Thu) is a freeze too.
    const tg = currentOrNextFreeze(utc("2026-11-25T12:00:00Z"));
    expect(tg.freezeStart).toBe(utc("2026-11-26T01:00:00Z"));
    expect(tg.t1).toBe(utc("2026-11-27T01:00:00Z"));
    expect(tg.t2).toBe(utc("2026-11-27T14:30:00Z"));
  });

  it("reopens at 21:00 ET from the 23/5 switch on 6 Dec 2026", () => {
    expect(currentOrNextFreeze(utc("2026-11-28T12:00:00Z")).t1).toBe(utc("2026-11-30T01:00:00Z")); // Sun 29 Nov 20:00 ET
    expect(currentOrNextFreeze(utc("2026-12-05T12:00:00Z")).t1).toBe(utc("2026-12-07T02:00:00Z")); // Sun 6 Dec 21:00 ET
    expect(checkpoints(utc("2026-12-14T01:30:00Z")).phase).toBe("frozen"); // Sun 20:30 ET: still frozen
  });

  it("handles the DST change inside a weekend", () => {
    // Nov 1 2026 DST ends: Fri Oct 30 20:00 EDT, Sun Nov 1 20:00 EST.
    const w = currentOrNextFreeze(utc("2026-10-31T12:00:00Z"));
    expect(w.freezeStart).toBe(utc("2026-10-31T00:00:00Z"));
    expect(w.t1).toBe(utc("2026-11-02T01:00:00Z"));
    expect(w.t2).toBe(utc("2026-11-02T14:30:00Z"));
  });

  it("lists freeze windows in a range", () => {
    const ws = freezeWindowsBetween(utc("2026-11-01T00:00:00Z"), utc("2026-12-01T00:00:00Z"));
    // Nov 6, 13, 20, Thanksgiving (Nov 25 eve), 27 => five starts.
    expect(ws.map((w) => w.lastTradingDay.day)).toEqual([6, 13, 20, 25, 27]);
  });
});
