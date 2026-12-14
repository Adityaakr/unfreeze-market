import "server-only";
import {
  address,
  type Address,
  type Base64EncodedWireTransaction,
} from "@solana/kit";
import {
  DEVNET_DEPLOYMENT,
  GAP_COVER_PROGRAM_ADDRESS,
  SETTLEMENT_TRUST_NOTE,
  buildBuyCoverTransaction,
  capacity,
  fetchPool,
  fetchSeries,
  fetchUsdcBalance,
  listPolicies,
  listSeries,
  maxPayout as maxPayoutBase,
  policyPayout,
  seriesWindow,
  signedQuoteToJson,
  type Pool,
  type Series,
  type SignedQuoteJson,
  type WithAddress,
} from "@unfreeze/cover-client";
import {
  priceCoverConditional,
  priceCoverUnconditional,
  payoutForDrop,
  type CoverPrice,
  type ErrorDistribution,
  type WeekendGap,
} from "@unfreeze/engine";
import gapsFile from "@/data/cover-gaps.json";
import errDist from "@/data/error-distribution.json";
import { cached, invalidate, withTimeout } from "@/lib/desk/cache";
import { demoDesk } from "@/lib/desk/demo";
import { shadowsFor } from "@/lib/desk/position";
import type { DataMode, Grade } from "@/lib/desk/types";
import { fmtNum, fmtPct, fmtUsd } from "@/lib/format";
import type { Provenance } from "@/lib/provenance";
import {
  COVER_STOCKS,
  type CoverPolicyView,
  type CoverPoolView,
  type CoverPricingView,
  type CoverSeriesView,
  type CoverStock,
  type CoverTermsInput,
  type CoverView,
  type GapBin,
} from "./types";

const ATTR = "Data by CoinGecko API";
const BPS = 10_000;
const USDC = 1_000_000;

interface GapsFile {
  meta: { generatedAt: string; source: string };
  stocks: Record<
    string,
    {
      n: number;
      sigma: number;
      firstClose: string;
      lastOpen: string;
      largestDrops: { close: string; open: string; pct: number }[];
      gaps: [string, string, number][];
    }
  >;
}
const GAPS = gapsFile as unknown as GapsFile;

interface DistFile {
  meta: { sigmaByStock: Record<string, number> };
  checkpoints: Record<"T1" | "T2", { buckets: number[][] }>;
}
const DIST = errDist as unknown as DistFile;

export const explorerAddr = (a: string) => `https://explorer.solana.com/address/${a}?cluster=devnet`;
export const explorerTx = (s: string) => `https://explorer.solana.com/tx/${s}?cluster=devnet`;

export function isCoverStock(s: string): s is CoverStock {
  return (COVER_STOCKS as readonly string[]).includes(s);
}

/** Parse and clamp the terms from query or body values. */
export function parseTerms(q: {
  stock?: string | null;
  strike?: string | number | null;
  width?: string | number | null;
  notional?: string | number | null;
}): CoverTermsInput | { error: string } {
  const stock = String(q.stock ?? "NVDA").toUpperCase();
  if (!isCoverStock(stock)) return { error: `Cover is sold on ${COVER_STOCKS.join(", ")}.` };
  const strikeBps = Math.round(Number(q.strike ?? 500));
  const widthBps = Math.round(Number(q.width ?? 1000));
  const notional = Math.round(Number(q.notional ?? 10_000));
  if (!Number.isFinite(strikeBps) || strikeBps < 0 || strikeBps > 5000) return { error: "Strike must be between 0% and 50%." };
  if (!Number.isFinite(widthBps) || widthBps < 50 || widthBps > 5000) return { error: "Width must be between 0.5% and 50%." };
  if (strikeBps + widthBps > BPS) return { error: "Strike plus width must stay under 100%." };
  if (!Number.isFinite(notional) || notional < 10 || notional > 5_000_000) return { error: "Notional must be between 10 and 5,000,000 USDC." };
  return { stock, strikeBps, widthBps, notional };
}

// -- devnet reads --------------------------------------------------------------------------

