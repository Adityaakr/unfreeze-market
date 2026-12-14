// Server-only: the devnet keeper (oracle mirror + liquidator) and the demo faucet.
// Keys come from env (REPLICA_KEEPER_SECRET); nothing here runs in the browser.
import { address, lamports, type Address, type Instruction, type KeyPairSigner } from "@solana/kit";
import { getTransferSolInstruction } from "@solana-program/system";
import { getMintToCheckedInstruction } from "@solana-program/token-2022";
import {
  devnetClients,
  sendInstructions,
  signerFromSecret,
  type Clients,
} from "@unfreeze/cover-client/server";
import { CoinGecko } from "@unfreeze/coingecko";
import type { OracleReading } from "@unfreeze/lending";

import { ata, createAtaIx } from "./actions";
import type { Market, PriceFeed } from "./codec";
import { DEVNET_RPC_URL, PRICE_SCALE } from "./constants";
import {
  REPLICA_DEPLOYMENT,
  replicaMints,
  type ReplicaDeployment,
  type ReplicaMarket,
} from "./deployment";
import { getLiquidateInstruction, getPostPriceInstruction } from "./instructions";
import { debtNow, limits } from "./math";
import { listObligations, readMarkets, type ReplicaMarketState, type WithAddress } from "./read";

export { devnetClients, sendInstructions, signerFromSecret, type Clients };
export * from "./relay";

export const replicaClients = (
  url = process.env.REPLICA_RPC_URL ?? process.env.COVER_RPC_URL ?? DEVNET_RPC_URL,
) => devnetClients(url);

export function keeperFromEnv(): Promise<KeyPairSigner> {
  const s = process.env.REPLICA_KEEPER_SECRET;
  if (!s) throw new Error("REPLICA_KEEPER_SECRET is not set");
  return signerFromSecret(s);
}

/** "123.456" USD -> price x 1e8 (rounded half up). */
export function toPriceE8(usd: string): bigint {
  const [i = "0", f = ""] = usd.split(".");
  const frac = (f + "000000000").slice(0, 9);
  const v = BigInt(i) * 1_000_000_000n + BigInt(frac);
  return (v + 5n) / 10n;
}

/** The mainnet oracle reading a replica reserve copies: same protocol, same market (Kamino) or vault (Jupiter). */
export function sourceReading(
  dm: ReplicaMarket,
  r: ReplicaMarket["reserves"][number],
  readings: OracleReading[],
): OracleReading | undefined {
  return readings.find((x) =>
    x.protocol === "kamino"
      ? dm.protocol === "kamino" && x.market === dm.mirrors.market && x.symbol === r.symbol
      : dm.protocol === "jupiter" && x.reserve === r.mainnetReserve,
  );
}

export interface MirrorResult {
  market: string;
  symbol: string;
  price: string | null;
  mode: string;
  changed: boolean;
  /** Where the posted price came from. */
  source?: "coingecko" | "mainnet-oracle";
  skipped?: string;
}

/** Live USD price per share of each real (mainnet) xStock mint, from CoinGecko's on-chain price. */
export type LivePrices = Map<string, { perShareUsd: number; at: string }>;

/**
 * One CoinGecko call for every mainnet xStock mint the replica lists. The on-chain token price is
 * per UI token (one share); the replica oracle is per protocol unit, so it is multiplied by the
 * Scaled UI multiplier when posted.
 */
export async function coingeckoPrices(
  d: ReplicaDeployment = REPLICA_DEPLOYMENT,
  cg: CoinGecko = CoinGecko.fromEnv(),
): Promise<LivePrices> {
  const mints = [...new Set(d.markets.flatMap((m) => m.reserves.map((r) => r.mainnetMint)))];
  const r = await cg.onchainTokenPrice("solana", mints);
  const prices = r.data.attributes.token_prices;
  const at = new Date().toISOString();
  const out: LivePrices = new Map();
  for (const m of mints) {
    const v = Number(prices[m] ?? prices[m.toLowerCase()]);
    if (Number.isFinite(v) && v > 0) out.set(m, { perShareUsd: v, at });
  }
  return out;
}

/**
 * What one replica feed posts. The real oracle's mode is the schedule: frozen -> its held price,
 * market closed, its last change time; publishing -> CoinGecko's live price per share times the
 * multiplier (or the real oracle's price if CoinGecko has none), and the program stamps the change.
 */
export function feedPrice(
  src: Pick<OracleReading, "mode" | "priceUsd" | "lastPriceChangeTs">,
  r: { mainnetMint: string; multiplier: string },
  live: LivePrices,
): { usd: string; open: boolean; sourceChangeTs: bigint; source: "coingecko" | "mainnet-oracle" } {
  const open = src.mode !== "frozen";
  const cg = open ? live.get(r.mainnetMint) : undefined;
  if (cg)
    return {
      usd: perUnitUsd(cg.perShareUsd, r.multiplier),
      open,
      sourceChangeTs: 0n,
      source: "coingecko",
    };
  return {
    usd: src.priceUsd,
    open,
    sourceChangeTs: src.lastPriceChangeTs ? BigInt(src.lastPriceChangeTs) : 0n,
    source: "mainnet-oracle",
  };
}

