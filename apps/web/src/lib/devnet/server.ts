import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { address, type Address, type Base64EncodedWireTransaction } from "@solana/kit";
import {
  REPLICA_DEPLOYMENT,
  REPLICA_LENDING_PROGRAM_ADDRESS,
  ata,
  buildUnsignedTransaction,
  createAtaIx,
  debtNow,
  fetchObligation,
  findObligationPda,
  fixInstructions,
  getLiquidateInstruction,
  health,
  limits,
  listObligations,
  openPositionInstructions,
  readMarkets,
  readWalletLoans,
  toLoan,
  type ReplicaFixKind,
  type ReplicaMarketState,
} from "@unfreeze/replica-client";
import { cached, invalidate, withTimeout } from "@/lib/desk/cache";
import { clockAt } from "@/lib/desk/clock";
import { buildLoanView, shadowsFor } from "@/lib/desk/position";
import type { OracleRead } from "@/lib/desk/oracles";
import type { PositionData } from "@/lib/desk/types";
import type {
  DevnetBalances,
  DevnetBuild,
  DevnetMarketView,
  DevnetPositionView,
  DevnetStatus,
} from "./types";
import { explorerTx } from "./net";

/** Shown under a wallet's loans: what is live and what the tokens are worth. */
const PORTFOLIO_NOTE =
  "Prices are live: the oracle posts CoinGecko's price of the real xStock every minute and freezes and reopens on the real market's schedule, with the real market's LTV, liquidation threshold and bonus. Loans use test tokens with no value.";

/** The market as users see it: the product shows one market per protocol, without "(devnet replica)". */
const marketLabel = (name: string) => name.replace(/\s*\(devnet replica\)\s*$/i, "");

export class DevnetError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

const D = REPLICA_DEPLOYMENT;
const USDC = 1_000_000;

async function clients() {
  const { replicaClients } = await import("@unfreeze/replica-client/server");
  return replicaClients(process.env.REPLICA_RPC_URL);
}

export function parseWallet(s: unknown): Address {
  if (typeof s !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s.trim()))
    throw new DevnetError("Not a Solana address.");
  return address(s.trim());
}

function markets(): Promise<ReplicaMarketState[]> {
  return cached("devnet:markets", 15_000, async () => {
    const c = await clients();
    return withTimeout(readMarkets(c.rpc), 20_000, "devnet market read");
  });
}

const reserveOf = (key: string, symbol: string) =>
  D.markets.find((m) => m.key === key)?.reserves.find((r) => r.symbol === symbol);

/** The replica feeds as OracleRead, keyed by the feed address the replica Loan uses as `reserve`. */
function replicaOracles(states: ReplicaMarketState[]): OracleRead[] {
  const out: OracleRead[] = [];
  for (const s of states)
    for (const r of s.market.reserves) {
      const f = s.feeds.get(r.mint);
      const rr = reserveOf(s.deployment.key, r.symbol);
      if (!f || !rr) continue;
      const mult = Number(rr.multiplier);
      out.push({
        protocol: s.deployment.protocol,
        market: s.deployment.address,
        marketName: marketLabel(s.deployment.name),
        reserve: r.feed,
        symbol: r.symbol,
        asset: rr.asset,
        pricePerShare: Number(f.price) / 1e8 / mult,
        multiplier: mult,
        lastChange: new Date(Number(f.lastChangeTs) * 1000).toISOString(),
        lastRefresh: new Date(Number(f.publishTs) * 1000).toISOString(),
        mode: f.marketOpen ? "live" : "frozen",
        source: `oracle feed ${r.feed} on Solana devnet (CoinGecko price of mainnet reserve ${rr.mainnetReserve})`,
        readAt: new Date().toISOString(),
      });
    }
  return out;
}