async function rpc() {
  const { devnetClients } = await import("@unfreeze/cover-client/server");
  return devnetClients().rpc;
}

function deployment() {
  if (!DEVNET_DEPLOYMENT) throw new Error("The gap-cover program is not deployed.");
  return DEVNET_DEPLOYMENT;
}

async function poolAndSeries(fresh = false): Promise<{ pool: WithAddress<Pool>; series: WithAddress<Series>[] }> {
  const key = "cover:pool-series";
  if (fresh) invalidate(key);
  return cached(key, 30_000, async () => {
    const d = deployment();
    const r = await rpc();
    const [pool, series] = await Promise.all([
      withTimeout(fetchPool(r, d.pool), 15_000, "devnet pool read"),
      withTimeout(listSeries(r, d.pool), 20_000, "devnet series read"),
    ]);
    if (!pool) throw new Error("The gap-cover pool account was not found on devnet.");
    return { pool, series };
  });
}

/** The series that sells cover on a stock now: open or frozen, before its settlement, earliest first. */
function pickSeries(series: WithAddress<Series>[], stock: string, nowSec: number) {
  return series
    .filter((s) => s.stock === stock && (s.status === "open" || s.status === "frozen") && nowSec < Number(s.settleTs))
    .sort((a, b) => Number(a.settleTs - b.settleTs))[0];
}

function seriesView(s: WithAddress<Series>): CoverSeriesView {
  return {
    address: s.address,
    stock: s.stock,
    freeze: new Date(Number(s.freezeTs) * 1000).toISOString(),
    settle: new Date(Number(s.settleTs) * 1000).toISOString(),
    status: s.status,
    referenceClose: s.referenceClose > 0n ? Number(s.referenceClose) / 1e6 : null,
    policies: s.policies,
    explorer: explorerAddr(s.address),
  };
}

function poolView(p: WithAddress<Pool>, stock: string): CoverPoolView {
  const cap = p.caps.find((c) => c.stock === stock);
  const room = capacity(p, stock);
  return {
    address: p.address,
    capitalUsd: Number(p.capital) / USDC,
    lockedUsd: Number(p.locked) / USDC,
    stockCapUsd: cap ? Number(cap.cap) / USDC : 0,
    stockExposureUsd: cap ? Number(cap.exposure) / USDC : 0,
    maxNewPayoutUsd: Number(room.maxNewPayout) / USDC,
  };
}

// -- pricing -------------------------------------------------------------------------------

function history(stock: string): WeekendGap[] {
  const g = GAPS.stocks[stock];
  if (!g) return [];
  return g.gaps.map(([close, , r]) => ({ date: close, fridayClose: "1", mondayOpen: Math.exp(r).toString() }));
}

function histogram(stock: string): CoverView["histogram"] {
  const g = GAPS.stocks[stock];
  const step = 0.005;
  const lo = -0.12;
  const hi = 0.12;
  const bins: GapBin[] = [];
  for (let x = lo; x < hi - 1e-9; x += step) bins.push({ from: x, to: x + step, count: 0 });
  for (const [, , r] of g?.gaps ?? []) {
    const m = Math.exp(r) - 1;
    const i = Math.min(bins.length - 1, Math.max(0, Math.floor((m - lo) / step)));
    bins[i]!.count++;
  }
  return { bins, n: g?.n ?? 0, first: g?.firstClose ?? "", last: g?.lastOpen ?? "", sigma: g?.sigma ?? 0 };
}

function curve(t: CoverTermsInput) {
  const K = t.strikeBps / BPS;
  const W = t.widthBps / BPS;
  const maxDrop = Math.min(1, Math.max(0.1, K + W + Math.max(0.03, (K + W) * 0.25)));
  const pts: { drop: number; payout: number }[] = [];
  for (let i = 0; i <= 60; i++) {
    const d = (maxDrop * i) / 60;
    pts.push({ drop: d, payout: payoutForDrop({ notionalUsd: t.notional, strike: K, width: W }, d).toNumber() });
  }
  return pts;
}

interface PriceCtx {
  referenceClose: number | null;
  shadow: { price: number; grade: Grade } | null;
  hoursToSettle: number;
  utilisation: number;
  seriesStatus: string | null;
}

