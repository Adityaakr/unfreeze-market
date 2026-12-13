import {
  fetchEncodedAccount,
  fetchEncodedAccounts,
  getBase58Decoder,
  getBase64Encoder,
  type Address,
  type Base58EncodedBytes,
  type Rpc,
  type SolanaRpcApi,
} from "@solana/kit";
import type { CollateralLeg, DebtLeg, Loan } from "@unfreeze/lending";

import {
  accountDiscriminator,
  decodeMarket,
  decodeObligation,
  decodePriceFeed,
  OBLIGATION_OFFSET,
  type Market,
  type Obligation,
  type PriceFeed,
} from "./codec";
import { REPLICA_LENDING_PROGRAM_ADDRESS } from "./constants";
import { REPLICA_DEPLOYMENT, type ReplicaDeployment, type ReplicaMarket } from "./deployment";
import { debtNow, health, limits } from "./math";

export type ReplicaRpc = Rpc<SolanaRpcApi>;
export type WithAddress<T> = T & { address: Address };

async function fetchDecoded<T>(rpc: ReplicaRpc, address: Address, decode: (d: Uint8Array) => T) {
  const a = await fetchEncodedAccount(rpc, address);
  if (!a.exists) return null;
  if (a.programAddress !== REPLICA_LENDING_PROGRAM_ADDRESS)
    throw new Error(`${address} is not owned by replica_lending`);
  return { ...decode(Uint8Array.from(a.data)), address } as WithAddress<T>;
}

export const fetchMarket = (rpc: ReplicaRpc, a: Address) =>
  fetchDecoded<Market>(rpc, a, decodeMarket);
export const fetchObligation = (rpc: ReplicaRpc, a: Address) =>
  fetchDecoded<Obligation>(rpc, a, decodeObligation);

/** Feeds by mint for one market. */
export async function fetchFeeds(
  rpc: ReplicaRpc,
  m: Market,
): Promise<Map<string, WithAddress<PriceFeed>>> {
  const accts = await fetchEncodedAccounts(
    rpc,
    m.reserves.map((r) => r.feed),
  );
  const out = new Map<string, WithAddress<PriceFeed>>();
  accts.forEach((a, i) => {
    if (a.exists)
      out.set(m.reserves[i]!.mint, {
        ...decodePriceFeed(Uint8Array.from(a.data)),
        address: a.address,
      });
  });
  return out;
}

const b58 = getBase58Decoder();
const b64 = getBase64Encoder();

/** Obligations of one market, optionally of one owner. */
export async function listObligations(
  rpc: ReplicaRpc,
  market: Address,
  owner?: Address,
): Promise<WithAddress<Obligation>[]> {
  const filters: { memcmp: { offset: bigint; bytes: Base58EncodedBytes; encoding: "base58" } }[] = [
    {
      memcmp: {
        offset: 0n,
        bytes: b58.decode(accountDiscriminator("Obligation")) as Base58EncodedBytes,
        encoding: "base58",
      },
    },
    {
      memcmp: {
        offset: OBLIGATION_OFFSET.market,
        bytes: market as unknown as Base58EncodedBytes,
        encoding: "base58",
      },
    },
  ];
  if (owner)
    filters.push({
      memcmp: {
        offset: OBLIGATION_OFFSET.owner,
        bytes: owner as unknown as Base58EncodedBytes,
        encoding: "base58",
      },
    });
  const res = await rpc
    .getProgramAccounts(REPLICA_LENDING_PROGRAM_ADDRESS, { encoding: "base64", filters })
    .send();
  return res.map((a) => ({
    ...decodeObligation(Uint8Array.from(b64.encode(a.account.data[0]))),
    address: a.pubkey,
  }));
}

const fix = (n: bigint, decimals: number): string => {
  const neg = n < 0n;
  const s = (neg ? -n : n).toString().padStart(decimals + 1, "0");
  const out = decimals ? `${s.slice(0, -decimals)}.${s.slice(-decimals)}` : s;
  return (neg ? "-" : "") + out.replace(/\.?0+$/, "");
};
const mulStr = (a: string, b: string) => String(Number(a) * Number(b));

