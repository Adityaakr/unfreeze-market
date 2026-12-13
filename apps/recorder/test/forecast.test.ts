import { describe, expect, it } from "vitest";
import { canonicalJson } from "@unfreeze/engine";
import { forecastView, sha256Hex, type StoredForecast } from "../src/forecast";

const body = canonicalJson({
  kind: "unfreeze-forecast",
  stocks: [{ asset: "NVDA" }],
  loans: [{ account: "x" }],
});
const stored: StoredForecast = {
  cutoff: new Date("2026-12-14T00:15:00Z"),
  t1: new Date("2026-12-14T02:00:00Z"),
  t2: new Date("2026-12-14T14:30:00Z"),
  reveal_at: new Date("2026-12-14T02:30:00Z"),
  sha256: sha256Hex(body),
  body,
  created_at: new Date("2026-12-14T00:15:40Z"),
};

describe("forecast view", () => {
  it("withholds the per-loan rows until the reveal", () => {
    const before = forecastView(stored, new Date("2026-12-14T01:00:00Z"));
    expect(before.revealed).toBe(false);
    expect(before.file.loans).toBeNull();
    expect(before.raw).toBeNull();
    expect(before.sha256).toBe(sha256Hex(body));
    const after = forecastView(stored, new Date("2026-12-14T02:31:00Z"));
    expect(after.revealed).toBe(true);
    expect(after.file.loans).toEqual([{ account: "x" }]);
    expect(after.raw).toContain("/api/forecast/raw?cutoff=2026-12-14T00:15:00.000Z");
  });
});
