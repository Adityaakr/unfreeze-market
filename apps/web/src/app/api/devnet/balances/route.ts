import { NextResponse, type NextRequest } from "next/server";
import { balances, parseWallet } from "@/lib/devnet/server";
import { fail } from "../errors";

export const dynamic = "force-dynamic";

/** GET /api/devnet/balances?wallet=: devnet SOL, replica USDC and replica stock shares. */
export async function GET(req: NextRequest) {
  try {
    return NextResponse.json(await balances(parseWallet(req.nextUrl.searchParams.get("wallet"))));
  } catch (e) {
    return fail(e);
  }
}
