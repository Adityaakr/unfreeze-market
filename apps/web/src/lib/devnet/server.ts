import "server-only";
import { address, type Address, type Base64EncodedWireTransaction } from "@solana/kit";
import {
  REPLICA_DEPLOYMENT,
  REPLICA_LENDING_PROGRAM_ADDRESS,
  REPLICA_NOTE,
  buildUnsignedTransaction,
  debtNow,
  fetchObligation,
  findObligationPda,
  fixInstructions,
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
        marketName: s.deployment.name,
        reserve: r.feed,
        symbol: r.symbol,
        asset: rr.asset,
        pricePerShare: Number(f.price) / 1e8 / mult,
        multiplier: mult,
        lastChange: new Date(Number(f.lastChangeTs) * 1000).toISOString(),
        lastRefresh: new Date(Number(f.publishTs) * 1000).toISOString(),
        mode: f.marketOpen ? "live" : "frozen",
        source: `replica feed ${r.feed} (mirrors mainnet ${rr.mainnetReserve})`,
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
        (_m, a: string, b: string) => `Devnet replica feed ${a ?? b} (replica_lending)`,
      )
      .replace(
        /Kamino obligation (\w+)|Jupiter Lend position (\w+)/g,
        (_m, a: string, b: string) => `Devnet replica obligation ${a ?? b} (replica_lending)`,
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
  const withDebt = loans.filter((l) => l.hasStockCollateral && Number(l.debtValueUsd) > 0);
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
    notice: REPLICA_NOTE,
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
          name: s.deployment.name,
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
          marketName: s.deployment.name,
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
        : "Simulation passed on devnet.",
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
    return "The wallet has no devnet SOL for fees. Get demo funds first.";
  if (/insufficient funds/i.test(all))
    return "The wallet does not hold enough of that token. Get demo funds first.";
  if (msg) return msg;
  return err.slice(0, 200);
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
  if (!s) throw new DevnetError("Unknown replica market.");
  const r = s.market.reserves.find((x) => x.symbol === i.symbol);
  const rr = reserveOf(s.deployment.key, i.symbol);
  if (!r || !rr) throw new DevnetError(`${i.symbol} is not listed in ${s.deployment.name}.`);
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
  return {
    ok: true,
    txBase64,
    summary: `${existing ? "" : "Create the loan, "}deposit ${i.shares} ${i.symbol}${borrow > 0n ? ` and borrow ${i.borrowUsd.toLocaleString("en-US")} USDC` : ""} on ${s.deployment.name}`,
    simulation: await simulate(txBase64),
    after: {
      health: health(l),
      debtUsd: Number(debt) / USDC,
      collateralShares: (Number(deposits[r.slot]) / 10 ** r.decimals) * Number(rr.multiplier),
    },
  };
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
  const o = await fetchObligation(c.rpc, obligationAddr);
  if (!o) throw new DevnetError("No replica loan at that address.", 404);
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
  return {
    ok: true,
    txBase64,
    summary: what,
    simulation: await simulate(txBase64),
    after: { health: health(l), debtUsd: Number(debt) / USDC, collateralShares: shares },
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

/** Relay a wallet-signed replica transaction to devnet and wait for confirmation. */
export async function submit(
  signedBase64: string,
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
      `Devnet refused the transaction: ${explain(String((e as Error)?.message ?? e), ctx?.logs ?? [])}`,
      422,
    );
  }
  const until = Date.now() + 45_000;
  while (Date.now() < until) {
    const { value } = await c.rpc.getSignatureStatuses([signature as never]).send();
    const st = value[0];
    if (st?.err)
      throw new DevnetError(
        `The transaction failed on devnet: ${JSON.stringify(st.err, (_, x: unknown) => (typeof x === "bigint" ? x.toString() : x))}`,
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
/** Demo funds: replica USDC, replica stock shares and a little devnet SOL. No value. */
export const FAUCET = {
  usdc: 25_000,
  sol: 0.05,
  shares: { TSLAx: 20, NVDAx: 60, SPYx: 10, QQQx: 10, MSTRx: 100, CRCLx: 150 } as Record<
    string,
    number
  >,
};

export async function faucet(wallet: Address) {
  const last = faucetLog.get(wallet) ?? 0;
  if (Date.now() - last < 5 * 60_000)
    throw new DevnetError("This wallet was funded in the last 5 minutes.", 429);
  const server = await import("@unfreeze/replica-client/server");
  let keeper;
  try {
    keeper = await server.keeperFromEnv();
  } catch {
    throw new DevnetError("The devnet faucet is not configured on this server.", 503);
  }
  const b = await balances(wallet);
  if (b.usdc > 200_000)
    throw new DevnetError(
      `This wallet already holds ${Math.round(b.usdc).toLocaleString("en-US")} replica USDC.`,
      409,
    );
  faucetLog.set(wallet, Date.now());
  const c = await clients();
  const sig = await server.fundWallet(c, keeper, wallet, {
    usdc: FAUCET.usdc,
    shares: FAUCET.shares,
    sol: b.sol < 0.02 ? FAUCET.sol : 0,
  });
  return {
    signature: sig,
    explorer: explorerTx(sig),
    usdc: FAUCET.usdc,
    shares: FAUCET.shares,
    sol: b.sol < 0.02 ? FAUCET.sol : 0,
  };
}
