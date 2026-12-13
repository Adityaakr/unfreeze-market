import { NextResponse, type NextRequest } from "next/server";
import { CoverError, faucet, parseAddress } from "@/lib/cover/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** POST /api/cover/faucet {wallet}: 1,000 demo USDC (and a little SOL) on devnet. No value. */
export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => null)) as { wallet?: string } | null;
  try {
    return NextResponse.json(await faucet(parseAddress(b?.wallet)));
  } catch (e) {
    if (e instanceof CoverError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: `Faucet failed: ${e instanceof Error ? e.message : String(e)}` }, { status: 502 });
  }
}
