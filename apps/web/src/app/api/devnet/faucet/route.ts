import { NextResponse, type NextRequest } from "next/server";
import { faucet, parseWallet } from "@/lib/devnet/server";
import { fail } from "../errors";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** POST /api/devnet/faucet {wallet}: replica USDC and replica stock for a devnet wallet. No SOL, no value. */
export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => null)) as { wallet?: string } | null;
  try {
    const ip = req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ?? null;
    return NextResponse.json(await faucet(parseWallet(b?.wallet), ip));
  } catch (e) {
    return fail(e);
  }
}