function price(t: CoverTermsInput, ctx: PriceCtx): CoverPrice {
  const terms = { notionalUsd: String(t.notional), strike: t.strikeBps / BPS, width: t.widthBps / BPS };
  const sigma = DIST.meta.sigmaByStock[t.stock] ?? GAPS.stocks[t.stock]?.sigma ?? 0.0271;
  if (
    ctx.seriesStatus === "frozen" &&
    ctx.referenceClose &&
    ctx.shadow &&
    (ctx.shadow.grade === "A" || ctx.shadow.grade === "B")
  ) {
    const dist: ErrorDistribution = { buckets: DIST.checkpoints.T2.buckets };
    return priceCoverConditional(terms, {
      referenceClose: String(ctx.referenceClose),
      shadowPrice: String(ctx.shadow.price),
      sigma,
      hoursToSettlement: Math.max(0, ctx.hoursToSettle),
      dist,
      utilisation: ctx.utilisation,
    });
  }
  return priceCoverUnconditional(terms, history(t.stock), { utilisation: ctx.utilisation });
}

function pricingView(t: CoverTermsInput, p: CoverPrice, ctx: PriceCtx, asOf: string): CoverPricingView {
  const cond = p.mode === "conditional";
  const g = GAPS.stocks[t.stock];
  const methodText = cond
    ? `Conditional on the live shadow price ${fmtUsd(ctx.shadow?.price ?? null)} vs the reference close ${fmtUsd(ctx.referenceClose)}, ${Math.max(0, ctx.hoursToSettle).toFixed(1)} h to settlement`
    : `${g?.n ?? 0} weekend gaps of ${t.stock} since ${g?.firstClose ?? "—"} (Friday close to Monday open)`;
  const sources = cond
    ? [
        "Recorder /api/quotes (CoinGecko perps, RWA tickers, Solana pools) → @unfreeze/engine shadow price",
        `Gap-cover series reference close (devnet, posted from Kamino's mainnet oracle)`,
        "research/out/error-distribution.json (T2 buckets)",
        "@unfreeze/engine priceCoverConditional",
      ]
    : ["research/out/gaps.json (Yahoo Finance daily bars, dividend-adjusted)", "@unfreeze/engine priceCoverUnconditional"];
  const base = [
    { name: "Notional N", value: fmtUsd(t.notional, 0) },
    { name: "Strike K", value: `${(t.strikeBps / 100).toFixed(2)}%` },
    { name: "Width W", value: `${(t.widthBps / 100).toFixed(2)}%` },
  ];
  const premium: Provenance = {
    label: "Premium",
    formula:
      "premium = fair + λ × stress, rounded up to the cent\nfair = max(empirical, Student-t) E[payout]\nstress = max(empirical, Student-t) mean payout over the worst 5%\nλ = 0.25 × (1 + u)², u = pool utilisation after this policy",
    inputs: [
      ...base,
      { name: "Fair value", value: fmtUsd(p.fairUsd.toNumber()) },
      { name: "Stress term", value: fmtUsd(p.stressUsd.toNumber()) },
      { name: "λ", value: p.lambda.toNumber().toFixed(4) },
      { name: "u", value: fmtPct(p.utilisation, 2, false) },
      { name: "Scenarios", value: `${p.empirical.n} empirical + ${p.studentT.n} Student-t (ν ${p.tFit.nu.toFixed(2)})` },
      { name: "Premium", value: fmtUsd(p.premiumUsd.toNumber()) },
    ],
    sources,
    asOf,
    note: cond ? ATTR : methodText,
  };
  const prob: Provenance = {
    label: "Probability of any payout",
    formula: cond ? "P(d > K), d = 1 − R / O, R = S × e^(z σ) over the error distribution" : "P(d > K) over the stock's weekend gaps",
    inputs: [...base, { name: "P", value: fmtPct(p.probabilityOfPayout, 2, false) }, { name: "Scenarios", value: String(p.empirical.n) }],
    sources,
    asOf,
    note: cond ? ATTR : undefined,
  };
  const expected: Provenance = {
    label: "Expected payout",
    formula: "E[N × min(max(d − K, 0), W)], the larger of the empirical and Student-t means",
    inputs: [
      ...base,
      { name: "Empirical", value: fmtUsd(p.empirical.expectedPayout.toNumber()) },
      { name: "Student-t", value: fmtUsd(p.studentT.expectedPayout.toNumber()) },
    ],
    sources,
    asOf,
    note: cond ? ATTR : undefined,
  };
  const max: Provenance = {
    label: "Maximum payout",
    formula: "N × W, reserved in the pool at purchase",
    inputs: [...base, { name: "N × W", value: fmtUsd(p.maxPayoutUsd.toNumber()) }],
    sources: ["programs/gap-cover (fully collateralised)"],
    asOf,
  };
  return {
    method: p.mode,
    methodText,
    premiumUsd: p.premiumUsd.toNumber(),
    fairUsd: p.fairUsd.toNumber(),
    stressUsd: p.stressUsd.toNumber(),
    lambda: p.lambda.toNumber(),
    utilisation: p.utilisation,
    probAnyPayout: p.probabilityOfPayout,
    expectedPayoutUsd: p.fairUsd.toNumber(),
    maxPayoutUsd: p.maxPayoutUsd.toNumber(),
    scenarios: p.empirical.n,
    tDf: p.tFit.nu,
    prov: { premium, prob, expected, max },
  };
}