/** USD per share x multiplier -> the protocol-unit price string the program takes. */
export function perUnitUsd(perShareUsd: number, multiplier: string): string {
  return (perShareUsd * Number(multiplier)).toFixed(8);
}

/**
 * Post every replica feed (one transaction per market). The real market's own oracle decides the
 * schedule: while it is frozen (weekend, holiday) the replica posts the same held price with
 * market_open = false and the source's last change time, so it freezes and unfreezes with the real
 * market. While it publishes, the replica posts the live CoinGecko price of the real xStock
 * (`live`), falling back to the mainnet oracle's own price when CoinGecko has none.
 */
export async function mirrorOracles(
  c: Clients,
  keeper: KeyPairSigner,
  readings: OracleReading[],
  d: ReplicaDeployment = REPLICA_DEPLOYMENT,
  states?: ReplicaMarketState[],
  live: LivePrices = new Map(),
): Promise<{ results: MirrorResult[]; signatures: string[] }> {
  const markets = states ?? (await readMarkets(c.rpc, d));
  const results: MirrorResult[] = [];
  const signatures: string[] = [];
  for (const s of markets) {
    const ixs: Instruction[] = [];
    for (const r of s.deployment.reserves) {
      const src = sourceReading(s.deployment, r, readings);
      const feed = s.feeds.get(r.mint);
      if (!src || !feed) {
        results.push({
          market: s.deployment.key,
          symbol: r.symbol,
          price: null,
          mode: "unknown",
          changed: false,
          skipped: "no mainnet reading",
        });
        continue;
      }
      const pick = feedPrice(src, r, live);
      const price = toPriceE8(pick.usd);
      ixs.push(
        getPostPriceInstruction({
          keeper: keeper.address,
          market: s.market.address,
          feed: feed.address,
          price,
          marketOpen: pick.open,
          sourceChangeTs: pick.sourceChangeTs,
        }),
      );
      results.push({
        market: s.deployment.key,
        symbol: r.symbol,
        price: pick.usd,
        mode: src.mode,
        changed: price !== feed.price,
        source: pick.source,
      });
    }
    if (ixs.length) signatures.push(await sendInstructions(c, keeper, ixs));
  }
  return { results, signatures };
}

/** Post one price by hand (scripts: rehearsals, tests). */
export async function postPrice(
  c: Clients,
  keeper: KeyPairSigner,
  market: Address,
  feed: Address,
  price: bigint,
  open: boolean,
) {
  return sendInstructions(c, keeper, [
    getPostPriceInstruction({ keeper: keeper.address, market, feed, price, marketOpen: open }),
  ]);
}

export interface LiquidationResult {
  market: string;
  obligation: string;
  owner: string;
  health: number;
  repaid?: string;
  signature?: string;
  error?: string;
}

/**
 * Liquidate every replica obligation whose health is below 1 at the replica oracle, like the
 * real markets' liquidator bots: repay up to the close factor against the largest collateral leg.
 * The keeper mints itself the replica USDC it repays with (it is the mint authority).
 * `graceSecs` leaves a loan alone that long after it is first seen unhealthy, so a user can
 * liquidate it from their own wallet first; `seen` carries first-seen times between passes.
 */
export async function liquidateUnhealthy(
  c: Clients,
  keeper: KeyPairSigner,
  d: ReplicaDeployment = REPLICA_DEPLOYMENT,
  states?: ReplicaMarketState[],
  opts: { graceSecs?: number; seen?: Map<string, number> } = {},
): Promise<LiquidationResult[]> {
  const grace = opts.graceSecs ?? 0;
  const seen = opts.seen ?? new Map<string, number>();
  const markets = states ?? (await readMarkets(c.rpc, d));
  const now = BigInt(Math.floor(Date.now() / 1000));
  const out: LiquidationResult[] = [];
  for (const s of markets) {
    const m = s.market;
    const obs = await listObligations(c.rpc, m.address);
    for (const o of obs) {
      const debt = debtNow(m, o, now);
      if (debt === 0n) continue;
      let l;
      try {
        l = limits(m, { deposits: o.deposits, debt }, s.feeds);
      } catch {
        continue;
      }
      if (l.liquidation >= l.debt) {
        seen.delete(o.address);
        continue;
      }
      const first = seen.get(o.address) ?? Number(now);
      seen.set(o.address, first);
      if (Number(now) - first < grace) continue;
      const health = Number(l.liquidation) / Number(l.debt);
      const r = biggestLeg(m, o.deposits, s.feeds);
      if (!r) continue;
      const one = 10n ** BigInt(m.quoteDecimals);
      let repay = (debt * BigInt(m.closeFactorBps)) / 10_000n;
      if (debt - repay < one) repay = debt;
      try {
        const sig = await liquidate(c, keeper, m, o.address, r, repay);
        out.push({
          market: s.deployment.key,
          obligation: o.address,
          owner: o.owner,
          health,
          repaid: repay.toString(),
          signature: sig,
        });
      } catch (e) {
        out.push({
          market: s.deployment.key,
          obligation: o.address,
          owner: o.owner,
          health,
          error: e instanceof Error ? e.message.slice(0, 300) : String(e),
        });
      }
    }
  }
  return out;
}

