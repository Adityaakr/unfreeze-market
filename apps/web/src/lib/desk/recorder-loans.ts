import "server-only";
import { dec, type Dec } from "@unfreeze/engine";
import type { CollateralLeg, DebtLeg, Loan } from "@unfreeze/lending";
import type { OracleRead } from "./oracles";
import { recorder } from "./recorder";

/**
 * A wallet's Kamino loans rebuilt from the recorder's loan snapshot (`/api/loans`, every open
 * obligation in the four stock markets, revalued every 10 minutes). Used where the web server has
 * no lending SDKs to read the chain itself (the Cloudflare build). Jupiter Lend positions are NFTs
 * the recorder does not resolve to an owner, so they need the chain read.
 *
 * The snapshot holds each leg's USD value, not its token amount: shares come from the value over
 * the recorder's oracle price for that reserve (the price the revaluation used), and every leg
 * gets the obligation's own liquidation and borrow limits as fractions of its deposits (exact for
 * a single-collateral loan, the obligation average otherwise).
 */

interface RecLoanLeg {
  mint: string;
  symbol: string;
  reserve: string;
  asset?: string | null;
  market_value_usd?: string | null;
  borrowed_amount?: string | null;
  bf_adjusted_usd?: string | null;
}

interface RecLoanRow {
  minute: string;
  protocol: string;
  market: string;
  account: string;
  owner: string | null;
  collateral: RecLoanLeg[];
  debt: RecLoanLeg[];
  deposited_value_usd: string | null;
  debt_value_usd: string | null;
  bf_adjusted_debt_usd: string | null;
  allowed_borrow_usd: string | null;
  liquidation_borrow_usd: string | null;
  last_update_slot: string | null;
}

const MARKET_NAMES: Record<string, string> = {
  "5wJeMrUYECGq41fxRESKALVcHnNX26TAWy4W98yULsua": "xStocks Market",
  "8BNUWRSibVasaAmhYpBCFpGgMisGKfVAf9ho3Cmf6vjr": "Sentora xStocks Market",
  CF32kn7AY8X1bW7ZkGcHc4X9ZWTxqKGCJk6QwrQkDcdw: "Superstate Opening Bell Market",
  B7a2Dmdnfg8zfZX2814d6Xo6ctxs22jnTuCcjTq5KcPD: "STRCx Market",
};

/** Token decimals by symbol where the snapshot does not carry them (xStocks are 8). */
const STABLES = new Set(["USDC", "USDT", "PYUSD", "USDG", "USDS", "JupUSD", "USD1", "FDUSD"]);
const decimalsFor = (symbol: string, isStock: boolean) =>
  isStock ? 8 : STABLES.has(symbol) ? 6 : 9;

const d = (v: string | null | undefined): Dec => dec(v && v !== "" ? v : "0");
const ratio = (a: Dec, b: Dec): Dec => (b.gt(0) ? a.div(b) : dec(0));
const fixed = (v: Dec) => v.toFixed();

/** The recorder's latest loan snapshot, shared with the Desk's exposure (one 4 MB read, cached). */
async function snapshot(): Promise<RecLoanRow[]> {
  return (await recorder.loans()) as unknown as RecLoanRow[];
}

function toLoan(r: RecLoanRow, oracles: OracleRead[]): Loan {
  const deposited = d(r.deposited_value_usd);
  const debtAdj = d(r.bf_adjusted_debt_usd ?? r.debt_value_usd);
  const liqBorrow = d(r.liquidation_borrow_usd);
  const threshold = ratio(liqBorrow, deposited);
  const maxLtv = ratio(d(r.allowed_borrow_usd), deposited);
  const collateral: CollateralLeg[] = r.collateral.map((c) => {
    const isStock = !!c.asset;
    const o = oracles.find((x) => x.reserve === c.reserve) ?? null;
    const mult = dec(String(o?.multiplier ?? 1));
    const unitPrice = o
      ? dec(String(o.pricePerShare)).mul(mult)
      : STABLES.has(c.symbol)
        ? dec(1)
        : null;
    const value = d(c.market_value_usd);
    const amount = unitPrice && unitPrice.gt(0) ? value.div(unitPrice) : dec(0);
    const decimals = decimalsFor(c.symbol, isStock);
    return {
      mint: c.mint,
      symbol: c.symbol,
      decimals,
      amountRaw: fixed(amount.mul(dec(10).pow(decimals)).floor()),
      amount: fixed(amount),
      uiAmount: fixed(amount.mul(mult)),
      multiplier: fixed(mult),
      priceUsd: fixed(unitPrice ?? dec(0)),
      valueUsd: fixed(value),
      isStock,
      reserve: c.reserve,
      liquidationThreshold: fixed(threshold),
      maxLtv: fixed(maxLtv),
    };
  });
  const debt: DebtLeg[] = r.debt.map((x) => {
    const decimals = decimalsFor(x.symbol, false);
    const value = d(x.market_value_usd);
    const amount = d(x.borrowed_amount).div(dec(10).pow(decimals));
    return {
      mint: x.mint,
      symbol: x.symbol,
      decimals,
      amountRaw: fixed(d(x.borrowed_amount).ceil()),
      amount: fixed(amount),
      uiAmount: fixed(amount),
      multiplier: "1",
      priceUsd: fixed(ratio(value, amount)),
      valueUsd: fixed(value),
      isStock: false,
      reserve: x.reserve,
      borrowFactor: fixed(
        value.gt(0) ? d(x.bf_adjusted_usd ?? x.market_value_usd).div(value) : dec(1),
      ),
    };
  });
  return {
    protocol: "kamino",
    market: r.market,
    marketName: MARKET_NAMES[r.market] ?? "Kamino",
    id: r.account,
    owner: r.owner ?? "",
    collateral,
    debt,
    depositValueUsd: fixed(deposited),
    debtValueUsd: fixed(d(r.debt_value_usd)),
    debtValueAdjustedUsd: fixed(debtAdj),
    ltv: fixed(ratio(debtAdj, deposited)),
    liquidationLtv: fixed(threshold),
    health: debtAdj.gt(0) ? fixed(liqBorrow.div(debtAdj)) : null,
    hasStockCollateral: collateral.some((c) => c.isStock),
    readAt: r.minute,
    slot: r.last_update_slot ? Number(r.last_update_slot) : undefined,
  };
}

/** The wallet's Kamino loans from the recorder's latest snapshot, and the snapshot's minute. */
export async function recorderWalletLoans(
  wallet: string,
  oracles: OracleRead[],
): Promise<{ loans: Loan[]; minute: string | null }> {
  const rows = (await snapshot()).filter((r) => r.owner === wallet && r.protocol === "kamino");
  return { loans: rows.map((r) => toLoan(r, oracles)), minute: rows[0]?.minute ?? null };
}