function baseView(t: CoverTermsInput, mode: DataMode, now: Date): CoverView {
  const g = GAPS.stocks[t.stock];
  const d = DEVNET_DEPLOYMENT;
  return {
    mode,
    now: now.toISOString(),
    terms: t,
    series: null,
    pool: null,
    pricing: null,
    refusal: null,
    shadow: null,
    curve: curve(t),
    histogram: histogram(t.stock),
    largest: (g?.largestDrops ?? []).slice(0, 3),
    trustNote: SETTLEMENT_TRUST_NOTE,
    programId: GAP_COVER_PROGRAM_ADDRESS,
    usdcMint: d?.usdcMint ?? "",
    notice: null,
  };
}

function refusalFor(t: CoverTermsInput, pool: CoverPoolView | null): string | null {
  if (!pool) return null;
  const maxPay = (t.notional * t.widthBps) / BPS;
  if (maxPay > pool.maxNewPayoutUsd + 1e-9)
    return `The pool can back at most ${fmtUsd(pool.maxNewPayoutUsd, 0)} more maximum payout on ${t.stock}; this cover needs ${fmtUsd(maxPay, 0)}. Lower the notional or the width.`;
  return null;
}

/** Demo: the recorded snapshot's clock and prices, the pool as deployed (1M capital, 250k cap per stock). */
function demoView(t: CoverTermsInput): CoverView {
  const desk = demoDesk();
  const now = new Date(desk.clock.now);
  const v = baseView(t, "demo", now);
  const row = desk.rows.find((r) => r.asset === t.stock);
  const kamino = row?.markets.find((m) => m.protocol === "kamino");
  const w = seriesWindow(Math.floor(now.getTime() / 1000));
  const dep = DEVNET_DEPLOYMENT?.series.find((s) => s.stock === t.stock && s.freezeTs === w.freezeTs);
  const frozen = now.getTime() / 1000 >= w.freezeTs;
  v.series = {
    address: dep?.address ?? "",
    stock: t.stock,
    freeze: new Date(w.freezeTs * 1000).toISOString(),
    settle: new Date(w.settleTs * 1000).toISOString(),
    status: frozen ? "frozen" : "open",
    referenceClose: frozen ? (kamino?.oracle ?? null) : null,
    policies: 0,
    explorer: dep ? explorerAddr(dep.address) : "",
  };
  v.pool = {
    address: DEVNET_DEPLOYMENT?.pool ?? "",
    capitalUsd: 1_000_000,
    lockedUsd: 0,
    stockCapUsd: 250_000,
    stockExposureUsd: 0,
    maxNewPayoutUsd: 250_000,
  };
  v.shadow =
    row?.shadow && row.band && row.grade
      ? { price: row.shadow, bandLow: row.band[0], bandHigh: row.band[1], grade: row.grade, asOf: row.asOf, reference: v.series.referenceClose }
      : null;
  const ctx: PriceCtx = {
    referenceClose: v.series.referenceClose,
    shadow: v.shadow,
    hoursToSettle: (w.settleTs * 1000 - now.getTime()) / 3.6e6,
    utilisation: (t.notional * t.widthBps) / BPS / 1_000_000,
    seriesStatus: v.series.status,
  };
  v.pricing = pricingView(t, price(t, ctx), ctx, now.toISOString());
  v.refusal = refusalFor(t, v.pool);
  return v;
}