function biggestLeg(m: Market, deposits: bigint[], feeds: Map<string, PriceFeed>) {
  let best: (Market["reserves"][number] & { value: bigint }) | null = null;
  for (const r of m.reserves) {
    const raw = deposits[r.slot] ?? 0n;
    const p = feeds.get(r.mint)?.price;
    if (!raw || !p) continue;
    const value = (raw * p) / 10n ** BigInt(r.decimals);
    if (!best || value > best.value) best = { ...r, value };
  }
  return best;
}

async function liquidate(
  c: Clients,
  keeper: KeyPairSigner,
  m: WithAddress<Market>,
  obligation: Address,
  r: Market["reserves"][number],
  repay: bigint,
): Promise<string> {
  const usdc = await ata(keeper.address, m.quoteMint, m.quoteTokenProgram);
  const coll = await ata(keeper.address, r.mint, r.tokenProgram);
  return sendInstructions(c, keeper, [
    await createAtaIx(keeper, keeper.address, m.quoteMint, m.quoteTokenProgram),
    await createAtaIx(keeper, keeper.address, r.mint, r.tokenProgram),
    getMintToCheckedInstruction(
      {
        mint: m.quoteMint,
        token: usdc,
        mintAuthority: keeper,
        amount: repay,
        decimals: m.quoteDecimals,
      },
      { programAddress: m.quoteTokenProgram },
    ),
    getLiquidateInstruction({
      liquidator: keeper.address,
      market: m.address,
      obligation,
      collateralMint: r.mint,
      collateralVault: r.vault,
      liquidatorCollateral: coll,
      quoteMint: m.quoteMint,
      liquidityVault: m.liquidityVault,
      liquidatorQuote: usdc,
      collateralTokenProgram: r.tokenProgram,
      quoteTokenProgram: m.quoteTokenProgram,
      slot: r.slot,
      repayAmount: repay,
      feeds: m.reserves.map((x) => x.feed),
    }),
  ]);
}

/** Shares -> raw protocol units of a Scaled UI mint (floor). */
export function sharesToRaw(shares: number, decimals: number, multiplier: string): bigint {
  const raw = Math.floor((shares / Number(multiplier)) * 10 ** decimals);
  return BigInt(raw);
}

export interface FundInput {
  /** Replica USDC, whole dollars. */
  usdc?: number;
  /** Replica stock shares by symbol (e.g. { TSLAx: 5 }). */
  shares?: Record<string, number>;
  /** Devnet SOL for fees and rent, in SOL. */
  sol?: number;
}

/** Mint replica USDC and stock to a wallet's ATAs and send it a little devnet SOL. */
export async function fundWallet(
  c: Clients,
  keeper: KeyPairSigner,
  wallet: Address,
  input: FundInput,
  d: ReplicaDeployment = REPLICA_DEPLOYMENT,
): Promise<string> {
  const ixs: Instruction[] = [];
  if (input.sol && input.sol > 0)
    ixs.push(
      getTransferSolInstruction({
        source: keeper,
        destination: wallet,
        amount: lamports(BigInt(Math.round(input.sol * 1e9))),
      }),
    );
  const usdcProgram = address("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
  if (input.usdc && input.usdc > 0) {
    const mint = d.usdcMint as Address;
    ixs.push(await createAtaIx(keeper, wallet, mint, usdcProgram));
    ixs.push(
      getMintToCheckedInstruction(
        {
          mint,
          token: await ata(wallet, mint, usdcProgram),
          mintAuthority: keeper,
          amount: BigInt(Math.round(input.usdc * 10 ** d.usdcDecimals)),
          decimals: d.usdcDecimals,
        },
        { programAddress: usdcProgram },
      ),
    );
  }
  const t22 = address("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
  for (const [symbol, shares] of Object.entries(input.shares ?? {})) {
    const r = replicaMints(d).find((x) => x.symbol === symbol);
    if (!r || shares <= 0) continue;
    const mint = r.mint as Address;
    ixs.push(await createAtaIx(keeper, wallet, mint, t22));
    ixs.push(
      getMintToCheckedInstruction(
        {
          mint,
          token: await ata(wallet, mint, t22),
          mintAuthority: keeper,
          amount: sharesToRaw(shares, r.decimals, r.multiplier),
          decimals: r.decimals,
        },
        { programAddress: t22 },
      ),
    );
  }
  if (!ixs.length) throw new Error("nothing to fund");
  return sendInstructions(c, keeper, ixs);
}

export const PRICE_E8 = PRICE_SCALE;
