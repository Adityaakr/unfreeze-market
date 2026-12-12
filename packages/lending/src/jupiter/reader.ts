// Jupiter Lend reads: wallet positions (REST), whole-vault positions (@jup-ag/lend-read account
// decoding, batched) and the vault oracle (Chainlink Data Streams report account).
import { Client } from "@jup-ag/lend-read";
import { PublicKey, type Connection } from "@solana/web3.js";
import Decimal from "decimal.js";
import { isStockMint, JUPITER_STOCK_VAULT_IDS } from "../config.js";
import { classifyOracle } from "../oracle-mode.js";
import { createConnection, fetchJson, rpcUrl } from "../rpc.js";
import { getScaledUiConfigs, type ScaledUiConfig } from "../token2022.js";
import type { Loan, OracleReading } from "../types.js";
import {
  getJupiterVaults,
  getJupiterWalletPositions,
  JUP_ORACLE_PRICE_SCALE,
  type JupApiPosition,
  type JupVault,
} from "./api.js";
import { decodeStreamReport, reportMatchesApi } from "./oracle.js";
import { debtAtTick, MIN_TICK } from "./tick-math.js";

const INTERNAL_DECIMALS = 9;
const EXCHANGE_PRICE_PRECISION = 10n ** 12n;

export function isStockVault(v: JupVault): boolean {
  return (
    (JUPITER_STOCK_VAULT_IDS as readonly number[]).includes(v.id) ||
    isStockMint(v.supplyToken.address, v.supplyToken.symbol)
  );
}

export async function getJupiterStockVaults(): Promise<JupVault[]> {
  return (await getJupiterVaults()).filter(isStockVault);
}

/** Vault oracle price as borrow-token per collateral unit (≈ USD for stablecoin debt). */
export function vaultOraclePrice(
  v: JupVault,
  which: "oraclePrice" | "oraclePriceLiquidate" = "oraclePriceLiquidate",
): Decimal {
  return new Decimal(v[which]).div(new Decimal(10).pow(JUP_ORACLE_PRICE_SCALE));
}

export function vaultName(v: JupVault): string {
  return `Jupiter Lend ${v.supplyToken.symbol}/${v.borrowToken.symbol} #${v.id}`;
}

interface PositionAmounts {
  vault: JupVault;
  nftId: number;
  owner: string;
  /** Collateral in token units (supply decimals). */
  supply: Decimal;
  /** Debt in token units (borrow decimals). */
  borrow: Decimal;
  supplyRaw: string;
  borrowRaw: string;
  tick: number;
}

/** Builds the shared Loan model from position amounts. Prices are in the borrow token. Pure. */
export function jupiterPositionToLoan(
  p: PositionAmounts,
  mult: string = "1",
  readAt = new Date(),
): Loan {
  const v = p.vault;
  const price = vaultOraclePrice(v);
  const lt = new Decimal(v.liquidationThreshold).div(1000);
  const cf = new Decimal(v.collateralFactor).div(1000);
  const colValue = p.supply.mul(price);
  const debtValue = p.borrow;
  const ltv = colValue.gt(0) ? debtValue.div(colValue) : new Decimal(0);
  return {
    protocol: "jupiter",
    market: v.address,
    marketName: vaultName(v),
    id: `jup:${v.id}:${p.nftId}`,
    owner: p.owner,
    collateral: [
      {
        mint: v.supplyToken.address,
        symbol: v.supplyToken.symbol,
        decimals: v.supplyToken.decimals,
        amountRaw: p.supplyRaw,
        amount: p.supply.toString(),
        uiAmount: p.supply.mul(mult).toString(),
        multiplier: mult,
        priceUsd: price.toString(),
        valueUsd: colValue.toString(),
        isStock: isStockVault(v),
        reserve: v.address,
        liquidationThreshold: lt.toString(),
        maxLtv: cf.toString(),
      },
    ],
    debt: p.borrow.gt(0)
      ? [
          {
            mint: v.borrowToken.address,
            symbol: v.borrowToken.symbol,
            decimals: v.borrowToken.decimals,
            amountRaw: p.borrowRaw,
            amount: p.borrow.toString(),
            uiAmount: p.borrow.toString(),
            multiplier: "1",
            priceUsd: "1",
            valueUsd: debtValue.toString(),
            isStock: false,
            reserve: v.address,
            borrowFactor: "1",
          },
        ]
      : [],
    depositValueUsd: colValue.toString(),
    debtValueUsd: debtValue.toString(),
    debtValueAdjustedUsd: debtValue.toString(),
    ltv: ltv.toString(),
    liquidationLtv: lt.toString(),
    health: debtValue.gt(0) ? lt.div(ltv).toString() : null,
    hasStockCollateral: isStockVault(v),
    readAt: readAt.toISOString(),
  };
}