/** Provenance written for mainnet loans names Kamino and Jupiter accounts; say what a replica account is. */
function relabel<T>(v: T): T {
  return JSON.parse(
    JSON.stringify(v)
      .replace(
        /Kamino reserve (\w+) \(klend-sdk\)|Jupiter Lend vault (\w+)/g,
        (_m, a: string, b: string) =>
          `Oracle feed ${a ?? b} (Unfreeze lending program, Solana devnet)`,
      )
      .replace(
        /Kamino obligation (\w+)|Jupiter Lend position (\w+)/g,
        (_m, a: string, b: string) =>
          `Loan account ${a ?? b} (Unfreeze lending program, Solana devnet)`,
      ),
  ) as T;
}

/** Position screen on devnet: the wallet's replica loans through the same engine as mainnet loans. */
export async function buildDevnetPositions(
  wallet: string,
  now = new Date(),
): Promise<PositionData> {
  const c = await clients();
  const owner = parseWallet(wallet);
  const states = await markets();
  const { loans } = await withTimeout(
    readWalletLoans(c.rpc, owner, D, BigInt(Math.floor(now.getTime() / 1000))),
    20_000,
    "devnet loan read",
  );
  // replica-client's Loan carries the deployment name ("Kamino xStocks (devnet replica)").
  const withDebt = loans
    .filter((l) => l.hasStockCollateral && Number(l.debtValueUsd) > 0)
    .map((l) => ({ ...l, marketName: marketLabel(l.marketName) }));
  const assets = [
    ...new Set(withDebt.flatMap((l) => l.collateral.map((x) => x.symbol.replace(/x$/, "")))),
  ];
  const clock = clockAt(now);
  const shadows = await shadowsFor(assets, now);
  const oracles = replicaOracles(states);
  const views = await Promise.all(
    withDebt.map((l) => buildLoanView(l, shadows, oracles, clock, false)),
  );
  views.sort((a, b) => (a.health.shadow ?? 99) - (b.health.shadow ?? 99));
  return {
    mode: "live",
    clock,
    wallet,
    loans: views.map(relabel),
    skipped: loans.length - withDebt.length,
    errors: [],
    notice: PORTFOLIO_NOTE,
    readAt: now.toISOString(),
  };
}

export async function devnetStatus(now = new Date()): Promise<DevnetStatus> {
  return cached("devnet:status", 15_000, async () => {
    const c = await clients();
    const states = await markets();
    const assets = [...new Set(D.markets.flatMap((m) => m.reserves.map((r) => r.asset)))];
    const shadows = await shadowsFor(assets, now).catch(() => new Map());
    const nowSec = BigInt(Math.floor(now.getTime() / 1000));
    const mk: DevnetMarketView[] = await Promise.all(
      states.map(async (s) => {
        const liq = await c.rpc
          .getTokenAccountBalance(s.market.liquidityVault)
          .send()
          .then((b) => Number(b.value.amount) / USDC)
          .catch(() => null);
        return {
          key: s.deployment.key,
          name: marketLabel(s.deployment.name),
          address: s.deployment.address,
          protocol: s.deployment.protocol,
          mirrors: s.deployment.mirrors.marketName,
          closeFactor: s.market.closeFactorBps / 10_000,
          borrowApr: s.market.borrowRateBps / 10_000,
          totalDebtUsd: Number(s.market.totalDebt) / USDC,
          liquidityUsd: liq,
          feeds: s.market.reserves.flatMap((r) => {
            const f = s.feeds.get(r.mint);
            const rr = reserveOf(s.deployment.key, r.symbol);
            if (!f || !rr) return [];
            const per = Number(f.price) / 1e8 / Number(rr.multiplier);
            const sh = shadows.get(rr.asset)?.price ?? null;
            return [
              {
                symbol: r.symbol,
                asset: rr.asset,
                name: rr.name,
                slot: r.slot,
                mint: r.mint,
                feed: r.feed,
                pricePerShare: per,
                multiplier: Number(rr.multiplier),
                lastChange: new Date(Number(f.lastChangeTs) * 1000).toISOString(),
                lastPost: new Date(Number(f.publishTs) * 1000).toISOString(),
                open: f.marketOpen,
                ltv: r.ltvBps / 10_000,
                liquidationThreshold: r.liqThresholdBps / 10_000,
                bonus: r.liqBonusBps / 10_000,
                mainnetReserve: rr.mainnetReserve,
                shadow: sh,
                gap: sh !== null ? sh / per - 1 : null,
              },
            ];
          }),
        };
      }),
    );
    const positions: DevnetPositionView[] = [];
    for (const s of states) {
      const obs = await listObligations(c.rpc, s.market.address).catch(() => []);
      for (const p of D.positions.filter((x) => x.market === s.deployment.address)) {
        const o = obs.find((x) => x.address === p.obligation);
        const loan = o ? toLoan(s.deployment, s.market, o, s.feeds, nowSec) : null;
        positions.push({
          label: p.label,
          owner: p.owner,
          obligation: p.obligation,
          market: s.deployment.key,
          marketName: marketLabel(s.deployment.name),
          symbol: loan?.collateral[0]?.symbol ?? p.label.split(" ")[0]!,
          debtUsd: loan ? Number(loan.debtValueUsd) : 0,
          collateralUsd: loan ? Number(loan.depositValueUsd) : 0,
          health: loan?.health ? Number(loan.health) : null,
          healthAtSeed: Number(p.mirrors.healthAtSeed),
          mirrors: {
            protocol: p.mirrors.protocol,
            account: p.mirrors.account,
            debtUsd: Number(p.mirrors.debtUsd),
            scale: Number(p.mirrors.scale),
          },
        });
      }
    }
    positions.sort((a, b) => (a.health ?? 99) - (b.health ?? 99));
    return {
      programId: D.programId,
      keeper: D.keeper,
      usdcMint: D.usdcMint,
      clock: clockAt(now),
      markets: mk,
      positions,
      readAt: now.toISOString(),
    };
  });
}

