import { NextResponse, type NextRequest } from "next/server";
import { buildFixTx, parseTarget } from "@/lib/fix/server";
import { FIX_KINDS, type FixKind } from "@/lib/fix/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/fix/build {wallet, loan, kind, target}: builds one fix as an unsigned mainnet
 * transaction for the loan owner and simulates it. The server never signs or sends it.
 */
export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => null)) as { wallet?: string; loan?: string; kind?: string; target?: number } | null;
  if (!b?.wallet || !b.loan || !FIX_KINDS.includes(b.kind as FixKind))
    return NextResponse.json({ error: "Send {wallet, loan, kind, target}." }, { status: 400 });
  const r = await buildFixTx(b.wallet.trim(), b.loan, b.kind as FixKind, parseTarget(String(b.target ?? "")));
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json(r.result, { headers: { "cache-control": "no-store" } });
}
