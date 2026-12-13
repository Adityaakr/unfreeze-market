import { NextResponse } from "next/server";
import { loadLogos } from "@/lib/cg/market";

export const dynamic = "force-dynamic";

/** GET /api/cg/logos → { TSLAx: url, TSLA: url, kamino: url, jupiter: url, usdc: url, … } from CoinGecko images. */
export async function GET() {
  const data = await loadLogos();
  return NextResponse.json(data, {
    headers: { "cache-control": "public, s-maxage=3600, stale-while-revalidate=86400" },
  });
}