async function liveView(t: CoverTermsInput, fresh = false): Promise<CoverView> {
  const now = new Date();
  const nowSec = Math.floor(now.getTime() / 1000);
  const v = baseView(t, "live", now);
  const { pool, series } = await poolAndSeries(fresh);
  v.pool = poolView(pool, t.stock);
  const s = pickSeries(series, t.stock, nowSec);
  if (!s) {
    v.refusal = `No ${t.stock} series is on sale right now. Series open for each weekend; the next one is opened by the admin script.`;
  } else {
    v.series = seriesView(s);
  }
  if (s?.status === "frozen") {
    const sh = (await shadowsFor([t.stock], now)).get(t.stock) ?? null;
    if (sh) v.shadow = { price: sh.price, bandLow: sh.bandLow, bandHigh: sh.bandHigh, grade: sh.grade, asOf: sh.asOf, reference: v.series?.referenceClose ?? null };
  }
  const ctx: PriceCtx = {
    referenceClose: v.series?.referenceClose ?? null,
    shadow: v.shadow,
    hoursToSettle: s ? (Number(s.settleTs) - nowSec) / 3600 : 0,
    utilisation:
      pool.capital > 0n
        ? Number(pool.locked + maxPayoutBase(BigInt(t.notional) * BigInt(USDC), t.widthBps)) / Number(pool.capital)
        : 1,
    seriesStatus: s?.status ?? null,
  };
  v.pricing = pricingView(t, price(t, ctx), ctx, now.toISOString());
  v.refusal ??= refusalFor(t, v.pool);
  if (s?.status === "frozen" && !v.shadow)
    v.notice = "No live shadow price for this stock right now: the premium is priced from the stock's weekend history.";
  return v;
}

export async function loadCover(t: CoverTermsInput, mode: DataMode): Promise<CoverView> {
  if (mode === "demo") return demoView(t);
  try {
    return await liveView(t);
  } catch (e) {
    const d = demoView(t);
    return { ...d, notice: `Cover pool read failed (${e instanceof Error ? e.message : String(e)}). Showing the recorded snapshot.` };
  }
}

// -- buying ----------------------------------------------------------------------------------

export class CoverError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export function parseAddress(s: unknown): Address {
  const v = String(s ?? "").trim();
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(v)) throw new CoverError("Not a Solana address.");
  try {
    return address(v);
  } catch {
    throw new CoverError("Not a Solana address.");
  }
}

/**
 * Price with the same engine pricer, sign the quote with the pool's quote signer, and build the
 * unsigned devnet buy_cover transaction for the buyer's wallet.
 */