export async function balances(wallet: Address): Promise<DevnetBalances> {
  const c = await clients();
  const [sol, accts] = await Promise.all([
    c.rpc.getBalance(wallet, { commitment: "confirmed" }).send(),
    Promise.all(
      [
        "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
        "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
      ].map((p) =>
        c.rpc
          .getTokenAccountsByOwner(
            wallet,
            { programId: address(p) },
            { encoding: "jsonParsed", commitment: "confirmed" },
          )
          .send()
          .then((r) => r.value)
          .catch(() => []),
      ),
    ),
  ]);
  const mints = new Map<string, { symbol: string; multiplier: number }>();
  for (const m of D.markets)
    for (const r of m.reserves)
      mints.set(r.mint, { symbol: r.symbol, multiplier: Number(r.multiplier) });
  const shares: Record<string, number> = {};
  let usdc = 0;
  for (const a of accts.flat()) {
    const info = (
      a.account.data as {
        parsed?: { info?: { mint: string; tokenAmount: { amount: string; decimals: number } } };
      }
    ).parsed?.info;
    if (!info) continue;
    const amt = Number(info.tokenAmount.amount) / 10 ** info.tokenAmount.decimals;
    if (info.mint === D.usdcMint) usdc += amt;
    const m = mints.get(info.mint);
    if (m) shares[m.symbol] = (shares[m.symbol] ?? 0) + amt * m.multiplier;
  }
  return { wallet, sol: Number(sol.value) / 1e9, usdc, shares };
}

async function simulate(txBase64: string): Promise<NonNullable<DevnetBuild["simulation"]>> {
  const c = await clients();
  try {
    const r = await c.rpc
      .simulateTransaction(txBase64 as Base64EncodedWireTransaction, {
        encoding: "base64",
        sigVerify: false,
        replaceRecentBlockhash: true,
        commitment: "confirmed",
      })
      .send();
    const logs = [...(r.value.logs ?? [])];
    const err = r.value.err;
    return {
      ok: !err,
      message: err
        ? explain(
            JSON.stringify(err, (_, v: unknown) => (typeof v === "bigint" ? v.toString() : v)),
            logs,
          )
        : "Simulation passed.",
      unitsConsumed: r.value.unitsConsumed !== undefined ? Number(r.value.unitsConsumed) : null,
      logs: logs.slice(-12),
    };
  } catch (e) {
    return {
      ok: false,
      message: e instanceof Error ? e.message.slice(0, 240) : String(e),
      unitsConsumed: null,
      logs: [],
    };
  }
}

