import Decimal from "decimal.js";

/** One Decimal configuration for every money calculation in the engine. */
export const D = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_EVEN });
export type Dec = InstanceType<typeof D>;
/** Anything a Decimal can be built from. Money inputs should be strings to avoid float drift. */
export type DecLike = Dec | string | number;

export const dec = (v: DecLike): Dec => (v instanceof D ? v : new D(v));
export const ZERO = new D(0);
export const ONE = new D(1);

export function sum(values: Iterable<DecLike>): Dec {
  let s = ZERO;
  for (const v of values) s = s.plus(dec(v));
  return s;
}

export function minDec(a: DecLike, b: DecLike): Dec {
  return D.min(dec(a), dec(b));
}

export function maxDec(a: DecLike, b: DecLike): Dec {
  return D.max(dec(a), dec(b));
}

export function clampDec(v: DecLike, lo: DecLike, hi: DecLike): Dec {
  return D.min(D.max(dec(v), dec(lo)), dec(hi));
}
