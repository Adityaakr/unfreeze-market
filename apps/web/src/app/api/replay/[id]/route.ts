import { NextResponse, type NextRequest } from "next/server";
import { MODE_COOKIE, resolveMode } from "@/lib/desk/mode";
import { assetParam, getEvent, LIVE_ID, loadLive } from "@/lib/replay/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * GET /api/replay/{id}: one past weekend (oracle and shadow every 5 minutes, freeze per market,
 * loans with hourly health at both prices, liquidations, freeze-time draws).
 * GET /api/replay/live?asset=&mode=: this weekend from the recorder, with today's loans at both prices.
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (id === LIVE_ID) {
    const sp = req.nextUrl.searchParams;
    const mode = resolveMode(sp.get("mode"), req.cookies.get(MODE_COOKIE)?.value);
    const run = await loadLive(mode, assetParam(sp.get("asset")));
    if (!run) return NextResponse.json({ error: "No live run recorded." }, { status: 404 });
    return NextResponse.json(run, { headers: { "cache-control": "no-store" } });
  }
  const ev = getEvent(id);
  if (!ev) return NextResponse.json({ error: `Unknown replay ${id}.` }, { status: 404 });
  return NextResponse.json(ev, { headers: { "cache-control": "public, max-age=3600" } });
}
