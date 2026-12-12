import { NextResponse, type NextRequest } from "next/server";
import { DEMO_WALLETS } from "@/lib/desk/demo";
import { loadPositions } from "@/lib/desk/load";
import { DEMO_WALLETS as ALL_WALLETS } from "@/lib/desk/wallets";
import { MODE_COOKIE, resolveMode } from "@/lib/desk/mode";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** GET /api/position?wallet=<address>&mode=: every stock-backed loan of a wallet, projected to the unfreeze. */
export async function GET(req: NextRequest) {
  const wallet = req.nextUrl.searchParams.get("wallet") ?? "";
  if (!wallet)
    return NextResponse.json({
      usage: "GET /api/position?wallet=<Solana address>&mode=live|demo",
      demoWallets: DEMO_WALLETS,
      wallets: ALL_WALLETS,
    });
  const mode = resolveMode(req.nextUrl.searchParams.get("mode"), req.cookies.get(MODE_COOKIE)?.value);
  const r = await loadPositions(wallet, mode);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json(r.data, { headers: { "cache-control": "no-store" } });
}
