import { NextResponse, type NextRequest } from "next/server";
import { submit } from "@/lib/devnet/server";
import { fail } from "../errors";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** POST /api/devnet/submit {tx, ticket}: relays a wallet-signed replica-lending transaction this server built. */
export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => null)) as { tx?: string; ticket?: string } | null;
  if (!b?.tx || b.tx.length > 4000)
    return NextResponse.json({ error: "Send {tx, ticket} (tx base64)." }, { status: 400 });
  try {
    return NextResponse.json(await submit(b.tx, b.ticket));
  } catch (e) {
    return fail(e);
  }
}
