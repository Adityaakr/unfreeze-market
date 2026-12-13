import "server-only";
import { buildLiveAsset } from "./asset";
import { demoAsset, demoDesk, demoPositions, DEMO_WALLETS } from "./demo";
import { buildLiveDesk } from "./desk";
import { demoExposure, liveExposure } from "./exposure";
import { buildLivePositions, isWallet } from "./position";
import type { AssetDetail, DataMode, DeskData, PositionData } from "./types";

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Desk in the asked mode; a live failure falls back to the demo snapshot with a notice. */
export async function loadDesk(mode: DataMode): Promise<DeskData> {
  if (mode === "demo") return { ...demoDesk(), exposure: demoExposure() };
  try {
    const d = await buildLiveDesk();
    return { ...d, exposure: await liveExposure(d.rows) };
  } catch (e) {
    return {
      ...demoDesk(),
      exposure: demoExposure(),
      notice: `Live data unavailable (${msg(e)}). Showing the recorded snapshot.`,
    };
  }
}

export async function loadAsset(asset: string, mode: DataMode): Promise<AssetDetail | null> {
  const a = asset.toUpperCase();
  if (!/^[A-Z]{1,8}$/.test(a)) return null;
  if (mode === "demo") return demoAsset(a);
  try {
    return await buildLiveAsset(a);
  } catch (e) {
    const d = demoAsset(a);
    return d
      ? { ...d, notice: `Live data unavailable (${msg(e)}). Showing the recorded snapshot.` }
      : null;
  }
}

export type PositionResult =
  { ok: true; data: PositionData } | { ok: false; status: number; error: string };

export async function loadPositions(wallet: string, mode: DataMode): Promise<PositionResult> {
  const w = wallet.trim();
  if (!isWallet(w)) return { ok: false, status: 400, error: "Not a Solana address." };
  if (mode === "demo") {
    const d = demoPositions(w);
    return d
      ? { ok: true, data: d }
      : {
          ok: false,
          status: 404,
          error: `Demo mode has ${DEMO_WALLETS.length} recorded wallets; switch to live to read this one.`,
        };
  }
  try {
    return { ok: true, data: await buildLivePositions(w) };
  } catch (e) {
    const d = demoPositions(w);
    if (d)
      return {
        ok: true,
        data: { ...d, notice: `Live read failed (${msg(e)}). Showing the recorded snapshot.` },
      };
    return { ok: false, status: 502, error: `Could not read loans: ${msg(e)}` };
  }
}