function explain(err: string, logs: string[]): string {
  const all = `${err} ${logs.join(" ")}`;
  const msg = /Error Message: ([^.]+)\./.exec(all)?.[1];
  if (/AccountNotFound|no record of a prior credit|debit an account/i.test(all))
    return "The wallet has no SOL for network fees. Get some at faucet.solana.com, then try again.";
  if (/insufficient funds/i.test(all))
    return "The wallet does not hold enough of that token. Use Get test funds first.";
  if (msg) return msg;
  return err.slice(0, 200);
}

/** The replica obligation at an address, or null when there is none (or it is another account). */
async function obligationAt(addr: Address) {
  const c = await clients();
  return fetchObligation(c.rpc, addr).catch(() => null);
}

// -- relay tickets ------------------------------------------------------------------------------
// The relay sends only transactions this server built in the last 10 minutes: each build returns a
// ticket, an HMAC over the transaction message and an expiry. Stateless, so it works across
// serverless instances.

const TICKET_TTL_MS = 10 * 60_000;

function relayKey(): Buffer {
  const s = process.env.REPLICA_KEEPER_SECRET;
  if (!s) throw new DevnetError("The devnet relay is not configured on this server.", 503);
  return createHmac("sha256", "unfreeze-devnet-relay").update(s).digest();
}

async function messageHash(txBase64: string): Promise<string> {
  const { VersionedTransaction } = await import("@solana/web3.js");
  const tx = VersionedTransaction.deserialize(Buffer.from(txBase64, "base64"));
  return createHash("sha256").update(tx.message.serialize()).digest("hex");
}

async function ticketFor(txBase64: string, now = Date.now()): Promise<string> {
  const exp = now + TICKET_TTL_MS;
  const mac = createHmac("sha256", relayKey())
    .update(`${exp}.${await messageHash(txBase64)}`)
    .digest("hex");
  return `${exp}.${mac}`;
}

async function checkTicket(ticket: unknown, signedBase64: string, now = Date.now()) {
  const [expS, mac] = typeof ticket === "string" ? ticket.split(".") : [];
  const exp = Number(expS);
  if (!mac || !Number.isFinite(exp)) throw new DevnetError("Build the transaction here first.");
  if (now > exp)
    throw new DevnetError("That transaction is older than 10 minutes. Build it again.", 410);
  const want = createHmac("sha256", relayKey())
    .update(`${exp}.${await messageHash(signedBase64)}`)
    .digest();
  const got = Buffer.from(mac, "hex");
  if (got.length !== want.length || !timingSafeEqual(got, want))
    throw new DevnetError("The relay sends only transactions this server built.", 403);
}

/** Simulate a built transaction and attach its relay ticket. */
async function finish(
  txBase64: string,
  summary: string,
  after: DevnetBuild["after"],
): Promise<DevnetBuild> {
  const simulation = await simulate(txBase64);
  return { ok: true, txBase64, ticket: await ticketFor(txBase64), summary, simulation, after };
}

