import { NextResponse } from "next/server";
import { devnetStatus } from "@/lib/devnet/server";
import { fail } from "../errors";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** GET /api/devnet/status: replica markets, oracle feeds (frozen or open) and the seeded replica loans. */
export async function GET() {
  try {
    return NextResponse.json(await devnetStatus());
  } catch (e) {
    return fail(e);
  }
}
