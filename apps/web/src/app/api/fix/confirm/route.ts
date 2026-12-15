import { NextResponse, type NextRequest } from "next/server";
import { confirmSignature } from "@/lib/fix/confirm";

export const dynamic = "force-dynamic";
export const maxDuration = 15;

/**
 * GET /api/fix/confirm?sig=: status of a mainnet signature (confirmed, failed or pending).
 * 502 with `status: "pending"` and `error` when no RPC answered in time: unknown yet, ask again.
 */
export async function GET(req: NextRequest) {
  const sig = req.nextUrl.searchParams.get("sig") ?? "";
  if (!/^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(sig))
    return NextResponse.json({ error: "Not a signature." }, { status: 400 });
  const headers = { "cache-control": "no-store" };
  try {
    return NextResponse.json(await confirmSignature(sig), { headers });
  } catch (e) {
    return NextResponse.json(
      { status: "pending", error: e instanceof Error ? e.message : String(e) },
      { status: 502, headers },
    );
  }
}
