// Exact port of Jupiter Lend's TickMath.getRatioAtTick (vault ticks encode debt/collateral
// ratio as 1.0015^tick in Q48 fixed point).

export const MIN_TICK = -16383;
export const MAX_TICK = 16383;
export const INIT_TICK = -2147483648;

const F = [
  18446744073709551616n,
  18419115400608638658n,
  18391528108445969703n,
  18336477419114433396n,
  18226869890870665593n,
  18009616477100071088n,
  17582847377087825313n,
  16759408633341240198n,
  15226414841393184936n,
  12568272644527235157n,
  8563108841104354677n,
  3975055583337633975n,
  856577552520149366n,
  39775317560084773n,
  85764505686420n,
  398745188n,
];

const mulShift64 = (a: bigint, b: bigint) => (a * b) >> 64n;

/** debt/collateral ratio at a tick, as a Q48 fixed-point bigint. */
export function getRatioAtTick(tick: number): bigint {
  if (tick < MIN_TICK || tick > MAX_TICK) throw new Error(`tick ${tick} out of range`);
  const abs = Math.abs(tick);
  let factor = F[0]!;
  if (abs & 1) factor = F[1]!;
  for (let bit = 1; bit <= 14; bit++) {
    if (abs & (1 << bit)) factor = mulShift64(factor, F[bit + 1]!);
  }
  let precision = 0n;
  if (tick > 0) {
    factor = ((1n << 128n) - 1n) / factor;
    if (factor % 65536n !== 0n) precision = 1n;
  }
  return (factor >> 16n) + precision;
}

/** Raw debt (9-decimal internal units) for a position's raw collateral at its tick. */
export function debtAtTick(tick: number, colRaw: bigint): bigint {
  if (tick <= MIN_TICK) return 0n;
  return (getRatioAtTick(tick) * colRaw) >> 48n;
}
