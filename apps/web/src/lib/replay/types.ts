/**
 * Replay read models. Past weekends come from research/out (research/scripts/replay.ts and
 * kamino-loans.ts) through apps/web/scripts/replay-data.mjs; the live weekend comes from the
 * recorder. Missing values are null and render as a dash.
 */
import type { Clock, DataMode, Grade } from "@/lib/desk/types";

/** [t, shadow, bandLow, bandHigh, sources, oracle] */
export type TimelineRow = [
  string,
  number | null,
  number | null,
  number | null,
  number | null,
  number | null,
];
/** [t, healthAtOracle, healthAtShadow, debtUsd] */
export type LoanHourRow = [string, number | null, number | null, number | null];

export interface EventMarket {
  key: string;
  market: string;
  frozenPrice: number | null;
  firstHourAtPrice: string;
  lastHourAtPrice: string;
  hoursHeld: number;
  unfreezeHour: string;
  unfreezePrice: number | null;
  stepPct: number | null;
  liquidationThreshold: number | null;
  nvdaxBorrowedDuringFreeze: {
    startTokens: number;
    maxTokens: number;
    endTokens: number;
    afterUnfreezeTokens: number;
  } | null;
  nvdaxDepositsUsdAtFreeze: number | null;
}

export interface PricePoint {
  t: string;
  price: number;
  vsOraclePct?: number;
  vsClosePct?: number;
  errorVsOpenPct?: number;
  shareOfMondayMove?: number;
}

export interface HealthCount {
  loans: number;
  debtUsd: number;
  belowOneAtOracle: number;
  belowOneAtShadow: number;
  debtBelowOneAtShadowUsd: number;
  watchAtShadowUsd: number;
}

export interface EventLoan {
  obligation: string;
  owner: string | null;
  market: string;
  debtUsd: number | null;
  healthAtT1: { atOracle: number; atShadow: number } | null;
  healthBeforeOpen: { atOracle: number; atShadow: number } | null;
  healthAfterOpen: { atOracle: number } | null;
  minHealthAtShadowDuringFreeze: number | null;
  hourly: LoanHourRow[];
}

export interface EventDraw {
  obligation: string;
  t: string;
  kind: "borrow" | "withdraw";
  token: string;
  usd: number | null;
  signature: string;
  healthAtOracle: number | null;
  healthAtShadow: number | null;
  borrowFloor: number | null;
  staleOnly: boolean | null;
}

export interface ReplayEvent {
  id: string;
  title: string;
  question: string;
  publishedClaim: string | null;
  script: string;
  loansScript: string;
  chart: string;
  dataset: string;
  generatedAt: string;
  method: string[];
  times: { fridayClose: string; freeze: string; T1: string; T2: string };
  reference: {
    fridayClose: number;
    mondayOpen: number;
    gapPct: number;
    mondayHigh: number;
    mondayLow: number;
    mondayClose: number;
  };
  markets: EventMarket[];
  shadow: {
    pools: number;
    atT1: PricePoint;
    atT2: PricePoint;
    freezeLow: PricePoint;
    freezeHigh: PricePoint;
    weekendRange: { low: number; high: number };
    frozenErrorVsOpenPct: number | null;
  };
  byWindow: {
    window: string;
    shadowLow: PricePoint;
    shadowHigh: PricePoint;
    deepestPoolMinuteLow: { pool: string; price: number; shareOfMondayMove: number } | null;
  }[];
  firstPriced: {
    share: number;
    price: number;
    firstAt: string | null;
    hoursBeforeT2: number | null;
  }[];
  fiveMinuteMove: {
    window: [string, string];
    fromPrice: number;
    toPrice: number;
    risePct: number;
    deepestPool: { name: string; tradesInMove: number; volumeUsdInMove: number };
  } | null;
  timelineColumns: string[];
  timeline: TimelineRow[];
  oracleHourly: Record<string, [string, number | null][]>;
  loans: {
    source: string;
    note: string;
    loansWithDebt: number;
    loansWithHourlyRows: number;
    atT1: HealthCount;
    beforeOpen: HealthCount;
    liquidations: {
      time: string;
      obligation: string;
      repaidUsd: number | null;
      seizedUsd: number | null;
      seized: string;
      duringFreeze: boolean;
      signature: string;
    }[];
    liquidationsDuringFreeze: number;
    freezeActionSummary: {
      borrows: number;
      borrowUsd: number;
      withdrawals: number;
      withdrawUsd: number;
      deposits: number;
      repays: number;
      obligations: number;
    };
    draws: EventDraw[];
    nearestAtShadow: {
      obligation: string;
      market: string;
      debtUsd: number;
      minHealthAtShadowDuringFreeze: number;
      healthAtT1: { atOracle: number; atShadow: number };
      healthBeforeOpen: { atOracle: number; atShadow: number };
      healthAfterOpen: { atOracle: number } | null;
    }[];
    hourlyColumns: string[];
    shown: EventLoan[];
  };
}

export interface EventSummary {
  id: string;
  title: string;
  question: string;
  times: ReplayEvent["times"];
}

export interface Checkpoint {
  key: "T1" | "T2";
  at: string;
  passed: boolean;
  /** Oracle per share just before the checkpoint and at its first change after it. */
  oracleBefore: number | null;
  oracleAfter: number | null;
  changedAt: string | null;
  stepPct: number | null;
  shadowAt: number | null;
  /** Shadow at the checkpoint against the oracle's first price after it. */
  errorPct: number | null;
}

export interface LiveLoan {
  id: string;
  owner: string | null;
  marketName: string;
  protocol: "kamino" | "jupiter";
  debtUsd: number;
  /** Health at the frozen oracle price now. */
  healthNow: number | null;
  /** Share of the loan's collateral value in this stock. */
  share: number;
  healthShadow: number | null;
  openHref: string;
}

export interface LiveRun {
  mode: DataMode;
  clock: Clock;
  asset: string;
  name: string;
  assets: string[];
  oracleMarket: string | null;
  grade: Grade | null;
  recorderStart: string | null;
  /** Minutes in the series before 5-minute bucketing. */
  points: number;
  timeline: TimelineRow[];
  checkpoints: Checkpoint[];
  loans: LiveLoan[];
  loanCount: number;
  loanDebtUsd: number;
  belowOneAtShadow: number;
  watchAtShadow: number;
  loansAsOf: string | null;
  notice: string | null;
}
