import { NextResponse, type NextRequest } from "next/server";
import { loadDesk } from "@/lib/desk/load";
import { MODE_COOKIE, resolveMode } from "@/lib/desk/mode";

export const dynamic = "force-dynamic";

/** GET /api/desk?mode=live|demo: one row per collateral asset. Server-only; no key leaves it. */
export async function GET(req: NextRequest) {
  const mode = resolveMode(req.nextUrl.searchParams.get("mode"), req.cookies.get(MODE_COOKIE)?.value);
  const data = await loadDesk(mode);
  return NextResponse.json(data, { headers: { "cache-control": "no-store" } });
}
