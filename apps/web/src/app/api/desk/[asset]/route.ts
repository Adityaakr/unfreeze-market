import { NextResponse, type NextRequest } from "next/server";
import { loadAsset } from "@/lib/desk/load";
import { MODE_COOKIE, modeCacheControl, resolveMode } from "@/lib/desk/mode";

export const dynamic = "force-dynamic";

/** GET /api/desk/NVDA?mode=: asset detail with every source, its weight and staleness. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ asset: string }> }) {
  const { asset } = await ctx.params;
  const param = req.nextUrl.searchParams.get("mode");
  const mode = resolveMode(param, req.cookies.get(MODE_COOKIE)?.value);
  const data = await loadAsset(asset, mode);
  if (!data) return NextResponse.json({ error: `No data for ${asset}` }, { status: 404 });
  return NextResponse.json(data, { headers: { "cache-control": modeCacheControl(param) } });
}