export async function quoteAndBuild(t: CoverTermsInput, buyer: Address) {
  const server = await import("@unfreeze/cover-client/server");
  const d = deployment();
  const r = await rpc();
  const { pool, series } = await poolAndSeries(true);
  const nowSec = Math.floor(Date.now() / 1000);
  const s = pickSeries(series, t.stock, nowSec);
  if (!s) throw new CoverError(`No ${t.stock} series is on sale right now.`, 409);
  let pricer = server.historyPricer(GAPS.stocks[t.stock]?.gaps.map((g) => g[2]) ?? []);
  let method = "history";
  if (s.status === "frozen" && s.referenceClose > 0n) {
    const sh = (await shadowsFor([t.stock], new Date())).get(t.stock) ?? null;
    if (sh && (sh.grade === "A" || sh.grade === "B")) {
      pricer = server.conditionalPricer({
        referenceClose: (Number(s.referenceClose) / 1e6).toString(),
        shadowPrice: String(sh.price),
        sigma: DIST.meta.sigmaByStock[t.stock] ?? GAPS.stocks[t.stock]?.sigma ?? 0.0271,
        dist: { buckets: DIST.checkpoints.T2.buckets },
      });
      method = "conditional";
    }
  }
  let signer;
  try {
    signer = await server.quoteSignerFromEnv();
  } catch {
    throw new CoverError("The quote signer is not configured on this server.", 503);
  }
  let issued;
  try {
    issued = await server.issueQuote({
      signer,
      pricer,
      pool,
      series: s,
      buyer,
      notional: BigInt(t.notional) * BigInt(USDC),
      strikeBps: t.strikeBps,
      widthBps: t.widthBps,
      ttlSecs: 90,
    });
  } catch (e) {
    if (e instanceof server.QuoteRefused) throw new CoverError(`Quote refused: ${e.message}.`, 422);
    throw e;
  }
  const [txBase64, bal, sol] = await Promise.all([
    buildBuyCoverTransaction(r, issued.quote, d.usdcMint),
    fetchUsdcBalance(r, d.usdcMint, buyer),
    r.getBalance(buyer, { commitment: "confirmed" }).send(),
  ]);
  const premium = Number(issued.quote.terms.premium) / USDC;
  return {
    quote: signedQuoteToJson(issued.quote) as SignedQuoteJson,
    txBase64,
    method,
    premiumUsd: premium,
    probAnyPayout: issued.pricing.probAnyPayout ?? null,
    expectedPayoutUsd: issued.pricing.expectedPayout !== undefined ? Number(issued.pricing.expectedPayout) / USDC : null,
    expiresAt: new Date(Number(issued.quote.terms.expiry) * 1000).toISOString(),
    series: seriesView(s),
    balances: { usdc: Number(bal.amount) / USDC, sol: Number(sol.value) / 1e9 },
    needsFunds: Number(bal.amount) < Number(issued.quote.terms.premium) || Number(sol.value) < 5_000_000,
  };
}

/** Relays a wallet-signed buy_cover transaction to devnet and waits for confirmation. */
export async function submitCoverTx(signedBase64: string): Promise<{ signature: string; explorer: string }> {
  const { VersionedTransaction } = await import("@solana/web3.js");
  let tx;
  try {
    tx = VersionedTransaction.deserialize(Buffer.from(signedBase64, "base64"));
  } catch {
    throw new CoverError("That is not a Solana transaction.");
  }
  const keys = tx.message.staticAccountKeys.map((k) => k.toBase58());
  const programs = tx.message.compiledInstructions.map((i) => keys[i.programIdIndex]);
  if (!programs.includes(GAP_COVER_PROGRAM_ADDRESS)) throw new CoverError("Only gap-cover transactions are relayed.");
  if (tx.signatures.every((s) => s.every((b) => b === 0))) throw new CoverError("The transaction is not signed.");
  const r = await rpc();
  let signature: string;
  try {
    signature = await r
      .sendTransaction(signedBase64 as Base64EncodedWireTransaction, { encoding: "base64", preflightCommitment: "confirmed" })
      .send();
  } catch (e) {
    throw new CoverError(`Devnet refused the transaction: ${explainCoverFailure(e)}`, 422);
  }
  const until = Date.now() + 45_000;
  while (Date.now() < until) {
    const { value } = await r.getSignatureStatuses([signature as never]).send();
    const st = value[0];
    if (st?.err) throw new CoverError(`The purchase failed on devnet: ${JSON.stringify(st.err, (_, x: unknown) => (typeof x === "bigint" ? x.toString() : x))}`, 422);
    if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) {
      invalidate("cover:pool-series");
      return { signature, explorer: explorerTx(signature) };
    }
    await new Promise((res) => setTimeout(res, 1_500));
  }
  return { signature, explorer: explorerTx(signature) };
}

