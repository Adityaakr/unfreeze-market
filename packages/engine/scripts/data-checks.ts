/**
 * Reruns the CoinGecko checks in docs/data-checks.md and prints a summary (never raw responses).
 * Needs COINGECKO_API_KEY in the environment. Server-side only.
 *
 *   COINGECKO_API_KEY=... pnpm --filter @unfreeze/engine data-checks
 */
const BASE = "https://pro-api.coingecko.com/api/v3";
const KEY = process.env.COINGECKO_API_KEY;
if (!KEY) {
  console.error("COINGECKO_API_KEY is not set");
  process.exit(1);
}

const STOCKS = ["nvidia", "tesla", "spdr-s-p-500-etf-trust", "invesco-qqq-etf"];
const NVDAX_POOL = "49iMatQtoyabsYAQc8GafVq6aeBFVDxSRH44oiatyyw6";

type Json = Record<string, unknown>;

async function get(path: string): Promise<{ status: number; body: unknown }> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { "x-cg-pro-api-key": KEY!, accept: "application/json" },
  });
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status, body };
}

function line(name: string, ok: boolean, detail: string): void {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}: ${detail}`);
}

async function main(): Promise<void> {
  const list = await get("/rwas/list");
  line(
    "/rwas/list",
    list.status === 200 && Array.isArray(list.body),
    `${Array.isArray(list.body) ? list.body.length : 0} RWAs`,
  );

  for (const id of STOCKS) {
    const r = await get(
      `/rwas/${id}?tokens=true&tokenized_market_data=true&perps_market_data=true`,
    );
    const tokens = ((r.body as Json | null)?.tokens as Json[] | undefined) ?? [];
    const sol = tokens.filter((t) => (t.platforms as Json | undefined)?.solana);
    line(
      `/rwas/${id}`,
      r.status === 200 && sol.length > 0,
      `${sol.length} Solana mints: ${sol.map((t) => t.symbol).join(", ")}`,
    );

    const d = await get(`/derivatives?rwa_ids=${id}&contract_type=perpetual`);
    const perps = Array.isArray(d.body) ? (d.body as Json[]) : [];
    const now = Date.now() / 1000;
    const live = perps.filter(
      (p) => typeof p.last_traded_at === "number" && now - (p.last_traded_at as number) < 600,
    );
    line(
      `/derivatives?rwa_ids=${id}`,
      d.status === 200 && perps.length > 0,
      `${perps.length} perps, ${live.length} traded in 10 min`,
    );
  }

  const now = Math.floor(Date.now() / 1000);
  for (const tf of ["minute", "second"]) {
    const c = await get(
      `/onchain/networks/solana/pools/${NVDAX_POOL}/ohlcv/${tf}?aggregate=1&limit=5`,
    );
    const rows = (
      ((c.body as Json | null)?.data as Json | undefined)?.attributes as Json | undefined
    )?.ohlcv_list;
    line(
      `pool ohlcv/${tf}`,
      c.status === 200 && Array.isArray(rows),
      `${Array.isArray(rows) ? rows.length : 0} candles`,
    );
  }
  const tr = await get(
    `/onchain/networks/solana/pools/${NVDAX_POOL}/trades/range?from=${now - 86_400}&to=${now}`,
  );
  const trades = (tr.body as Json | null)?.data;
  line(
    "pool trades/range (from, to)",
    tr.status === 200 && Array.isArray(trades),
    `${Array.isArray(trades) ? trades.length : 0} trades in the first page`,
  );

  const t = await get("/public_treasury/forward-industries");
  const h = ((t.body as Json | null)?.holdings as Json[] | undefined)?.[0];
  line(
    "/public_treasury/forward-industries",
    t.status === 200 && typeof h?.amount_per_share === "number",
    `${String(h?.coin_id)} per share ${String(h?.amount_per_share)}`,
  );
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
