// Kamino loan and oracle reads through @kamino-finance/klend-sdk (live chain state).
import { address, type Address } from "@solana/kit";
import {
  getCurrentLedgerInstant,
  KaminoMarket,
  type KaminoObligation,
  type KaminoReserve,
} from "@kamino-finance/klend-sdk";
import Decimal from "decimal.js";
import { KAMINO_STOCK_MARKETS, isStockMint, type KaminoMarketRef } from "../config.js";
import { createRpc, type KitRpc } from "../rpc.js";
import { getScaledUiConfigs, type ScaledUiConfig } from "../token2022.js";
import type { CollateralLeg, DebtLeg, Loan, OracleReading } from "../types.js";
import { classifyOracle } from "../oracle-mode.js";
import {
  getKaminoReserveHistory,
  getKaminoWalletObligationsApi,
  lastPriceChangeFromHistory,
} from "./api.js";

const SLOT_MS = 400;
const marketCache = new Map<string, { at: number; market: KaminoMarket }>();

/** Loads (and briefly caches) a Kamino market with its reserves and oracle prices. */
export async function loadKaminoMarket(
  marketAddress: string,
  rpc: KitRpc = createRpc(),
  maxAgeMs = 30_000,
): Promise<KaminoMarket> {
  const hit = marketCache.get(marketAddress);
  if (hit && Date.now() - hit.at < maxAgeMs) return hit.market;
  // klend-sdk types its rpc param narrowly; our backoff rpc is a full SolanaRpcApi.
  const market = await KaminoMarket.load(rpc as never, address(marketAddress), SLOT_MS);
  if (!market) throw new Error(`Kamino market ${marketAddress} not found`);
  marketCache.set(marketAddress, { at: Date.now(), market });
  return market;
}

function frac(x: Decimal.Value): Decimal {
  const d = new Decimal(x);
  return d.gt(1) ? d.div(100) : d;
}

function reserveMints(market: KaminoMarket): string[] {
  return [...market.reserves.values()].map((r) => r.getLiquidityMint().toString());
}

function multiplierOf(mults: Map<string, ScaledUiConfig>, mint: string): string {
  return mults.get(mint)?.multiplier ?? "1";
}

function marketName(addr: string): string {
  return KAMINO_STOCK_MARKETS.find((m) => m.address === addr)?.name ?? addr;
}