function explainCoverFailure(e: unknown): string {
  const s = String((e as { message?: string })?.message ?? e);
  const logs = JSON.stringify((e as { context?: unknown })?.context ?? "");
  const all = `${s} ${logs}`;
  if (/insufficient funds|0x1\b/i.test(all)) return "the wallet does not hold enough demo USDC for the premium. Use the faucet first.";
  if (/AccountNotFound|no record of a prior credit|debit an account/i.test(all)) return "the wallet has no devnet SOL for the fee. Use the faucet first.";
  if (/QuoteExpired|expired/i.test(all)) return "the quote expired. Ask for a new one.";
  if (/Blockhash not found/i.test(all)) return "the transaction is too old. Ask for a new quote.";
  return s.slice(0, 240);
}

const faucetLog = new Map<string, number>();

/** Mints 1,000 demo USDC (and a little devnet SOL when it is low) to a wallet. Devnet only. */
export async function faucet(wallet: Address) {
  const last = faucetLog.get(wallet) ?? 0;
  if (Date.now() - last < 10 * 60_000) throw new CoverError("This wallet was funded in the last 10 minutes.", 429);
  const server = await import("@unfreeze/cover-client/server");
  const d = deployment();
  const c = server.devnetClients();
  const [bal, sol] = await Promise.all([
    fetchUsdcBalance(c.rpc, d.usdcMint, wallet),
    c.rpc.getBalance(wallet, { commitment: "confirmed" }).send(),
  ]);
  if (bal.amount >= 5_000n * BigInt(USDC) && sol.value >= 10_000_000n)
    throw new CoverError(`This wallet already holds ${fmtNum(Number(bal.amount) / USDC, 2)} demo USDC.`, 409);
  let f;
  try {
    f = await server.faucetSignerFromEnv();
  } catch {
    throw new CoverError("The demo faucet is not configured on this server.", 503);
  }
  faucetLog.set(wallet, Date.now());
  const r = await server.fundDemoWallet(c, {
    faucet: f,
    usdcMint: d.usdcMint,
    wallet,
    usdc: bal.amount < 5_000n * BigInt(USDC) ? 1_000n * BigInt(USDC) : 0n,
    solLamports: sol.value < 10_000_000n ? 20_000_000n : 0n,
  });
  return { signature: r.signature, explorer: explorerTx(r.signature), usdc: 1000, sol: sol.value < 10_000_000n ? 0.02 : 0 };
}

export async function policiesOf(buyer: Address): Promise<{ policies: CoverPolicyView[]; usdc: number; sol: number }> {
  const d = deployment();
  const r = await rpc();
  const [list, { series }, bal, sol] = await Promise.all([
    withTimeout(listPolicies(r, d.pool, { buyer }), 20_000, "devnet policy read"),
    poolAndSeries(),
    fetchUsdcBalance(r, d.usdcMint, buyer),
    r.getBalance(buyer, { commitment: "confirmed" }).send(),
  ]);
  const policies = await Promise.all(
    list.map(async (p): Promise<CoverPolicyView> => {
      const s = series.find((x) => x.address === p.series) ?? (await fetchSeries(r, p.series).catch(() => null));
      return {
        address: p.address,
        series: p.series,
        stock: s?.stock ?? "",
        notionalUsd: Number(p.notional) / USDC,
        strikeBps: p.strikeBps,
        widthBps: p.widthBps,
        premiumUsd: Number(p.premium) / USDC,
        maxPayoutUsd: Number(p.maxPayout) / USDC,
        claimed: p.claimed,
        // Paid once claimed; before that, what the settled series owes (the program's own formula).
        payoutUsd: Number(p.claimed ? p.payout : s ? policyPayout(p, s) : 0n) / USDC,
        boughtAt: new Date(Number(p.boughtAt) * 1000).toISOString(),
        seriesStatus: s?.status ?? null,
        settle: s ? new Date(Number(s.settleTs) * 1000).toISOString() : null,
        explorer: explorerAddr(p.address),
      };
    }),
  );
  return { policies, usdc: Number(bal.amount) / USDC, sol: Number(sol.value) / 1e9 };
}
