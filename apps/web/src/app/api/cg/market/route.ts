import { NextResponse } from "next/server";
import { loadMarketContext } from "@/lib/cg/market";

export const dynamic = "force-dynamic";

/** GET /api/cg/market → coins strip, global market, tokenized-stock categories, 13 collateral rows, logos. */
export async function GET() {
  const data = await loadMarketContext();
  return NextResponse.json(data, {
    headers: { "cache-control": "public, s-maxage=60, stale-while-revalidate=300" },
  });
}
