import { NextResponse, type NextRequest } from "next/server";
import { buildFix } from "@/lib/devnet/server";
import { fail } from "../errors";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const KINDS = ["repay-from-wallet", "repay-with-collateral", "add-collateral"] as const;

/** POST /api/devnet/fix {wallet, obligation, kind, amount, symbol?}: one fix as an unsigned devnet transaction, simulated. */
export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const kind = KINDS.find((k) => k === b?.kind);
  if (!kind)
    return NextResponse.json({ error: "kind must be one of " + KINDS.join(", ") }, { status: 400 });
  try {
    return NextResponse.json(
      await buildFix({
        wallet: String(b?.wallet ?? ""),
        obligation: String(b?.obligation ?? ""),
        kind,
        amount: Number(b?.amount ?? 0),
        symbol: typeof b?.symbol === "string" ? b.symbol : undefined,
      }),
    );
  } catch (e) {
    return fail(e);
  }
}
