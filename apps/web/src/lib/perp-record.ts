/**
 * The track record with perps: past weekends rescored with the venues the live price is built from.
 * Data: research/out/perp-record.json (research/scripts/perp-record.ts), compact copy in
 * src/data/perp-record.json. Rules, fixed before the run: docs/results-protocol.md.
 */
import raw from "@/data/perp-record.json";
import { fmtPct, fmtUsd } from "@/lib/format";
import type { Provenance } from "@/lib/provenance";

interface Pair {
  ours: number;
  frozen: number;
}

export interface RecordScore {
  n: number;
  weekends: number;
  closer: number;
  closerCount: number;
  medianErrorPct: Pair;
  meanErrorPct: Pair;
  meanErrorCut: number;
  ci95: { closer: number[]; meanErrorCut: number[] } | null;
  band95: { n: number; covered: number; coverage: number | null };
  depositsMispricedUsd: Pair & { cut: number | null };
}

export interface ExampleWeekend {
  close: string;
  open: string;
  closer: number;
  stocks: number;
  withPerps: number;
  medianErrorPct: Pair;
  rows: Array<{
    ticker: string;
    calledMovePct: number;
    printedMovePct: number;
    missPct: Pair;
    closer: boolean;
  }>;
}

export interface PerpRecord {
  generatedAt: string;
  script: string;
  dataset: string;
  market: string;
  /** rows where our own price is at least 1% from the frozen one, before the open */
  said1: RecordScore;
  preopen: RecordScore;
  cutoff: RecordScore;
  /** judged by the stock's official open; added after the first run */
  officialOpen: RecordScore;
  weekends: {
    won: number;
    tied: number;
    lost: number;
    /** [close, open, stocks closer, stocks scored] */
    table: Array<[string, string, number, number]>;
  };
  examples: ExampleWeekend[];
  loan: {
    obligation: string;
    debtUsd: number;
    liquidatedAt: string;
    repaidUsd: number;
    lowestHealthAtFrozenPrice: number;
    belowOneUntilTheOpenSince: { at: string; hoursBefore: number };
  };
}

export const RECORD = raw as unknown as PerpRecord;

const SOURCES = [
  "Kamino reserve history (api.kamino.finance, hourly price the reserve used)",
  "Perp candles: Bitget, Hyperliquid, Binance, Bybit public APIs",
  "CoinGecko /onchain/networks/solana/pools/{pool}/ohlcv/hour",
  `${RECORD.dataset} (${RECORD.script})`,
  "docs/results-protocol.md",
];

export function recordProv(x: RecordScore, label: string, note?: string): Provenance {
  const range = (r: number[] | undefined) =>
    r ? `95% interval ${fmtPct(r[0]!, 0, false)} to ${fmtPct(r[1]!, 0, false)}` : undefined;
  return {
    label,
    formula:
      "our price = Friday's price x weighted median of each venue's move since Friday's close\nmiss = |ln(first print / price)|; closer = our miss < Friday's miss",
    inputs: [
      { name: "Stock-weekends", value: String(x.n), note: `${x.weekends} weekends` },
      {
        name: "Closer than Friday's price",
        value: `${x.closerCount} of ${x.n}`,
        note: range(x.ci95?.closer),
      },
      {
        name: "Median miss, ours / Friday",
        value: `${fmtPct(x.medianErrorPct.ours / 100, 2, false)} / ${fmtPct(x.medianErrorPct.frozen / 100, 2, false)}`,
      },
      {
        name: "Average miss, ours / Friday",
        value: `${fmtPct(x.meanErrorPct.ours / 100, 2, false)} / ${fmtPct(x.meanErrorPct.frozen / 100, 2, false)}`,
      },
      {
        name: "Deposits mispriced, ours / Friday",
        value: `${fmtUsd(x.depositsMispricedUsd.ours, 0)} / ${fmtUsd(x.depositsMispricedUsd.frozen, 0)}`,
        note: "each reserve's deposits x the price error, added up over every row",
      },
      { name: "95% band held", value: `${x.band95.covered} of ${x.band95.n}` },
    ],
    sources: SOURCES,
    asOf: RECORD.generatedAt,
    note:
      note ??
      "A backtest, not a live result. The rules were published before it ran. Our price and its scores are Unfreeze's computations, not CoinGecko fields.",
  };
}
