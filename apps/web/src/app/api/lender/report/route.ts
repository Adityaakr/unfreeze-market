import { NextResponse, type NextRequest } from "next/server";
import { MODE_COOKIE, resolveMode } from "@/lib/desk/mode";
import { buildReport, reportCsv } from "@/lib/lender/report";
import { loadLenderFull, marketParam } from "@/lib/lender/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * GET /api/lender/report?market=&mode=&format=json|csv: the weekend report for curators. JSON
 * carries the summary and every ranked position; CSV is the positions table with the summary as
 * comment lines. `download=1` adds a Content-Disposition.
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const mode = resolveMode(sp.get("mode"), req.cookies.get(MODE_COOKIE)?.value);
  const market = marketParam(sp.get("market"));
  const full = await loadLenderFull(mode, market);
  const report = buildReport(full.data, full.allPositions, true);
  const day = (full.data.loansAsOf ?? full.data.computedAt).slice(0, 10);
  const name = `unfreeze-${full.data.market.key}-${day}`;
  const dl = sp.get("download") === "1";
  if (sp.get("format") === "csv")
    return new NextResponse(reportCsv(report), {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "cache-control": "no-store",
        ...(dl ? { "content-disposition": `attachment; filename="${name}.csv"` } : {}),
      },
    });
  return NextResponse.json(report, {
    headers: {
      "cache-control": "no-store",
      ...(dl ? { "content-disposition": `attachment; filename="${name}.json"` } : {}),
    },
  });
}
