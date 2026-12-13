import { NextResponse, type NextRequest } from "next/server";
import { confirmSignature } from "@/lib/fix/server";

export const dynamic = "force-dynamic";

/** GET /api/fix/confirm?sig=: status of a mainnet signature (confirmed, failed or pending). */
export async function GET(req: NextRequest) {
  const sig = req.nextUrl.searchParams.get("sig") ?? "";
  if (!/^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(sig)) return NextResponse.json({ error: "Not a signature." }, { status: 400 });
  try {
    return NextResponse.json(await confirmSignature(sig), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ status: "pending", error: e instanceof Error ? e.message : String(e) });
  }
}
