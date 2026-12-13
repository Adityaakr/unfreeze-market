import { NextResponse, type NextRequest } from "next/server";
import { loadCover, parseTerms } from "@/lib/cover/server";
import { MODE_COOKIE, resolveMode } from "@/lib/desk/mode";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * GET /api/cover?stock=NVDA&strike=500&width=1000&notional=10000&mode=: the price of weekend gap
 * cover (strike and width in basis points of drop, notional in USDC), the series on sale, pool
 * capacity, payout curve, the stock's gap distribution and its three largest drops.
 */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const t = parseTerms({ stock: q.get("stock"), strike: q.get("strike"), width: q.get("width"), notional: q.get("notional") });
  if ("error" in t) return NextResponse.json({ error: t.error }, { status: 400 });
  const mode = resolveMode(q.get("mode"), req.cookies.get(MODE_COOKIE)?.value);
  return NextResponse.json(await loadCover(t, mode), { headers: { "cache-control": "no-store" } });
}