/** Open (or add to) a replica loan: deposit `shares` of one stock and borrow `borrowUsd`. */
export async function buildOpen(i: {
  wallet: string;
  market: string;
  symbol: string;
  shares: number;
  borrowUsd: number;
}): Promise<DevnetBuild> {
  const owner = parseWallet(i.wallet);
  const states = await markets();
  const s = states.find((x) => x.deployment.key === i.market);
  if (!s) throw new DevnetError("Unknown market.");
  const r = s.market.reserves.find((x) => x.symbol === i.symbol);
  const rr = reserveOf(s.deployment.key, i.symbol);
  if (!r || !rr)
    throw new DevnetError(`${i.symbol} is not listed in ${marketLabel(s.deployment.name)}.`);
  if (!(i.shares >= 0) || !(i.borrowUsd >= 0) || (i.shares === 0 && i.borrowUsd === 0))
    throw new DevnetError("Enter shares to deposit or an amount to borrow.");
  const c = await clients();
  const obligation = await findObligationPda(s.market.address, owner, 0);
  const existing = await fetchObligation(c.rpc, obligation);
  const raw = BigInt(Math.floor((i.shares / Number(rr.multiplier)) * 10 ** r.decimals));
  const borrow = BigInt(Math.round(i.borrowUsd * USDC));
  const { instructions } = await openPositionInstructions({
    owner,
    market: s.market,
    slot: r.slot,
    collateralRaw: raw,
    borrow,
    obligationExists: !!existing,
  });
  const nowSec = BigInt(Math.floor(Date.now() / 1000));
  const deposits = [...(existing?.deposits ?? Array(8).fill(0n))] as bigint[];
  deposits[r.slot] = (deposits[r.slot] ?? 0n) + raw;
  const debt = (existing ? debtNow(s.market, existing, nowSec) : 0n) + borrow;
  const l = limits(s.market, { deposits, debt }, s.feeds);
  if (l.debt > l.borrow)
    throw new DevnetError(
      `That borrow is over the ${(r.ltvBps / 100).toFixed(0)}% max LTV at the replica oracle: borrow at most ${((Number(l.borrow) - Number(l.debt) + Number(borrow) * 100) / 1e8).toFixed(2)} USDC.`,
    );
  const txBase64 = await buildUnsignedTransaction(c.rpc, owner, instructions);
  return finish(
    txBase64,
    `${existing ? "" : "Create the loan, "}deposit ${i.shares} ${i.symbol}${borrow > 0n ? ` and borrow ${i.borrowUsd.toLocaleString("en-US")} USDC` : ""} on ${marketLabel(s.deployment.name)}`,
    {
      health: health(l),
      debtUsd: Number(debt) / USDC,
      collateralShares: (Number(deposits[r.slot]) / 10 ** r.decimals) * Number(rr.multiplier),
    },
  );
}

