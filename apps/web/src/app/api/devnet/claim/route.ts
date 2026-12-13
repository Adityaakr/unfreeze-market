import { NextResponse, type NextRequest } from "next/server";
import { buildCoverClaim } from "@/lib/devnet/server";
import { fail } from "../errors";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** POST /api/devnet/claim {wallet, policy}: unsigned gap-cover claim; sign it and send it to /api/cover/submit. */
export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  try {
    return NextResponse.json(
      await buildCoverClaim({ wallet: String(b?.wallet ?? ""), policy: String(b?.policy ?? "") }),
    );
  } catch (e) {
    return fail(e);
  }
}