function fromApiPosition(p: JupApiPosition): PositionAmounts {
  const v = p.vault;
  return {
    vault: v,
    nftId: p.id,
    owner: p.ownerAddress,
    supply: new Decimal(p.supply).div(new Decimal(10).pow(v.supplyToken.decimals)),
    borrow: new Decimal(p.borrow).div(new Decimal(10).pow(v.borrowToken.decimals)),
    supplyRaw: p.supply,
    borrowRaw: p.borrow,
    tick: p.tick,
  };
}

async function multiplierMap(mints: string[]): Promise<Map<string, ScaledUiConfig>> {
  return mints.length ? getScaledUiConfigs([...new Set(mints)]) : new Map();
}

/** A wallet's Jupiter Lend loans (every vault; `hasStockCollateral` marks stock vaults). */
export async function getJupiterWalletLoans(wallet: string): Promise<Loan[]> {
  const positions = (await getJupiterWalletPositions(wallet)).filter(
    (p) => !p.isSupplyPosition || p.supply !== "0",
  );
  const mults = await multiplierMap(positions.map((p) => p.vault.supplyToken.address));
  return positions.map((p) =>
    jupiterPositionToLoan(fromApiPosition(p), mults.get(p.vault.supplyToken.address)?.multiplier),
  );
}

// lend-read keeps these members protected; we use them for batched account decoding.
interface VaultInternals {
  pda: {
    deriveTick(a: { vaultId: number; tick: number }): PublicKey;
  };
  program: {
    account: {
      tick: {
        fetchMultiple(
          keys: PublicKey[],
        ): Promise<Array<{ isLiquidated: number; totalIds: number } | null>>;
      };
    };
  };
}

export function createJupiterClient(conn: Connection = createConnection()): Client {
  return new Client(conn);
}

/**
 * Every position in a Jupiter Lend vault, decoded from chain in batches. Owners are not resolved
 * (one RPC call each); pass `resolveOwners` to look up owners for the N riskiest loans.
 */
export async function getJupiterVaultLoans(
  vaultId: number,
  opts: { resolveOwners?: number; client?: Client; vault?: JupVault; ids?: number[] } = {},
): Promise<Loan[]> {
  const client = opts.client ?? createJupiterClient();
  const vault = opts.vault ?? (await getJupiterVaults()).find((v) => v.id === vaultId);
  if (!vault) throw new Error(`Jupiter vault ${vaultId} not found`);
  const internals = client.vault as unknown as VaultInternals;
  const data = await client.vault.getVaultEntireData(vaultId);
  const supplyEx = BigInt(data.exchangePricesAndRates.vaultSupplyExchangePrice.toString());
  const borrowEx = BigInt(data.exchangePricesAndRates.vaultBorrowExchangePrice.toString());
  const ids = opts.ids ?? Array.from({ length: data.vaultState.totalPositions }, (_, i) => i + 1);
  const raw: Array<{
    nftId: number;
    pos: NonNullable<Awaited<ReturnType<Client["vault"]["batchGetUserPositions"]>>[number]>;
  }> = [];
  for (let i = 0; i < ids.length; i += 1000) {
    const chunk = ids.slice(i, i + 1000);
    const got = await client.vault.batchGetUserPositions(
      chunk.map((positionId) => ({ vaultId, positionId })),
    );
    got.forEach((pos, j) => {
      if (pos) raw.push({ nftId: chunk[j]!, pos });
    });
  }
  const ticks = [...new Set(raw.map((r) => r.pos.tick).filter((t) => t > MIN_TICK))];
  const tickData = new Map<number, { isLiquidated: number; totalIds: number } | null>();
  for (let i = 0; i < ticks.length; i += 100) {
    const chunk = ticks.slice(i, i + 100);
    const got = await internals.program.account.tick.fetchMultiple(
      chunk.map((tick) => internals.pda.deriveTick({ vaultId, tick })),
    );
    got.forEach((t, j) => tickData.set(chunk[j]!, t));
  }
  const pow9 = new Decimal(10).pow(INTERNAL_DECIMALS);
  const amounts: PositionAmounts[] = [];
  for (const { nftId, pos } of raw) {
    let colRaw = BigInt(pos.supplyAmount.toString());
    let debtRaw = 0n;
    const dust = BigInt(pos.dustDebtAmount.toString());
    if (!pos.isSupplyOnlyPosition && pos.tick > MIN_TICK) {
      const t = tickData.get(pos.tick);
      if (t && (t.isLiquidated === 1 || t.totalIds > pos.tickId)) {
        // Liquidated tick: let the SDK walk the branches for this (rare) position.
        const cur = await client.vault.getCurrentPositionState({ vaultId, position: pos });
        colRaw = BigInt(cur.colRaw.toString());
        debtRaw = BigInt(cur.debtRaw.toString());
        const curDust = BigInt(cur.dustDebtRaw.toString());
        debtRaw = debtRaw > curDust ? debtRaw - curDust : 0n;
      } else {
        const d = debtAtTick(pos.tick, colRaw);
        debtRaw = d > dust ? d - dust : 0n;
      }
    }
    const col = (colRaw * supplyEx) / EXCHANGE_PRICE_PRECISION;
    const debt = (debtRaw * borrowEx) / EXCHANGE_PRICE_PRECISION;
    if (col === 0n && debt === 0n) continue;
    amounts.push({
      vault,
      nftId,
      owner: "",
      supply: new Decimal(col.toString()).div(pow9),
      borrow: new Decimal(debt.toString()).div(pow9),
      supplyRaw: (col / 10n ** BigInt(INTERNAL_DECIMALS - vault.supplyToken.decimals)).toString(),
      borrowRaw: (debt / 10n ** BigInt(INTERNAL_DECIMALS - vault.borrowToken.decimals)).toString(),
      tick: pos.tick,
    });
  }
  const mult =
    (await multiplierMap([vault.supplyToken.address])).get(vault.supplyToken.address)?.multiplier ??
    "1";
  const loans = amounts.map((a) => jupiterPositionToLoan(a, mult));
  const n = opts.resolveOwners ?? 0;
  if (n > 0) {
    const byId = new Map(raw.map((r) => [r.nftId, r.pos]));
    const riskiest = [...loans]
      .filter((l) => l.health !== null)
      .sort((a, b) => new Decimal(a.health!).cmp(b.health!))
      .slice(0, n);
    for (const l of riskiest) {
      const nftId = Number(l.id.split(":")[2]);
      const pos = byId.get(nftId);
      if (!pos) continue;
      const owner = await resolveNftOwner(pos.positionMint.toBase58());
      if (owner) l.owner = owner;
    }
  }
  return loans;
}

