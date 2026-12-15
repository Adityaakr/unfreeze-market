/**
 * Track record of the shadow price against the lending oracles' own first prints after each
 * weekend freeze, and the weekend-safe LTV that follows from its 95% band. Data:
 * research/out/track-record.json (research/scripts/track-record.ts), copied compact to
 * src/data/track-record.json. Method: docs/track-record.md.
 */
import { PASS_BAR, weekendSafeLtv, type ReconRow } from "@unfreeze/engine";
import raw from "@/data/track-record.json";
import { fmtPct, fmtUsd } from "@/lib/format";
import type { Provenance } from "@/lib/provenance";

export type TrackHorizon = "cutoff" | "preopen";

export interface HorizonSummary {
  n: number;
  weekends: number;
  medianAbsErrorPct: { shadow: number | null; fridayClose: number | null; perpOnly: number | null };
  meanAbsErrorPct: { shadow: number | null; fridayClose: number | null };
  beatsFridayClose: number | null;
  band95: { n: number; covered: number; coverage: number | null };
  crpsPct: {
    n: number;
    shadow: number | null;
    fridayClosePoint: number | null;
    fridayCloseWithGapHistory: number | null;
  };
  verdict: { beatPass: boolean | null; coveragePass: boolean | null; pass: boolean | null };
}

export interface StockSummary {
  n: number;
  medianAbsErrorPct: { shadow: number | null; fridayClose: number | null };
  beatsFridayClose: number | null;
  band95: { n: number; covered: number; coverage: number | null };
  ltv: {
    maxLtv: number;
    liqLtv: number;
    safeLtvMedian: number | null;
    safeLtvMin: number | null;
    safeLtvBreached: number;
    weekends: number;
  };
}

export interface LoanWeekend {
  weekend: string;
  label: string;
  market: string;
  loans: number;
  debtUsd: number;
  overSafeLtv: { loans: number; debtUsd: number };
  liquidatableAtPrint: {
    loans: number;
    debtUsd: number;
    avoidedLoans: number;
    avoidedDebtUsd: number;
  };
  badDebtAtPrintUsd: number;
  badDebtAvoidedUsd: number;
  onchainLiquidationsNearPrint: { avoidedRepaidUsd: number; avoidedPenaltyUsd: number };
}

interface Quantiles {
  n: number;
  q025: number | null;
  q975: number | null;
}

export interface TrackData {
  generatedAt: string;
  script: string;
  dataset: string;
  market: string;
  headline: { market: string; cutoff: HorizonSummary; preopen: HorizonSummary };
  byStock: Record<string, StockSummary>;
  errorQuantiles: { cutoff: Quantiles; preopen: Quantiles };
  sigma: Record<string, number>;
  ltvByMarket: Record<string, Record<string, { maxLtv: number; liqLtv: number; source: string }>>;
  loans: LoanWeekend[];
}

export const TRACK = raw as unknown as TrackData;
export { PASS_BAR };

const DOC = "docs/track-record.md";
const JUDGE =
  "Kamino reserve history (api.kamino.finance /kamino-market/{market}/reserves/{reserve}/metrics/history, hourly price the reserve used)";
const POOLS = "CoinGecko /onchain/networks/solana/pools/{pool}/ohlcv/hour";

/** 95% band around a forecast from the history's standardized errors (cut-off or pre-open). */
export function band95(
  asset: string,
  price: number,
  horizon: TrackHorizon,
): { lo: number; hi: number } | null {
  const s = TRACK.sigma[asset];
  const q = TRACK.errorQuantiles[horizon];
  if (!s || q.q025 === null || q.q975 === null || !(price > 0)) return null;
  return { lo: price * Math.exp(s * q.q025), hi: price * Math.exp(s * q.q975) };
}

export function horizonProv(h: TrackHorizon, what: string): Provenance {
  const x = TRACK.headline[h];
  return {
    label: `${what} (${h === "cutoff" ? "at the lock" : "before the open"})`,
    formula:
      "error = ln(first print / forecast); closer = |shadow error| < |Friday close error|\n95% band = forecast x exp(sigma x z at 2.5% and 97.5%), z from earlier weekends only",
    inputs: [
      {
        name: "Stock-weekends",
        value: String(x.n),
        note: `${x.weekends} weekends, ${TRACK.market}`,
      },
      {
        name: "Median miss, shadow",
        value: fmtPct((x.medianAbsErrorPct.shadow ?? NaN) / 100, 2, false),
      },
      {
        name: "Median miss, Friday close",
        value: fmtPct((x.medianAbsErrorPct.fridayClose ?? NaN) / 100, 2, false),
      },
      { name: "Shadow closer", value: fmtPct(x.beatsFridayClose, 1, false) },
      {
        name: "95% band held",
        value: `${x.band95.covered} of ${x.band95.n}`,
        note: fmtPct(x.band95.coverage, 1, false),
      },
      {
        name: "CRPS, shadow / Friday close",
        value: `${x.crpsPct.shadow?.toFixed(2) ?? "—"} / ${x.crpsPct.fridayClosePoint?.toFixed(2) ?? "—"}`,
        note: "% log points, lower is better",
      },
    ],
    sources: [JUDGE, POOLS, `${TRACK.dataset} (${TRACK.script})`, DOC],
    asOf: TRACK.generatedAt,
    note: "History is token markets only (perps have no history before 12 Dec). The shadow price and its scores are Unfreeze's computations, not CoinGecko fields.",
  };
}

