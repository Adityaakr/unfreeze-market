import "server-only";
import snapshot from "@/data/demo/snapshot.json";
import type { AssetDetail, DeskData, DemoWallet, PositionData } from "./types";
import { DEMO_WALLETS as WALLETS } from "./wallets";

/**
 * Demo mode: a small recorded snapshot of derived numbers (no raw CoinGecko responses), made by
 * `pnpm --filter @unfreeze/web demo:snapshot` from the live API routes. The app works from it
 * without a key, a wallet or the recorder.
 */
interface Snapshot {
  takenAt: string;
  desk: DeskData;
  assets: Record<string, AssetDetail>;
  positions: Record<string, PositionData>;
}

const SNAP = snapshot as unknown as Snapshot;

export const DEMO_TAKEN_AT = SNAP.takenAt;
/** Demo wallets that the snapshot holds. */
export const DEMO_WALLETS: DemoWallet[] = WALLETS.filter((w) => SNAP.positions[w.owner]);

export function demoDesk(): DeskData {
  return { ...SNAP.desk, mode: "demo", notice: null };
}

export function demoAsset(asset: string): AssetDetail | null {
  const a = SNAP.assets[asset];
  return a ? { ...a, mode: "demo", notice: null } : null;
}

export function demoPositions(wallet: string): PositionData | null {
  const p = SNAP.positions[wallet];
  return p ? { ...p, mode: "demo", notice: null } : null;
}