/** One Jupiter Lend position read from chain, with its owner. */
export async function getJupiterVaultLoan(vaultId: number, nftId: number): Promise<Loan | null> {
  const loans = await getJupiterVaultLoans(vaultId, { ids: [nftId], resolveOwners: 1 });
  return loans[0] ?? null;
}

/**
 * Owner of a Jupiter Lend position NFT: the holder of its only token account. Uses a filtered
 * getProgramAccounts because public RPCs throttle getTokenLargestAccounts hard.
 */
export async function resolveNftOwner(
  positionMint: string,
  url = rpcUrl(),
): Promise<string | null> {
  try {
    const res = await fetchJson<{
      result?: Array<{
        account: { data: { parsed: { info: { owner: string; tokenAmount: { amount: string } } } } };
      }>;
    }>(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "getProgramAccounts",
        params: [
          "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
          {
            encoding: "jsonParsed",
            filters: [{ dataSize: 165 }, { memcmp: { offset: 0, bytes: positionMint } }],
          },
        ],
      }),
    });
    const holder = res.result?.find((a) => a.account.data.parsed.info.tokenAmount.amount === "1");
    return holder?.account.data.parsed.info.owner ?? null;
  } catch {
    return null;
  }
}

/** Oracle price and freeze evidence for every Jupiter Lend stock vault. */
export async function getJupiterOracleReadings(
  conn: Connection = createConnection(),
  nowSec = Math.floor(Date.now() / 1000),
): Promise<OracleReading[]> {
  const vaults = await getJupiterStockVaults();
  const sources = vaults.map((v) => v.oracleSources[0]?.source).filter((s): s is string => !!s);
  const unique = [...new Set(sources)];
  const infos = await conn.getMultipleAccountsInfo(unique.map((s) => new PublicKey(s)));
  const reports = new Map(
    unique.map((s, i) => [s, infos[i] ? decodeStreamReport(infos[i]!.data) : null]),
  );
  const mults = await multiplierMap(vaults.map((v) => v.supplyToken.address));
  return vaults.map((v) => {
    const src = v.oracleSources[0]?.source ?? "";
    const rep = reports.get(src) ?? null;
    const ok = rep !== null && reportMatchesApi(rep, v.oraclePrice);
    const price = vaultOraclePrice(v, "oraclePrice");
    const m = mults.get(v.supplyToken.address)?.multiplier ?? "1";
    const lastChange = ok ? rep!.lastPriceChangeTs : null;
    return {
      protocol: "jupiter",
      market: v.address,
      marketName: vaultName(v),
      reserve: v.address,
      vaultId: v.id,
      symbol: v.supplyToken.symbol,
      mint: v.supplyToken.address,
      priceUsd: price.toString(),
      multiplier: m,
      pricePerShareUsd: price.div(m).toString(),
      lastPriceChangeTs: lastChange,
      lastRefreshTs: ok ? rep!.observationTs : null,
      ...(ok ? { marketStatus: rep!.marketStatus } : {}),
      mode: classifyOracle(lastChange, nowSec),
      source: `jupiter lend vault oracle ${v.oracle} (chainlink data streams ${src})`,
      readAt: new Date(nowSec * 1000).toISOString(),
    } satisfies OracleReading;
  });
}