/** One of the three fixes on a replica loan, built for the owner's wallet and simulated on devnet. */
export async function buildFix(i: {
  wallet: string;
  obligation: string;
  kind: ReplicaFixKind;
  /** repay-from-wallet: USDC. add-collateral / repay-with-collateral: shares. */
  amount: number;
  symbol?: string;
}): Promise<DevnetBuild> {
  const owner = parseWallet(i.wallet);
  const obligationAddr = parseWallet(i.obligation);
  const c = await clients();
  const o = await obligationAt(obligationAddr);
  if (!o) throw new DevnetError("No loan at that address.", 404);
  if (o.owner !== owner && i.kind !== "repay-from-wallet")
    throw new DevnetError("Only the loan's owner can move its collateral.", 403);
  const states = await markets();
  const s = states.find((x) => x.market.address === o.market);
  if (!s) throw new DevnetError("The loan's market is not in this deployment.");
  if (!(i.amount > 0)) throw new DevnetError("Enter an amount.");
  const nowSec = BigInt(Math.floor(Date.now() / 1000));
  const debt0 = debtNow(s.market, o, nowSec);
  const deposits = [...o.deposits];
  let debt = debt0;
  let amount: bigint;
  let slot = 0;
  let what: string;
  if (i.kind === "repay-from-wallet") {
    amount = BigInt(Math.round(i.amount * USDC));
    debt = debt0 > amount ? debt0 - amount : 0n;
    what = `Repay ${i.amount.toLocaleString("en-US")} USDC`;
  } else {
    const r =
      s.market.reserves.find((x) => x.symbol === i.symbol) ??
      s.market.reserves.find((x) => (o.deposits[x.slot] ?? 0n) > 0n);
    const rr = r && reserveOf(s.deployment.key, r.symbol);
    if (!r || !rr) throw new DevnetError("Pick a collateral stock.");
    slot = r.slot;
    amount = BigInt(Math.floor((i.amount / Number(rr.multiplier)) * 10 ** r.decimals));
    if (i.kind === "add-collateral") {
      deposits[slot] = (deposits[slot] ?? 0n) + amount;
      what = `Add ${i.amount} ${r.symbol} of collateral`;
    } else {
      if ((o.deposits[slot] ?? 0n) < amount)
        throw new DevnetError(`The loan holds less ${r.symbol} than that.`);
      const price = s.feeds.get(r.mint)!.price;
      const net =
        (((amount * price) / 10n ** BigInt(r.decimals)) * BigInt(10_000 - s.market.swapFeeBps)) /
        10_000n /
        100n;
      const pay = net < debt0 ? net : debt0;
      const used = pay < net ? (amount * pay + net - 1n) / net : amount;
      deposits[slot] = (deposits[slot] ?? 0n) - used;
      debt = debt0 - pay;
      what = `Sell ${i.amount} ${r.symbol} to the market at the oracle less ${s.market.swapFeeBps / 100}% and repay ${(Number(pay) / USDC).toFixed(2)} USDC`;
      amount = used;
    }
  }
  const ixs = await fixInstructions({
    kind: i.kind,
    owner,
    market: s.market,
    obligation: obligationAddr,
    amount,
    slot,
    minRepay: i.kind === "repay-with-collateral" ? 1n : undefined,
  });
  const txBase64 = await buildUnsignedTransaction(c.rpc, owner, ixs);
  const l = limits(s.market, { deposits, debt }, s.feeds);
  const shares = s.market.reserves.reduce((n, r) => {
    const rr = reserveOf(s.deployment.key, r.symbol);
    return n + (Number(deposits[r.slot] ?? 0n) / 10 ** r.decimals) * Number(rr?.multiplier ?? 1);
  }, 0);
  return finish(txBase64, what, {
    health: health(l),
    debtUsd: Number(debt) / USDC,
    collateralShares: shares,
  });
}

/**
 * Liquidate an unhealthy replica loan from the user's own wallet, as a liquidator bot would on
 * mainnet: repay up to the close factor in replica USDC and receive that value of the loan's largest
 * collateral leg plus the liquidation bonus.
 */
