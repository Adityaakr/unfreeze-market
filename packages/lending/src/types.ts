// Normalised, JSON-safe loan and oracle models shared by both protocols.
// Decimal values are strings (exact); convert with decimal.js in the engine.

export type Protocol = "kamino" | "jupiter";

/**
 * Units: `amount` is the protocol amount (raw / 10^decimals). For xStocks (Token-2022 Scaled UI)
 * `uiAmount = amount * multiplier` is what wallets show and equals shares. `priceUsd` is the price
 * the lending market uses per protocol unit; the per-share price is `priceUsd / multiplier`.
 */
export interface AssetAmount {
  mint: string;
  symbol: string;
  decimals: number;
  amountRaw: string;
  amount: string;
  uiAmount: string;
  multiplier: string;
  priceUsd: string;
  valueUsd: string;
  isStock: boolean;
}

export interface CollateralLeg extends AssetAmount {
  /** Kamino reserve address or Jupiter vault address. */
  reserve: string;
  /** Liquidation threshold as a fraction (0.65 = 65%), elevation group applied. */
  liquidationThreshold: string;
  /** Max borrow LTV as a fraction. */
  maxLtv: string;
}

export interface DebtLeg extends AssetAmount {
  reserve: string;
  /** Kamino borrow factor (1 = none). Jupiter Lend has none (1). */
  borrowFactor: string;
}

export interface Loan {
  protocol: Protocol;
  /** Kamino lending market or Jupiter vault address. */
  market: string;
  marketName: string;
  /** Kamino obligation address, or `jup:<vaultId>:<nftId>` for Jupiter Lend. */
  id: string;
  owner: string;
  collateral: CollateralLeg[];
  debt: DebtLeg[];
  depositValueUsd: string;
  debtValueUsd: string;
  /** Debt value with borrow factors applied (what Kamino LTV uses). */
  debtValueAdjustedUsd: string;
  /** Debt over deposits (borrow-factor adjusted), as a fraction. */
  ltv: string;
  /** LTV at which the loan becomes liquidatable, as a fraction. */
  liquidationLtv: string;
  /** Health = liquidationLtv / ltv. Liquidatable below 1. `null` when there is no debt. */
  health: string | null;
  /** The protocol's own LTV figure where it publishes one, for reconciliation. */
  protocolLtv?: string;
  hasStockCollateral: boolean;
  readAt: string;
  slot?: number;
}

export type OracleMode = "frozen" | "live" | "unknown";

export interface OracleReading {
  protocol: Protocol;
  market: string;
  marketName: string;
  /** Kamino reserve or Jupiter vault address. */
  reserve: string;
  /** Jupiter vault id, when protocol is jupiter. */
  vaultId?: number;
  symbol: string;
  mint: string;
  /** Price the lending market uses per protocol unit (see AssetAmount). */
  priceUsd: string;
  multiplier: string;
  pricePerShareUsd: string;
  /** Unix seconds when the oracle price last changed (best available evidence). */
  lastPriceChangeTs: number | null;
  /** Unix seconds when the oracle account was last refreshed/cranked. */
  lastRefreshTs: number | null;
  /** Chainlink market status when the feed publishes one (5 = closed/weekend). */
  marketStatus?: number;
  mode: OracleMode;
  /** Where the price was read from. */
  source: string;
  readAt: string;
}

export interface MarketSummary {
  protocol: Protocol;
  market: string;
  marketName: string;
  /** Sum of debt across every loan read, USD. */
  loansDebtUsd: string;
  /** The market's own reported borrow total, USD. */
  reportedBorrowUsd: string;
  loanCount: number;
}
