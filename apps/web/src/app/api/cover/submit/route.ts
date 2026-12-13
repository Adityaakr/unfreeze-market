import { NextResponse, type NextRequest } from "next/server";
import { CoverError, submitCoverTx } from "@/lib/cover/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** POST /api/cover/submit {tx}: relays a wallet-signed gap-cover transaction to devnet. */
export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => null)) as { tx?: string } | null;
  if (!b?.tx || b.tx.length > 4000) return NextResponse.json({ error: "Send {tx} (base64)." }, { status: 400 });
  try {
    return NextResponse.json(await submitCoverTx(b.tx));
  } catch (e) {
    if (e instanceof CoverError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