/**
 * A replica obligation as an @unfreeze/lending Loan, so the Position screen and the engine
 * treat it exactly like a mainnet loan. Prices come from the replica feeds (per protocol unit);
 * the multiplier is the replica mint's (copied from mainnet).
 */
export function toLoan(
  dm: ReplicaMarket,
  m: Market,
  o: WithAddress<Obligation>,
  feeds: Map<string, PriceFeed>,
  nowSecs: bigint,
): Loan {
  const collateral: CollateralLeg[] = [];
  for (const r of m.reserves) {
    const raw = o.deposits[r.slot] ?? 0n;
    if (raw === 0n) continue;
    const rr = dm.reserves.find((x) => x.slot === r.slot);
    const f = feeds.get(r.mint);
    const amount = fix(raw, r.decimals);
    const price = f ? fix(f.price, 8) : "0";
    const multiplier = rr?.multiplier ?? "1";
    collateral.push({
      mint: r.mint,
      symbol: r.symbol,
      decimals: r.decimals,
      amountRaw: raw.toString(),
      amount,
      uiAmount: mulStr(amount, multiplier),
      multiplier,
      priceUsd: price,
      valueUsd: mulStr(amount, price),
      isStock: true,
      reserve: r.feed,
      liquidationThreshold: String(r.liqThresholdBps / 10_000),
      maxLtv: String(r.ltvBps / 10_000),
    });
  }
  const debtRaw = debtNow(m, o, nowSecs);
  const debtAmt = fix(debtRaw, m.quoteDecimals);
  const debt: DebtLeg[] =
    debtRaw > 0n
      ? [
          {
            mint: m.quoteMint,
            symbol: "USDC",
            decimals: m.quoteDecimals,
            amountRaw: debtRaw.toString(),
            amount: debtAmt,
            uiAmount: debtAmt,
            multiplier: "1",
            priceUsd: "1",
            valueUsd: debtAmt,
            isStock: false,
            reserve: m.liquidityVault,
            borrowFactor: "1",
          },
        ]
      : [];
  const l = limits(m, { deposits: o.deposits, debt: debtRaw }, feeds);
  const dep = fix(l.collateral, 8);
  const ltv = l.collateral > 0n ? Number(l.debt) / Number(l.collateral) : 0;
  const liqLtv = l.collateral > 0n ? Number(l.liquidation) / Number(l.collateral) : 0;
  const h = health(l);
  return {
    protocol: dm.protocol,
    market: dm.address,
    marketName: dm.name,
    id: o.address,
    owner: o.owner,
    collateral,
    debt,
    depositValueUsd: dep,
    debtValueUsd: debtAmt,
    debtValueAdjustedUsd: debtAmt,
    ltv: String(ltv),
    liquidationLtv: String(liqLtv),
    health: h === null ? null : String(h),
    hasStockCollateral: collateral.length > 0,
    readAt: new Date(Number(nowSecs) * 1000).toISOString(),
  };
}

export interface ReplicaMarketState {
  deployment: ReplicaMarket;
  market: WithAddress<Market>;
  feeds: Map<string, WithAddress<PriceFeed>>;
}

export async function readMarkets(
  rpc: ReplicaRpc,
  d: ReplicaDeployment = REPLICA_DEPLOYMENT,
): Promise<ReplicaMarketState[]> {
  return Promise.all(
    d.markets.map(async (dm) => {
      const market = await fetchMarket(rpc, dm.address as Address);
      if (!market) throw new Error(`replica market ${dm.key} not found on devnet`);
      return { deployment: dm, market, feeds: await fetchFeeds(rpc, market) };
    }),
  );
}

/** Every replica loan of a wallet across the replica markets. */
export async function readWalletLoans(
  rpc: ReplicaRpc,
  owner: Address,
  d: ReplicaDeployment = REPLICA_DEPLOYMENT,
  nowSecs = BigInt(Math.floor(Date.now() / 1000)),
): Promise<{ loans: Loan[]; markets: ReplicaMarketState[] }> {
  const markets = await readMarkets(rpc, d);
  const loans: Loan[] = [];
  for (const s of markets) {
    const obs = await listObligations(rpc, s.market.address, owner);
    for (const o of obs) loans.push(toLoan(s.deployment, s.market, o, s.feeds, nowSecs));
  }
  return { loans, markets };
}
