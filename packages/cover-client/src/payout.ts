// Payout math, mirroring programs/gap-cover/src/state.rs exactly (bigint, floor division).
import type { Policy, Series } from "./codec";

const PPB = 1_000_000_000n;

/** Fall from reference close to settlement, parts per billion; 0 if the price rose. */
export function dropPpb(referenceClose: bigint, settlementPrice: bigint): bigint {
  if (referenceClose === 0n || settlementPrice >= referenceClose) return 0n;
  return ((referenceClose - settlementPrice) * PPB) / referenceClose;
}

/** N * min(max(drop - K, 0), W). */
export function payout(
  notional: bigint,
  strikeBps: number,
  widthBps: number,
  drop: bigint,
): bigint {
  const k = BigInt(strikeBps) * 100_000n;
  const w = BigInt(widthBps) * 100_000n;
  let covered = drop > k ? drop - k : 0n;
  if (covered > w) covered = w;
  return (notional * covered) / PPB;
}

/** The reserve a policy locks at purchase: N * W. */
export function maxPayout(notional: bigint, widthBps: number): bigint {
  return (notional * BigInt(widthBps)) / 10_000n;
}

/** What a settled policy pays (0 before settlement; the premium back if the series was voided). */
export function policyPayout(
  policy: Pick<Policy, "notional" | "strikeBps" | "widthBps" | "premium">,
  series: Series,
): bigint {
  if (series.status === "void") return policy.premium;
  if (series.status !== "settled") return 0n;
  return payout(
    policy.notional,
    policy.strikeBps,
    policy.widthBps,
    dropPpb(series.referenceClose, series.settlementPrice),
  );
}

/** Payout curve for charts: drop (as a fraction) -> payout in USDC base units. */
export function payoutCurve(
  notional: bigint,
  strikeBps: number,
  widthBps: number,
  points = 41,
  maxDrop = 0.4,
) {
  const out: { drop: number; payout: bigint }[] = [];
  for (let i = 0; i < points; i++) {
    const drop = (maxDrop * i) / (points - 1);
    out.push({
      drop,
      payout: payout(notional, strikeBps, widthBps, BigInt(Math.round(drop * 1e9))),
    });
  }
  return out;
}
