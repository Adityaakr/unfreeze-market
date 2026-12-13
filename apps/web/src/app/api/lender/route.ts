import { NextResponse, type NextRequest } from "next/server";
import { MODE_COOKIE, resolveMode } from "@/lib/desk/mode";
import { loadLender, marketParam } from "@/lib/lender/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** GET /api/lender?market=&mode=: one market restated at shadow prices (debt at risk, scenarios, ranked loans). */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const mode = resolveMode(sp.get("mode"), req.cookies.get(MODE_COOKIE)?.value);
  const data = await loadLender(mode, marketParam(sp.get("market")));
  return NextResponse.json(data, { headers: { "cache-control": "no-store" } });
}