/** Converts a klend-sdk obligation into the shared Loan model. Pure given its inputs. */
export function kaminoObligationToLoan(
  market: KaminoMarket,
  obligation: KaminoObligation,
  mults: Map<string, ScaledUiConfig>,
  readAt = new Date(),
): Loan {
  const marketAddr = market.getAddress().toString();
  const collateral: CollateralLeg[] = [];
  for (const pos of obligation.getDeposits()) {
    const reserve = market.getReserveByAddress(pos.reserveAddress);
    if (!reserve) continue;
    const mint = pos.mintAddress.toString();
    const decimals = reserve.stats.decimals;
    const amount = pos.amount.div(pos.mintFactor);
    const m = multiplierOf(mults, mint);
    const ltv = obligation.getLtvForReserve(market, pos.reserveAddress);
    collateral.push({
      mint,
      symbol: reserve.symbol,
      decimals,
      amountRaw: pos.amount.floor().toFixed(0),
      amount: amount.toString(),
      uiAmount: amount.mul(m).toString(),
      multiplier: m,
      priceUsd: reserve.getOracleMarketPrice().toString(),
      valueUsd: pos.marketValueRefreshed.toString(),
      isStock: isStockMint(mint, reserve.symbol),
      reserve: pos.reserveAddress.toString(),
      liquidationThreshold: frac(ltv.liquidationLtv).toString(),
      maxLtv: frac(ltv.maxLtv).toString(),
    });
  }
  const debt: DebtLeg[] = [];
  for (const pos of obligation.getBorrows()) {
    const reserve = market.getReserveByAddress(pos.reserveAddress);
    if (!reserve) continue;
    const mint = pos.mintAddress.toString();
    const amount = pos.amount.div(pos.mintFactor);
    const m = multiplierOf(mults, mint);
    debt.push({
      mint,
      symbol: reserve.symbol,
      decimals: reserve.stats.decimals,
      amountRaw: pos.amount.ceil().toFixed(0),
      amount: amount.toString(),
      uiAmount: amount.mul(m).toString(),
      multiplier: m,
      priceUsd: reserve.getOracleMarketPrice().toString(),
      valueUsd: pos.marketValueRefreshed.toString(),
      isStock: isStockMint(mint, reserve.symbol),
      reserve: pos.reserveAddress.toString(),
      borrowFactor: reserve.getBorrowFactor().toString(),
    });
  }
  const stats = obligation.refreshedStats;
  const deposit = stats.userTotalDeposit;
  const debtAdj = stats.userTotalBorrowBorrowFactorAdjusted;
  const ltv = deposit.gt(0) ? debtAdj.div(deposit) : new Decimal(0);
  const liqLtv = frac(obligation.liquidationLtv());
  return {
    protocol: "kamino",
    market: marketAddr,
    marketName: marketName(marketAddr),
    id: obligation.obligationAddress.toString(),
    owner: obligation.state.owner.toString(),
    collateral,
    debt,
    depositValueUsd: deposit.toString(),
    debtValueUsd: stats.userTotalBorrow.toString(),
    debtValueAdjustedUsd: debtAdj.toString(),
    ltv: ltv.toString(),
    liquidationLtv: liqLtv.toString(),
    health: debtAdj.gt(0) ? liqLtv.div(ltv).toString() : null,
    protocolLtv: obligation.loanToValue().toString(),
    hasStockCollateral: collateral.some((c) => c.isStock),
    readAt: readAt.toISOString(),
  };
}

async function multipliersFor(market: KaminoMarket): Promise<Map<string, ScaledUiConfig>> {
  return getScaledUiConfigs(reserveMints(market));
}

/**
 * A wallet's obligations in one market. Kamino's API lists the addresses without an RPC scan, then
 * each obligation is read from chain (one account each). A public RPC rate-limits the
 * getProgramAccounts scan quickly, so it is only the fallback: when the API fails, or lists an
 * obligation the chain no longer has.
 */
async function walletObligations(
  market: KaminoMarket,
  marketAddress: string,
  wallet: string,
  rpc: KitRpc,
): Promise<KaminoObligation[]> {
  const listed = await getKaminoWalletObligationsApi(marketAddress, wallet).catch(() => null);
  if (listed && listed.length === 0) return [];
  if (listed) {
    const read = await Promise.all(
      listed.map((o) => market.getObligationByAddress(address(o.obligationAddress))),
    );
    const found = read.filter((o): o is KaminoObligation => o !== null);
    if (found.length === listed.length) return found;
  }
  const instant = await getCurrentLedgerInstant(rpc as never);
  return market.getAllUserObligations(address(wallet), instant);
}

/** Every loan a wallet holds across the stock markets (or the given markets). */
export async function getKaminoWalletLoans(
  wallet: string,
  markets: KaminoMarketRef[] = KAMINO_STOCK_MARKETS,
  rpc: KitRpc = createRpc(),
): Promise<Loan[]> {
  const out: Loan[] = [];
  for (const ref of markets) {
    const market = await loadKaminoMarket(ref.address, rpc);
    const obligations = await walletObligations(market, ref.address, wallet, rpc);
    if (!obligations.length) continue;
    const mults = await multipliersFor(market);
    for (const o of obligations) {
      if (o.getDeposits().length || o.getBorrows().length)
        out.push(kaminoObligationToLoan(market, o, mults));
    }
  }
  return out;
}

/** One obligation by address. */
export async function getKaminoLoan(
  marketAddress: string,
  obligation: string,
  rpc: KitRpc = createRpc(),
): Promise<Loan | null> {
  const market = await loadKaminoMarket(marketAddress, rpc, 0);
  const o = await market.getObligationByAddress(address(obligation));
  if (!o) return null;
  return kaminoObligationToLoan(market, o, await multipliersFor(market));
}

