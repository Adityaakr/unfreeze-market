import { NextResponse, type NextRequest } from "next/server";
import { buildOpen } from "@/lib/devnet/server";
import { fail } from "../errors";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** POST /api/devnet/open {wallet, market, symbol, shares, borrowUsd}: unsigned deposit + borrow, simulated on devnet. */
export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  try {
    return NextResponse.json(
      await buildOpen({
        wallet: String(b?.wallet ?? ""),
        market: String(b?.market ?? ""),
        symbol: String(b?.symbol ?? ""),
        shares: Number(b?.shares ?? 0),
        borrowUsd: Number(b?.borrowUsd ?? 0),
      }),
    );
  } catch (e) {
    return fail(e);
  }
}
