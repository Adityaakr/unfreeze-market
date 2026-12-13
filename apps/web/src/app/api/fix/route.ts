import { NextResponse, type NextRequest } from "next/server";
import { loadFixPlan, parseTarget } from "@/lib/fix/server";
import { MODE_COOKIE, resolveMode } from "@/lib/desk/mode";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * GET /api/fix?wallet=&loan=&target=1.25&mode=&fresh=1: the three fixes of one loan sized to the
 * target health at the conservative shadow price, with health after at every price. No transaction.
 */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const wallet = (q.get("wallet") ?? "").trim();
  if (!wallet)
    return NextResponse.json({
      usage: "GET /api/fix?wallet=<owner>&loan=<loan id>&target=1.25&mode=live|demo · POST /api/fix/build {wallet, loan, kind, target}",
    });
  const mode = resolveMode(q.get("mode"), req.cookies.get(MODE_COOKIE)?.value);
  const r = await loadFixPlan(wallet, q.get("loan") ?? "", parseTarget(q.get("target")), mode, q.get("fresh") === "1");
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json(r.plan, { headers: { "cache-control": "no-store" } });
}