export interface TonightScore {
  printed: number;
  medianOurs: number | null;
  medianFrozen: number | null;
  closer: number;
  inBand: number;
  banded: number;
}

const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

/**
 * This weekend's rows that have printed, scored the same way as the history (held out). `horizon`
 * picks the error history behind the 95% band; by default each row's own (Sunday call).
 */
export function scoreTonight(rows: readonly ReconRow[], horizon?: TrackHorizon): TonightScore {
  const scored = rows.filter((r) => r.print !== null && r.noCall === null);
  let closer = 0;
  let inBand = 0;
  let banded = 0;
  const ours: number[] = [];
  const frozen: number[] = [];
  for (const r of scored) {
    const print = Number(r.print);
    const eo = Math.abs(Math.log(print / Number(r.forecast)));
    const ef = Math.abs(Math.log(print / Number(r.frozen)));
    ours.push(eo);
    frozen.push(ef);
    if (eo < ef) closer++;
    const b = band95(
      r.asset,
      Number(r.forecast),
      horizon ?? (r.protocol === "jupiter" ? "preopen" : "cutoff"),
    );
    if (b) {
      banded++;
      if (print >= b.lo && print <= b.hi) inBand++;
    }
  }
  return {
    printed: scored.length,
    medianOurs: median(ours),
    medianFrozen: median(frozen),
    closer,
    inBand,
    banded,
  };
}

const KAMINO_NAMES: Record<string, string> = {
  "5wJeMrUYECGq41fxRESKALVcHnNX26TAWy4W98yULsua": "Kamino xStocks Market",
  "8BNUWRSibVasaAmhYpBCFpGgMisGKfVAf9ho3Cmf6vjr": "Kamino Sentora xStocks Market",
};

/** The dataset's market name for a protocol and market address (Jupiter Lend vaults share one). */
export function trackMarketName(protocol: "kamino" | "jupiter", market: string): string | null {
  return protocol === "jupiter" ? "Jupiter Lend" : (KAMINO_NAMES[market] ?? null);
}

const NAME_BY_KEY: Record<string, string> = {
  "kamino-xstocks": "Kamino xStocks Market",
  "kamino-sentora": "Kamino Sentora xStocks Market",
  jupiter: "Jupiter Lend",
};

/**
 * Weekend-safe LTV of one stock in one Lender market (by its key, e.g. "kamino-xstocks"), or null
 * when the dataset has no limits for that pair (the "all" view, Opening Bell, STRCx).
 */
export function marketSafeLtv(
  asset: string,
  marketKey: string,
  shadow: number | null,
  oracle: number | null,
  grade: string | null,
): SafeLtvRow | null {
  const name = NAME_BY_KEY[marketKey];
  if (!name) return null;
  return (
    safeLtvRows(asset, shadow, { [name]: oracle }, grade).find((r) => r.market === name) ?? null
  );
}

export interface SafeLtvRow {
  market: string;
  maxLtv: number;
  liqLtv: number;
  /** null at grade C or with no shadow price: no advice. */
  safeLtv: number | null;
  bandLow: number | null;
  prov: Provenance;
}

/**
 * Weekend-safe LTV now, per market that lends on the stock: liquidation LTV x min(1, band low /
 * oracle), the band low being the shadow price's 95% band at the cut-off horizon.
 */
export function safeLtvRows(
  asset: string,
  shadow: number | null,
  /** Per-share oracle price by dataset market name; `fallback` for markets not listed. */
  oracles: Record<string, number | null>,
  grade: string | null,
  fallback: number | null = null,
): SafeLtvRow[] {
  const markets = TRACK.ltvByMarket[asset];
  if (!markets) return [];
  const band = shadow !== null ? band95(asset, shadow, "cutoff") : null;
  return Object.entries(markets).map(([market, m]) => {
    const oracle = oracles[market] ?? fallback;
    const usable = grade !== "C" && band !== null && oracle !== null && oracle > 0;
    const safe = usable ? weekendSafeLtv(m.liqLtv, band.lo / oracle) : null;
    return {
      market,
      maxLtv: m.maxLtv,
      liqLtv: m.liqLtv,
      safeLtv: safe,
      bandLow: band?.lo ?? null,
      prov: {
        label: `${asset} weekend-safe LTV, ${market}`,
        formula:
          "safe LTV = liquidation LTV x min(1, band low / oracle)\nband low = shadow x exp(sigma x z at 2.5%), z from past weekends at the cut-off",
        inputs: [
          { name: "Liquidation LTV", value: fmtPct(m.liqLtv, 0, false), note: m.source },
          { name: "Max LTV", value: fmtPct(m.maxLtv, 0, false) },
          { name: "Shadow", value: fmtUsd(shadow) },
          { name: "Band low (95%)", value: fmtUsd(band?.lo ?? null) },
          { name: "Oracle", value: fmtUsd(oracle) },
          { name: "Grade", value: grade ?? "—" },
        ],
        sources: [
          "@unfreeze/engine weekendSafeLtv",
          `${TRACK.dataset} (${TRACK.script})`,
          m.source,
          DOC,
        ],
        asOf: TRACK.generatedAt,
        note:
          grade === "C"
            ? "Grade C shadow price: no safe LTV is suggested."
            : "A loan at or under this LTV at the frozen price stays under its liquidation LTV unless the reopen prints below the 95% band. Unfreeze's computation; not financial advice.",
      },
    };
  });
}

export function stockRecord(asset: string): StockSummary | null {
  return TRACK.byStock[asset] ?? null;
}
