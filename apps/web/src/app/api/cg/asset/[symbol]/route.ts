import { NextResponse } from "next/server";
import { findAsset } from "@/lib/cg/assets";
import { loadCgAsset } from "@/lib/cg/asset-data";

export const dynamic = "force-dynamic";

/** GET /api/cg/asset/TSLAx → CgAssetBundle (RWA, perps, pools, candles, trades, holders, treasury, news). */
export async function GET(_req: Request, { params }: { params: Promise<{ symbol: string }> }) {
  const { symbol } = await params;
  const a = findAsset(symbol);
  if (!a) return NextResponse.json({ error: `unknown asset ${symbol}` }, { status: 404 });
  const data = await loadCgAsset(a);
  return NextResponse.json(data, {
    headers: { "cache-control": "public, s-maxage=30, stale-while-revalidate=120" },
  });
}