/**
 * Every open loan in a market. With `stockOnly`, only obligations that deposit a stock reserve
 * (read per reserve with getAllObligationsByDepositedReserve); otherwise every obligation.
 */
export async function getKaminoMarketLoans(
  marketAddress: string,
  opts: { stockOnly?: boolean; withDebtOnly?: boolean } = {},
  rpc: KitRpc = createRpc(),
): Promise<Loan[]> {
  const market = await loadKaminoMarket(marketAddress, rpc, 0);
  const instant = await getCurrentLedgerInstant(rpc as never);
  let obligations: KaminoObligation[];
  if (opts.stockOnly) {
    const seen = new Map<string, KaminoObligation>();
    for (const r of stockReserves(market)) {
      for (const o of await market.getAllObligationsByDepositedReserve(r.address, instant)) {
        seen.set(o.obligationAddress.toString(), o);
      }
    }
    obligations = [...seen.values()];
  } else {
    obligations = await market.getAllObligationsForMarket(instant);
  }
  const mults = await multipliersFor(market);
  return obligations
    .filter((o) => (opts.withDebtOnly ? o.getBorrows().length > 0 : true))
    .map((o) => kaminoObligationToLoan(market, o, mults));
}

export function stockReserves(market: KaminoMarket): KaminoReserve[] {
  return [...market.reserves.values()].filter((r) =>
    isStockMint(r.getLiquidityMint().toString(), r.symbol),
  );
}

/** The market's own borrow totals per reserve (USD at the oracle price). */
export function kaminoReportedBorrowUsd(market: KaminoMarket): Decimal {
  let total = new Decimal(0);
  for (const r of market.reserves.values()) {
    total = total.add(r.getBorrowedAmount().div(r.getMintFactor()).mul(r.getOracleMarketPrice()));
  }
  return total;
}

/** Oracle price, last price change and last refresh for every stock reserve in a market. */
export async function getKaminoOracleReadings(
  marketAddress: string,
  rpc: KitRpc = createRpc(),
  nowSec = Math.floor(Date.now() / 1000),
): Promise<OracleReading[]> {
  const market = await loadKaminoMarket(marketAddress, rpc, 0);
  const reserves = stockReserves(market);
  const mults = await getScaledUiConfigs(reserves.map((r) => r.getLiquidityMint().toString()));
  // The scope timestamp refreshes on every crank even when the price is held, so the time of the
  // last price change comes from Kamino's hourly reserve history (last 4 days).
  const changes = new Map<string, number | null>();
  const end = new Date(nowSec * 1000);
  const start = new Date((nowSec - 4 * 86400) * 1000);
  for (const r of reserves) {
    try {
      const hist = await getKaminoReserveHistory(marketAddress, r.address.toString(), start, end);
      changes.set(
        r.address.toString(),
        lastPriceChangeFromHistory(hist, r.getOracleMarketPrice().toString(), nowSec),
      );
    } catch {
      changes.set(r.address.toString(), null);
    }
  }
  return reserves.map((r) => {
    const mint = r.getLiquidityMint().toString();
    const m = mults.get(mint)?.multiplier ?? "1";
    const price = r.getOracleMarketPrice();
    const oracleTs = Number(r.tokenOraclePrice.timestamp);
    const lastPriceChangeTs = changes.get(r.address.toString()) ?? null;
    return {
      protocol: "kamino",
      market: marketAddress,
      marketName: marketName(marketAddress),
      reserve: r.address.toString(),
      symbol: r.symbol,
      mint,
      priceUsd: price.toString(),
      multiplier: m,
      pricePerShareUsd: price.div(m).toString(),
      lastPriceChangeTs,
      lastRefreshTs: oracleTs > 0 ? oracleTs : null,
      mode: classifyOracle(lastPriceChangeTs, nowSec),
      source:
        "kamino scope oracle (klend-sdk reserve.tokenOraclePrice); last change from reserve metrics history",
      readAt: new Date(nowSec * 1000).toISOString(),
    } satisfies OracleReading;
  });
}

export type { Address };
