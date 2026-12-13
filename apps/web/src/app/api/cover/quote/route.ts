import { NextResponse, type NextRequest } from "next/server";
import { CoverError, parseAddress, parseTerms, quoteAndBuild } from "@/lib/cover/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/cover/quote {stock, strike, width, notional, buyer}: a quote signed by the pool's quote
 * signer and the unsigned devnet buy_cover transaction for the buyer's wallet to sign.
 */
export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b) return NextResponse.json({ error: "Send {stock, strike, width, notional, buyer}." }, { status: 400 });
  const t = parseTerms({
    stock: b.stock as string,
    strike: b.strike as number,
    width: b.width as number,
    notional: b.notional as number,
  });
  if ("error" in t) return NextResponse.json({ error: t.error }, { status: 400 });
  try {
    const buyer = parseAddress(b.buyer);
    return NextResponse.json(await quoteAndBuild(t, buyer), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof CoverError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: `Could not quote: ${e instanceof Error ? e.message : String(e)}` }, { status: 502 });
  }
}
