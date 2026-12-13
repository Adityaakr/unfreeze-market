import { NextResponse, type NextRequest } from "next/server";
import { buildLiquidate } from "@/lib/devnet/server";
import { fail } from "../errors";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** POST /api/devnet/liquidate {wallet, obligation}: unsigned liquidation of a replica loan below health 1. */
export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  try {
    return NextResponse.json(
      await buildLiquidate({
        wallet: String(b?.wallet ?? ""),
        obligation: String(b?.obligation ?? ""),
      }),
    );
  } catch (e) {
    return fail(e);
  }
}
