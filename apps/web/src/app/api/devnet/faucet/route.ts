import { NextResponse, type NextRequest } from "next/server";
import { faucet, parseWallet } from "@/lib/devnet/server";
import { fail } from "../errors";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** POST /api/devnet/faucet {wallet}: replica USDC, replica stock and a little devnet SOL. No value. */
export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => null)) as { wallet?: string } | null;
  try {
    return NextResponse.json(await faucet(parseWallet(b?.wallet)));
  } catch (e) {
    return fail(e);
  }
}