export async function buildLiquidate(i: {
  wallet: string;
  obligation: string;
}): Promise<DevnetBuild> {
  const liquidator = parseWallet(i.wallet);
  const obligationAddr = parseWallet(i.obligation);
  const c = await clients();
  const o = await obligationAt(obligationAddr);
  if (!o) throw new DevnetError("No loan at that address.", 404);
  invalidate("devnet:markets");
  const states = await markets();
  const s = states.find((x) => x.market.address === o.market);
  if (!s) throw new DevnetError("The loan's market is not in this deployment.");
  const m = s.market;
  const nowSec = BigInt(Math.floor(Date.now() / 1000));
  const debt = debtNow(m, o, nowSec);
  if (debt === 0n) throw new DevnetError("The loan has no debt.");
  const l = limits(m, { deposits: o.deposits, debt }, s.feeds);
  const h = health(l);
  if (l.liquidation >= l.debt)
    throw new DevnetError(
      `The loan is healthy (${h?.toFixed(3)}): only loans below 1 can be liquidated.`,
      409,
    );
  let leg: (typeof m.reserves)[number] | null = null;
  let best = -1n;
  for (const r of m.reserves) {
    const v =
      ((o.deposits[r.slot] ?? 0n) * (s.feeds.get(r.mint)?.price ?? 0n)) / 10n ** BigInt(r.decimals);
    if (v > best) [best, leg] = [v, r];
  }
  if (!leg) throw new DevnetError("The loan holds no collateral.");
  const one = 10n ** BigInt(m.quoteDecimals);
  let repay = (debt * BigInt(m.closeFactorBps)) / 10_000n;
  if (debt - repay < one) repay = debt;
  const bal = await balances(liquidator);
  if (bal.usdc * USDC < Number(repay))
    throw new DevnetError(
      `Liquidating repays ${(Number(repay) / USDC).toFixed(2)} USDC; the wallet holds ${bal.usdc.toFixed(2)}. Use Get test funds first.`,
    );
  const ixs = [
    await createAtaIx(liquidator, liquidator, leg.mint, leg.tokenProgram),
    await getLiquidateInstruction({
      liquidator,
      market: m.address,
      obligation: obligationAddr,
      collateralMint: leg.mint,
      collateralVault: leg.vault,
      liquidatorCollateral: await ata(liquidator, leg.mint, leg.tokenProgram),
      quoteMint: m.quoteMint,
      liquidityVault: m.liquidityVault,
      liquidatorQuote: await ata(liquidator, m.quoteMint, m.quoteTokenProgram),
      collateralTokenProgram: leg.tokenProgram,
      quoteTokenProgram: m.quoteTokenProgram,
      slot: leg.slot,
      repayAmount: repay,
      feeds: m.reserves.map((x) => x.feed),
    }),
  ];
  const txBase64 = await buildUnsignedTransaction(c.rpc, liquidator, ixs);
  const rr = reserveOf(s.deployment.key, leg.symbol);
  const price = Number(s.feeds.get(leg.mint)!.price) / 1e8 / Number(rr?.multiplier ?? 1);
  const seizedShares = ((Number(repay) / USDC) * (1 + leg.liqBonusBps / 10_000)) / price;
  return finish(
    txBase64,
    `Liquidate at health ${h?.toFixed(3)}: repay ${(Number(repay) / USDC).toFixed(2)} USDC, receive about ${seizedShares.toFixed(4)} ${leg.symbol} (${leg.liqBonusBps / 100}% bonus)`,
    undefined,
  );
}

/** Claim a settled gap-cover policy to the buyer's wallet (relayed by /api/cover/submit). */
export async function buildCoverClaim(i: { wallet: string; policy: string }): Promise<DevnetBuild> {
  const buyer = parseWallet(i.wallet);
  const policy = parseWallet(i.policy);
  const { DEVNET_DEPLOYMENT, buildClaimTransaction, fetchPolicy } =
    await import("@unfreeze/cover-client");
  if (!DEVNET_DEPLOYMENT) throw new DevnetError("Gap cover is not deployed.", 503);
  const c = await clients();
  const p = await fetchPolicy(c.rpc, policy);
  if (!p) throw new DevnetError("No policy at that address.", 404);
  if (p.buyer !== buyer) throw new DevnetError("Only the policy's buyer can claim it.", 403);
  if (p.claimed) throw new DevnetError("This policy was already claimed.", 409);
  const txBase64 = await buildClaimTransaction(c.rpc, {
    buyer,
    pool: DEVNET_DEPLOYMENT.pool,
    series: p.series,
    policy,
    usdcMint: DEVNET_DEPLOYMENT.usdcMint,
  });
  return {
    ok: true,
    txBase64,
    summary: "Claim the policy's payout",
    simulation: await simulate(txBase64),
  };
}

const RELAY_PROGRAMS = new Set([
  REPLICA_LENDING_PROGRAM_ADDRESS as string,
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
  "11111111111111111111111111111111",
  "ComputeBudget111111111111111111111111111111",
]);

