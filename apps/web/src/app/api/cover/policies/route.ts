import { NextResponse, type NextRequest } from "next/server";
import { CoverError, parseAddress, policiesOf } from "@/lib/cover/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** GET /api/cover/policies?buyer=: a wallet's gap-cover policies on devnet and its demo balances. */
export async function GET(req: NextRequest) {
  const buyer = req.nextUrl.searchParams.get("buyer");
  if (!buyer) return NextResponse.json({ usage: "GET /api/cover/policies?buyer=<devnet wallet>" });
  try {
    return NextResponse.json(await policiesOf(parseAddress(buyer)), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof CoverError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
