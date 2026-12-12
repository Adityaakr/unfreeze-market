import type { SolanaRpc } from "../rpc";

export interface MintMultiplier {
  mint: string;
  multiplier: number;
  newMultiplier: number | null;
  newMultiplierEffectiveAt: Date | null;
}

/** Reads the Token-2022 Scaled UI Amount extension. Mints without it get multiplier 1. */
export async function fetchMultipliers(rpc: SolanaRpc, mints: string[]): Promise<MintMultiplier[]> {
  const parsed = await rpc.getMultipleParsed(mints);
  return mints.map((mint, i) => {
    const info = (parsed[i]?.info ?? {}) as { extensions?: { extension: string; state?: Record<string, unknown> }[] };
    const ext = info.extensions?.find((e) => e.extension === "scaledUiAmountConfig");
    if (!ext?.state) return { mint, multiplier: 1, newMultiplier: null, newMultiplierEffectiveAt: null };
    const s = ext.state;
    const eff = Number(s.newMultiplierEffectiveTimestamp ?? 0);
    return {
      mint,
      multiplier: Number(s.multiplier ?? 1),
      newMultiplier: s.newMultiplier != null ? Number(s.newMultiplier) : null,
      newMultiplierEffectiveAt: eff > 0 ? new Date(eff * 1000) : null,
    };
  });
}

/** The multiplier in force at `at`: newMultiplier once its effective time has passed. */
export function effectiveMultiplier(m: MintMultiplier, at: Date): number {
  if (m.newMultiplier != null && m.newMultiplierEffectiveAt && at >= m.newMultiplierEffectiveAt) return m.newMultiplier;
  return m.multiplier;
}