/** Relay a wallet-signed replica transaction (built here: see the ticket) to devnet and confirm it. */
export async function submit(
  signedBase64: string,
  ticket: unknown,
): Promise<{ signature: string; explorer: string }> {
  const { VersionedTransaction } = await import("@solana/web3.js");
  let tx;
  try {
    tx = VersionedTransaction.deserialize(Buffer.from(signedBase64, "base64"));
  } catch {
    throw new DevnetError("That is not a Solana transaction.");
  }
  const keys = tx.message.staticAccountKeys.map((k) => k.toBase58());
  const programs = tx.message.compiledInstructions.map((ix) => keys[ix.programIdIndex]!);
  if (!programs.includes(REPLICA_LENDING_PROGRAM_ADDRESS))
    throw new DevnetError("Only replica-lending transactions are relayed.");
  if (programs.some((p) => !RELAY_PROGRAMS.has(p)))
    throw new DevnetError("The transaction calls a program the relay does not send.");
  if (tx.signatures.every((s) => s.every((b) => b === 0)))
    throw new DevnetError("The transaction is not signed.");
  await checkTicket(ticket, signedBase64);
  const c = await clients();
  let signature: string;
  try {
    signature = await c.rpc
      .sendTransaction(signedBase64 as Base64EncodedWireTransaction, {
        encoding: "base64",
        preflightCommitment: "confirmed",
      })
      .send();
  } catch (e) {
    const ctx = (e as { context?: { logs?: string[] } })?.context;
    throw new DevnetError(
      `The network refused the transaction: ${explain(String((e as Error)?.message ?? e), ctx?.logs ?? [])}`,
      422,
    );
  }
  const until = Date.now() + 45_000;
  while (Date.now() < until) {
    const { value } = await c.rpc.getSignatureStatuses([signature as never]).send();
    const st = value[0];
    if (st?.err)
      throw new DevnetError(
        `The transaction failed: ${JSON.stringify(st.err, (_, x: unknown) => (typeof x === "bigint" ? x.toString() : x))}`,
        422,
      );
    if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized"))
      break;
    await new Promise((res) => setTimeout(res, 1_200));
  }
  invalidate("devnet:markets");
  invalidate("devnet:status");
  return { signature, explorer: explorerTx(signature) };
}

const faucetLog = new Map<string, number>();
const faucetIps = new Map<string, number[]>();
/**
 * Devnet faucet: replica USDC and replica stock shares, minted by the keeper (their mint
 * authority), which also pays the fees. No SOL: the wallet brings its own devnet SOL for its
 * transactions, as on mainnet. Limits: once per wallet per 5 minutes, 5 per IP per hour (per
 * server instance), refused above 200,000 replica USDC.
 */
export const FAUCET = {
  usdc: 25_000,
  shares: { TSLAx: 20, NVDAx: 60, SPYx: 10, QQQx: 10, MSTRx: 100, CRCLx: 150 } as Record<
    string,
    number
  >,
};

export async function faucet(wallet: Address, ip?: string | null) {
  const now = Date.now();
  const last = faucetLog.get(wallet) ?? 0;
  if (now - last < 5 * 60_000)
    throw new DevnetError("This wallet was funded in the last 5 minutes.", 429);
  if (ip) {
    const hits = (faucetIps.get(ip) ?? []).filter((t) => now - t < 3_600_000);
    if (hits.length >= 5)
      throw new DevnetError("Too many faucet requests from here; try in an hour.", 429);
    faucetIps.set(ip, [...hits, now]);
  }
  const server = await import("@unfreeze/replica-client/server");
  let keeper;
  try {
    keeper = await server.keeperFromEnv();
  } catch {
    throw new DevnetError("Test funds are not available on this server right now.", 503);
  }
  const b = await balances(wallet);
  if (b.usdc > 200_000)
    throw new DevnetError(
      `This wallet already holds ${Math.round(b.usdc).toLocaleString("en-US")} test USDC.`,
      409,
    );
  faucetLog.set(wallet, now);
  const c = await clients();
  const sig = await server.fundWallet(c, keeper, wallet, {
    usdc: FAUCET.usdc,
    shares: FAUCET.shares,
  });
  return {
    signature: sig,
    explorer: explorerTx(sig),
    usdc: FAUCET.usdc,
    shares: FAUCET.shares,
    needsSol: b.sol < 0.01,
  };
}
