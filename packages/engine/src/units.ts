import { D, dec, type Dec, type DecLike } from "./decimal";

/** Token-2022 Scaled UI Amount extension state, as read from the mint (jsonParsed). */
export interface ScaledUiConfig {
  multiplier: DecLike;
  newMultiplier: DecLike;
  /** Unix seconds. 0 when no change is scheduled. */
  newMultiplierEffectiveTimestamp: number;
}

/** The multiplier in force at `nowSec`: the new one once its effective time has passed. */
export function effectiveMultiplier(cfg: ScaledUiConfig | null | undefined, nowSec: number): Dec {
  if (!cfg) return new D(1);
  const useNew =
    cfg.newMultiplierEffectiveTimestamp > 0 && nowSec >= cfg.newMultiplierEffectiveTimestamp;
  const m = dec(useNew ? cfg.newMultiplier : cfg.multiplier);
  if (m.lte(0)) throw new Error("multiplier must be positive");
  return m;
}

/** True when a different multiplier is scheduled to take effect after `nowSec` (flag it on screen). */
export function hasPendingMultiplierChange(
  cfg: ScaledUiConfig | null | undefined,
  nowSec: number,
): boolean {
  if (!cfg) return false;
  return (
    cfg.newMultiplierEffectiveTimestamp > nowSec && !dec(cfg.newMultiplier).eq(dec(cfg.multiplier))
  );
}

/** Raw integer amount (base units) to the scaled UI amount shown to users: raw / 10^decimals x multiplier. */
export function rawToUiAmount(raw: DecLike, decimals: number, multiplier: DecLike): Dec {
  return dec(raw).div(new D(10).pow(decimals)).mul(dec(multiplier));
}

/** Scaled UI amount back to raw base units, rounded down (instructions take whole base units). */
export function uiToRawAmount(ui: DecLike, decimals: number, multiplier: DecLike): Dec {
  return dec(ui).div(dec(multiplier)).mul(new D(10).pow(decimals)).floor();
}

/**
 * The basis a price is quoted in.
 * - "share": already per share (perps, CoinGecko UI-unit token prices).
 * - "ui": per scaled UI token, which is one share.
 * - "raw": per unscaled token (pool reserve maths, some oracles); one raw token = multiplier shares.
 */
export type PriceBasis = "share" | "ui" | "raw";

/** Convert a quote to a per-share price. Only raw-basis prices are divided by the multiplier. */
export function toPerShare(price: DecLike, basis: PriceBasis, multiplier: DecLike = 1): Dec {
  const p = dec(price);
  if (basis === "raw") return p.div(dec(multiplier));
  return p;
}
