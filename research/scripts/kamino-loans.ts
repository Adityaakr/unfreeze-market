// Real stock-backed loans with NVDAx collateral on Kamino (xStocks + Sentora xStocks markets) in
// November 2026: discovery, health history, freeze-window actions and liquidations.
//
// Run from the repo root: `node research/scripts/kamino-loans.ts`
// Optional: SOLANA_RPC_URL=<rpc> (defaults to the public mainnet-beta RPC). Mainnet reads only.
// Writes research/out/kamino-nvdax-loans.json. Raw API/RPC responses stay in research/.cache.
//
// Method
// 1. Markets: every Kamino market (GET /v2/kamino-market) whose reserves (GET
//    /kamino-market/{m}/reserves/metrics) include the NVDAx mint. Reserve accounts are read over RPC
//    to get the NVDAx liquidity supply vault (offset 160) and fee vault (offset 192).
// 2. Current obligations: getProgramAccounts on the klend program, dataSize 3344, memcmp lendingMarket
//    (offset 32) and memcmp NVDAx reserve in each of the 8 deposit slots (offset 96 + 136*i).
//    klend clears a deposit slot when it is fully withdrawn, so this only finds current holders.
// 3. Past obligations: getProgramAccounts for every obligation in the market (owner slice); those not
//    holding NVDAx now are checked through Kamino's per-obligation transaction list back to Nov 1 for
//    any NVDAx transaction (klend has no close-obligation instruction, so they all still exist).
//    getSignaturesForAddress on the NVDAx fee vault (liquidation protocol fee receiver) gives per-window
//    tx counts; ONCHAIN_TX_SCAN=1 also decodes every November fee-vault tx (slow on the public RPC).
// 4. History: GET /v2/kamino-market/{m}/obligations/{o}/metrics/history. Kamino keeps hourly points
//    for 34 days, older ranges come back daily, so Nov 1 - Dec 1 is daily and the E2/E3 windows are
//    hourly (fetched before they expire on ~Dec 17 / ~Dec 24 2026; the on-disk cache keeps them).
//    E1 hourly is reconstructed from the last daily snapshot, the obligation's transactions and every
//    reserve's hourly oracle price / LTV / liquidation threshold
//    (GET /kamino-market/{m}/reserves/{r}/metrics/history?frequency=hour); validated on E2.
// 5. Transactions per loan: GET /v2/kamino-market/{m}/obligations/{o}/transactions (deposits, withdrawals,
//    borrows, repays, liquidations with USD values) -> freeze-window actions and liquidations; each
//    liquidation is verified on-chain (getTransaction, klend liquidate instruction decoded by Anchor
//    discriminator: account 1 = obligation, 7 = withdraw reserve).
// 6. Jupiter Lend NVDAx vaults (80, 84): current vault-level snapshot only (no public position list or
//    history API without a wallet).
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { CACHE_DIR, fetchJsonCached, scriptPath, writeOut } from "../lib/common.ts";
import { HOUR, isoUtc, nyToUtc } from "../lib/time.ts";

const KAMINO = "https://api.kamino.finance";
const RPC_URL = process.env.SOLANA_RPC_URL ?? "https://api.mainnet-beta.solana.com";
const KLEND = "KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD";
const NVDAX_MINT = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const NVDAX_DECIMALS = 8;
const OBLIGATION_SIZE = 3344;
const NOV1 = Date.parse("2026-11-01T00:00:00Z");
const DEC1 = Date.parse("2026-12-01T00:00:00Z");
// Start of the past-obligation / signature scan.
const SCAN_FROM = NOV1;
const HOURLY_SERIES_MIN_BORROW_USD = 10000; // hourly series are written for loans at least this big (plus notable ones)
// compact series rows: one array per point, columns below
const SERIES_COLS = ["t", "ltv", "liqLtv", "depositsUsd", "borrowsUsd", "bfBorrowsUsd", "borrowLimitUsd", "nvdaxAmount", "nvdaxPriceUsed"] as const;
const SMALL_LOAN_USD = 100; // loans whose peak debt stays below this keep summary + window stats only
const JUP_VAULT_IDS = [80, 84];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------- base58 ----------
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function b58encode(buf: Uint8Array): string {
  let x = 0n;
  for (const b of buf) x = x * 256n + BigInt(b);
  let s = "";
  while (x > 0n) {
    s = B58[Number(x % 58n)] + s;
    x /= 58n;
  }
  for (const b of buf) {
    if (b !== 0) break;
    s = `1${s}`;
  }
  return s;
}
function b58decode(s: string): Buffer {
  let x = 0n;
  for (const c of s) {
    const v = B58.indexOf(c);
    if (v < 0) throw new Error(`bad base58 char ${c}`);
    x = x * 58n + BigInt(v);
  }
  const bytes: number[] = [];
  while (x > 0n) {
    bytes.unshift(Number(x & 0xffn));
    x >>= 8n;
  }
  for (const c of s) {
    if (c !== "1") break;
    bytes.unshift(0);
  }
  return Buffer.from(bytes);
}
const ZERO_KEY = "11111111111111111111111111111111";

// ---------- request gates (polite spacing even with a few requests in flight) ----------
function makeGate(intervalMs: number): () => Promise<void> {
  let next = 0;
  return async () => {
    const now = Date.now();
    const at = Math.max(now, next);
    next = at + intervalMs;
    if (at > now) await sleep(at - now);
  };
}
const rpcGate = makeGate(450);
const kaminoGate = makeGate(150);

const cached = (key: string) => existsSync(join(CACHE_DIR, `${key}.json`));
const sha1 = (s: string) => createHash("sha1").update(s).digest("hex");

interface RpcResponse<T> {
  result?: T;
  error?: { code: number; message: string };
}
async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
  const key = `rpc/${sha1(body)}`;
  for (let attempt = 0; attempt < 8; attempt++) {
    const refresh = attempt > 0;
    if (refresh || !cached(key)) await rpcGate();
    let res: RpcResponse<T>;
    try {
      res = await fetchJsonCached<RpcResponse<T>>(RPC_URL, {
        method: "POST",
        body,
        cacheKey: key,
        minIntervalMs: 0,
        refresh,
        headers: { "content-type": "application/json" },
      });
    } catch (err) {
      // public RPC rate limits (429) outlast the helper's backoff; wait longer and retry
      if (attempt === 7) throw err;
      await sleep(15_000 * (attempt + 1));
      continue;
    }
    if (!res.error && res.result !== undefined) return res.result;
    if (attempt === 7) throw new Error(`RPC ${method} failed: ${res.error?.message ?? "no result"}`);
    await sleep(3000 * (attempt + 1));
  }
  throw new Error("unreachable");
}

async function kamino<T>(path: string): Promise<T> {
  const url = `${KAMINO}${path}`;
  const key = `kamino/${sha1(url)}`;
  if (!cached(key)) await kaminoGate();
  return fetchJsonCached<T>(url, { cacheKey: key, minIntervalMs: 0 });
}

async function pool<T, R>(items: T[], n: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  let done = 0;
  const workers = Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) {
      const k = i++;
      out[k] = await fn(items[k] as T, k);
      done++;
      if (items.length > 200 && done % 200 === 0) console.log(`  ${done}/${items.length}`);
    }
  });
  await Promise.all(workers);
  return out;
}

// ---------- events ----------
interface EventDef {
  id: string;
  label: string;
  freezeStart: number; // Fri 20:00 ET
  freezeEnd: number; // Mon 09:30 ET
  searchFrom: number; // liquidation search window (ET calendar days)
  searchTo: number;
  hourlyFrom: number; // hourly health window
  hourlyTo: number;
}
function ev(id: string, label: string, fri: string, mon: string, searchFromDay: string, searchToDay: string, tue: string): EventDef {
  return {
    id,
    label,
    freezeStart: nyToUtc(fri, 20, 0),
    freezeEnd: nyToUtc(mon, 9, 30),
    searchFrom: nyToUtc(searchFromDay, 0, 0),
    searchTo: nyToUtc(searchToDay, 0, 0),
    hourlyFrom: nyToUtc(fri, 12, 0),
    hourlyTo: nyToUtc(tue, 0, 0),
  };
}
const EVENTS: EventDef[] = [
  ev("E1", "NVDA -7.27% weekend gap (Fri close 186.64 -> Mon open 173.07)", "2026-11-06", "2026-11-09", "2026-11-06", "2026-11-11", "2026-11-10"),
  ev("E2", "Rally then reversal weekend; was frozen-price borrowing room drawn?", "2026-11-13", "2026-11-16", "2026-11-13", "2026-11-18", "2026-11-17"),
  ev("E3", "Pre-open jump ~136 -> ~158 (Fri close 125.53, Mon open 167.04)", "2026-11-20", "2026-11-23", "2026-11-20", "2026-11-25", "2026-11-24"),
];

// ---------- klend instruction decoding ----------
const OBLIGATION_IX = [
  "deposit_reserve_liquidity_and_obligation_collateral",
  "deposit_reserve_liquidity_and_obligation_collateral_v2",
  "withdraw_obligation_collateral_and_redeem_reserve_collateral",
  "withdraw_obligation_collateral_and_redeem_reserve_collateral_v2",
  "deposit_obligation_collateral",
  "deposit_obligation_collateral_v2",
  "withdraw_obligation_collateral",
  "withdraw_obligation_collateral_v2",
  "borrow_obligation_liquidity",
  "borrow_obligation_liquidity_v2",
  "repay_obligation_liquidity",
  "repay_obligation_liquidity_v2",
  "repay_and_withdraw_and_redeem",
  "deposit_and_withdraw",
  "liquidate_obligation_and_redeem_reserve_collateral",
  "liquidate_obligation_and_redeem_reserve_collateral_v2",
];
const DISC = new Map<string, string>();
for (const name of OBLIGATION_IX) DISC.set(createHash("sha256").update(`global:${name}`).digest().subarray(0, 8).toString("hex"), name);

interface RawIx {
  programIdIndex: number;
  accounts: number[];
  data: string;
}
interface TokenBal {
  accountIndex: number;
  mint: string;
  uiTokenAmount: { amount: string; decimals: number };
}
interface RawTx {
  slot: number;
  blockTime: number;
  transaction: { message: { accountKeys: string[]; instructions: RawIx[] } };
  meta: {
    err: unknown;
    loadedAddresses?: { writable: string[]; readonly: string[] };
    innerInstructions?: { index: number; instructions: RawIx[] }[];
    preTokenBalances?: TokenBal[];
    postTokenBalances?: TokenBal[];
  } | null;
}
interface KIx {
  name: string;
  accounts: string[];
  data: Buffer;
}
function klendIxs(tx: RawTx): KIx[] {
  const keys = [
    ...tx.transaction.message.accountKeys,
    ...(tx.meta?.loadedAddresses?.writable ?? []),
    ...(tx.meta?.loadedAddresses?.readonly ?? []),
  ];
  const raw: RawIx[] = [...tx.transaction.message.instructions];
  for (const inner of tx.meta?.innerInstructions ?? []) raw.push(...inner.instructions);
  const out: KIx[] = [];
  for (const ix of raw) {
    if (keys[ix.programIdIndex] !== KLEND) continue;
    const data = b58decode(ix.data);
    const name = DISC.get(data.subarray(0, 8).toString("hex"));
    if (!name) continue;
    out.push({ name, accounts: ix.accounts.map((a) => keys[a] ?? ""), data });
  }
  return out;
}
function tokenDelta(tx: RawTx, account: string): number | null {
  const keys = [
    ...tx.transaction.message.accountKeys,
    ...(tx.meta?.loadedAddresses?.writable ?? []),
    ...(tx.meta?.loadedAddresses?.readonly ?? []),
  ];
  const idx = keys.indexOf(account);
  if (idx < 0) return null;
  const pre = tx.meta?.preTokenBalances?.find((b) => b.accountIndex === idx);
  const post = tx.meta?.postTokenBalances?.find((b) => b.accountIndex === idx);
  if (!pre && !post) return null;
  const dec = (pre ?? post)!.uiTokenAmount.decimals;
  const a = BigInt(pre?.uiTokenAmount.amount ?? "0");
  const b = BigInt(post?.uiTokenAmount.amount ?? "0");
  return Number(b - a) / 10 ** dec;
}

// ---------- Kamino API shapes ----------
interface MarketInfo {
  name: string;
  lendingMarket: string;
}
interface ReserveMetricsRow {
  reserve: string;
  liquidityToken: string;
  liquidityTokenMint: string;
  maxLtv: string;
  totalSupply: string;
  totalSupplyUsd: string;
}
interface ReserveHistory {
  history: { timestamp: string; metrics: Record<string, unknown> }[];
}
interface ObligationPoint {
  timestamp: string;
  refreshedStats: Record<string, string | number>;
  deposits: { amount: string; reserve: string; mintAddress: string; marketValueRefreshed: string }[];
  borrows: { amount: string; reserve: string; mintAddress: string; marketValueRefreshed: string }[];
}
interface ObligationHistory {
  obligation: string;
  history: ObligationPoint[];
}
interface KTx {
  reserve: string;
  liquidityToken: string;
  liquidityTokenMint: string;
  liquidityUsdValue: string;
  liquidityTokenPrice: string;
  liquidityTokenAmount: string;
  isLiquidationWithdrawal: boolean;
  timestamp: number;
  transactionSignature: string;
  transactionName: string;
  transactionDisplayName: string;
}

// ---------- derived point ----------
interface Pt {
  t: string;
  ltv: number;
  liqLtv: number;
  ltvOverLiq: number | null; // ltv / liqLtv; >= 1 means liquidatable
  depositsUsd: number;
  borrowsUsd: number;
  bfBorrowsUsd: number; // borrow-factor-adjusted debt (what LTV uses)
  borrowLimitUsd: number;
  liqLimitUsd: number;
  nvdaxAmount: number;
  nvdaxUsd: number;
  nvdaxPriceUsed: number | null;
  src?: string;
  deps?: { reserve: string; usd: number }[]; // per-reserve values (internal, used by the E1 reconstruction)
  bors?: { reserve: string; usd: number }[];
}
const num = (v: unknown) => (v === undefined || v === null || v === "" ? 0 : Number(v));
function row(p: Pt): (string | number | null)[] {
  return SERIES_COLS.map((c) => p[c]);
}
function toPt(p: ObligationPoint): Pt {
  const s = p.refreshedStats;
  const nv = p.deposits.filter((d) => d.mintAddress === NVDAX_MINT);
  const nvdaxAmount = nv.reduce((a, d) => a + num(d.amount), 0) / 10 ** NVDAX_DECIMALS;
  const nvdaxUsd = nv.reduce((a, d) => a + num(d.marketValueRefreshed), 0);
  const ltv = num(s.loanToValue);
  const liqLtv = num(s.liquidationLtv);
  return {
    t: isoUtc(Date.parse(p.timestamp)),
    ltv,
    liqLtv,
    ltvOverLiq: liqLtv > 0 ? ltv / liqLtv : null,
    depositsUsd: num(s.userTotalDeposit),
    borrowsUsd: num(s.userTotalBorrow),
    bfBorrowsUsd: num(s.userTotalBorrowBorrowFactorAdjusted),
    borrowLimitUsd: num(s.borrowLimit),
    liqLimitUsd: num(s.borrowLiquidationLimit),
    nvdaxAmount,
    nvdaxUsd,
    nvdaxPriceUsed: nvdaxAmount > 0 ? nvdaxUsd / nvdaxAmount : null,
    deps: p.deposits.map((d) => ({ reserve: d.reserve, usd: num(d.marketValueRefreshed) })),
    bors: p.borrows.map((d) => ({ reserve: d.reserve, usd: num(d.marketValueRefreshed) })),
  };
}

// ---------- obligation account decoding (klend Obligation, zero-copy layout) ----------
interface ObligationState {
  obligation: string;
  market: string;
  owner: string;
  nvdaxCollateral: number; // cToken amount, UI units
  depositedValueUsd: number;
  borrowedValueUsd: number;
  unhealthyBorrowValueUsd: number;
}
const SF = 2 ** 60;
function u128(b: Buffer, o: number): bigint {
  return b.readBigUInt64LE(o) + (b.readBigUInt64LE(o + 8) << 64n);
}
function decodeObligation(pubkey: string, b: Buffer, nvdaxReserve: string): ObligationState {
  let nv = 0;
  for (let i = 0; i < 8; i++) {
    const o = 96 + 136 * i;
    if (b58encode(b.subarray(o, o + 32)) === nvdaxReserve) nv += Number(b.readBigUInt64LE(o + 32)) / 10 ** NVDAX_DECIMALS;
  }
  return {
    obligation: pubkey,
    market: b58encode(b.subarray(32, 64)),
    owner: b58encode(b.subarray(64, 96)),
    nvdaxCollateral: nv,
    depositedValueUsd: Number(u128(b, 1192)) / SF,
    borrowedValueUsd: Number(u128(b, 2224)) / SF,
    unhealthyBorrowValueUsd: Number(u128(b, 2256)) / SF,
  };
}

// ======================================================================================
async function main() {
  const sources = new Set<string>();
  const notes: string[] = [];

  // ---- 1. markets with an NVDAx reserve ----
  console.log("markets...");
  const allMarkets = await kamino<MarketInfo[]>("/v2/kamino-market");
  sources.add(`${KAMINO}/v2/kamino-market`);
  const markets: {
    market: string;
    name: string;
    nvdaxReserve: string;
    supplyVault: string;
    feeVault: string;
    maxLtv: number;
    liquidationLtv: number;
    nvdaxSupplyNow: number;
    oracle: Map<number, number>; // hour bucket ms -> assetOraclePriceUSD
  }[] = [];
  for (const m of allMarkets) {
    const rows = await kamino<ReserveMetricsRow[]>(`/kamino-market/${m.lendingMarket}/reserves/metrics?env=mainnet-beta`);
    const r = rows.find((x) => x.liquidityTokenMint === NVDAX_MINT);
    if (!r) continue;
    const acc = await rpc<{ value: { data: [string, string] } }>("getAccountInfo", [r.reserve, { encoding: "base64" }]);
    const b = Buffer.from(acc.value.data[0], "base64");
    markets.push({
      market: m.lendingMarket,
      name: m.name,
      nvdaxReserve: r.reserve,
      supplyVault: b58encode(b.subarray(160, 192)),
      feeVault: b58encode(b.subarray(192, 224)),
      maxLtv: Number(r.maxLtv),
      liquidationLtv: NaN,
      nvdaxSupplyNow: Number(r.totalSupply),
      oracle: new Map(),
    });
  }
  sources.add(`${KAMINO}/kamino-market/{market}/reserves/metrics?env=mainnet-beta (all ${allMarkets.length} markets scanned for the NVDAx mint)`);
  console.log(`  NVDAx reserves in: ${markets.map((m) => m.name).join(", ")}`);

  // hourly oracle price (and liquidation threshold) for November
  for (const m of markets) {
    for (let d = NOV1; d < DEC1; d += 10 * 24 * HOUR) {
      const end = Math.min(d + 10 * 24 * HOUR, DEC1);
      const h = await kamino<ReserveHistory>(
        `/kamino-market/${m.market}/reserves/${m.nvdaxReserve}/metrics/history?env=mainnet-beta&start=${isoUtc(d)}&end=${isoUtc(end)}&frequency=hour`,
      );
      for (const p of h.history) {
        m.oracle.set(Date.parse(p.timestamp), num(p.metrics.assetOraclePriceUSD));
        if (p.metrics.liquidationThreshold !== undefined) m.liquidationLtv = num(p.metrics.liquidationThreshold);
      }
    }
  }
  sources.add(`${KAMINO}/kamino-market/{market}/reserves/{reserve}/metrics/history?env=mainnet-beta&start&end&frequency=hour (NVDAx oracle price, liquidationThreshold)`);
  const marketBy = new Map(markets.map((m) => [m.market, m]));

  // ---- 2. current obligations with NVDAx deposits (getProgramAccounts) ----
  console.log("getProgramAccounts...");
  const current = new Map<string, ObligationState>();
  for (const m of markets) {
    for (let slot = 0; slot < 8; slot++) {
      const res = await rpc<{ pubkey: string; account: { data: [string, string] } }[]>("getProgramAccounts", [
        KLEND,
        {
          encoding: "base64",
          dataSlice: { offset: 0, length: 2304 },
          filters: [
            { dataSize: OBLIGATION_SIZE },
            { memcmp: { offset: 32, bytes: m.market } },
            { memcmp: { offset: 96 + 136 * slot, bytes: m.nvdaxReserve } },
          ],
        },
      ]);
      for (const a of res) current.set(a.pubkey, decodeObligation(a.pubkey, Buffer.from(a.account.data[0], "base64"), m.nvdaxReserve));
    }
  }
  sources.add(`${RPC_URL.includes("api.mainnet-beta") ? RPC_URL : "SOLANA_RPC_URL"} getProgramAccounts ${KLEND} dataSize=${OBLIGATION_SIZE} memcmp lendingMarket@32 + NVDAx reserve@96+136*slot`);
  console.log(`  ${current.size} current obligations hold NVDAx`);

  // ---- 3. past NVDAx obligations + liquidations since Nov 1 ----
  // 3a. Every obligation in each market (getProgramAccounts, owner slice only). Those not holding NVDAx
  //     now are checked through Kamino's per-obligation transaction list (newest first, back to Nov 1)
  //     for any NVDAx deposit / withdraw / liquidation. klend has no close-obligation instruction, so
  //     an obligation that held NVDAx in November still exists and is in this list.
  // 3b. Signature counts on the NVDAx fee vault per window (every liquidation seizing NVDAx pays its
  //     protocol fee there; NVDAx flash loans do too). Decoding those txs over the public RPC is slow
  //     (rate limited to well under 1 getTransaction/s), so it only runs with ONCHAIN_TX_SCAN=1;
  //     liquidations reported by Kamino are always verified on-chain with getTransaction.
  async function signatures(addr: string): Promise<{ signature: string; blockTime: number; slot: number; err: unknown }[]> {
    const out: { signature: string; blockTime: number; slot: number; err: unknown }[] = [];
    let before: string | undefined;
    for (;;) {
      const page = await rpc<{ signature: string; blockTime: number; slot: number; err: unknown }[]>("getSignaturesForAddress", [
        addr,
        before ? { limit: 1000, before } : { limit: 1000 },
      ]);
      out.push(...page);
      if (page.length < 1000 || (page.at(-1)?.blockTime ?? 0) * 1000 < SCAN_FROM) break;
      before = page.at(-1)?.signature;
    }
    return out.filter((s) => s.blockTime * 1000 >= SCAN_FROM);
  }

  interface Leg {
    token: string;
    amount: number;
    usd: number;
  }
  interface Liq {
    signature: string;
    slot: number | null;
    time: string;
    obligation: string;
    market: string;
    windows: string[];
    liquidator: string | null;
    reason?: string;
    repaid: Leg[]; // debt repaid by the liquidator
    seized: (Leg & { bonusRate?: number })[]; // collateral withdrawn to the liquidator (incl. bonus)
    nvdaxSeized: number; // NVDAx amount seized (0 if another collateral was taken)
    repaidUsd: number;
    seizedUsd: number;
    withdrawReserves: string[]; // decoded from the on-chain liquidate instruction(s)
    onchainVerified: boolean;
    source: string;
  }
  const liquidations = new Map<string, Liq>();
  const discovered = new Map<string, { market: string; ixCount: number }>();
  const scanStats: Record<string, unknown>[] = [];
  const windowTags = (ms: number) => EVENTS.filter((e) => ms >= e.searchFrom && ms < e.searchTo).map((e) => e.id);
  const isNvdaxTx = (t: KTx, m: { nvdaxReserve: string }) => t.liquidityTokenMint === NVDAX_MINT || t.reserve === m.nvdaxReserve;
  const owners = new Map<string, string>();

  // klend liquidate accounts: 0 liquidator, 1 obligation, 2 lending market, 4 repay reserve,
  // 6 repay liquidity supply, 7 withdraw reserve, 11 withdraw liquidity supply, 12 withdraw fee receiver
  function decodeLiquidationTx(tx: RawTx, sig: string, m: { market: string; nvdaxReserve: string }): Liq[] {
    const out = new Map<string, Liq>();
    for (const ix of klendIxs(tx)) {
      if (!ix.name.startsWith("liquidate_obligation") || ix.accounts[2] !== m.market) continue;
      const ms = tx.blockTime * 1000;
      const obl = ix.accounts[1]!;
      const l = out.get(obl) ?? {
        signature: sig,
        slot: tx.slot,
        time: isoUtc(ms),
        obligation: obl,
        market: m.market,
        windows: windowTags(ms),
        liquidator: ix.accounts[0]!,
        repaid: [],
        seized: [],
        nvdaxSeized: 0,
        repaidUsd: 0,
        seizedUsd: 0,
        withdrawReserves: [],
        onchainVerified: true,
        source: "onchain",
      };
      l.withdrawReserves.push(ix.accounts[7]!);
      if (ix.accounts[7] === m.nvdaxReserve) l.nvdaxSeized += -(tokenDelta(tx, ix.accounts[11]!) ?? 0);
      out.set(obl, l);
    }
    return [...out.values()];
  }

  for (const m of markets) {
    console.log(`all obligations in ${m.name}...`);
    const all = await rpc<{ pubkey: string; account: { data: [string, string] } }[]>("getProgramAccounts", [
      KLEND,
      { encoding: "base64", dataSlice: { offset: 64, length: 32 }, filters: [{ dataSize: OBLIGATION_SIZE }, { memcmp: { offset: 32, bytes: m.market } }] },
    ]);
    for (const a of all) owners.set(a.pubkey, b58encode(Buffer.from(a.account.data[0], "base64")));
    const others = all.map((a) => a.pubkey).filter((o) => !current.has(o));
    console.log(`  ${all.length} obligations, ${others.length} without NVDAx now -> transaction lists`);
    const hits = await pool(others, 4, async (o) => {
      let token: string | undefined;
      const found: KTx[] = [];
      for (let page = 0; page < 20; page++) {
        const r = await kamino<{ transactions: KTx[]; paginationToken?: string }>(
          `/v2/kamino-market/${m.market}/obligations/${o}/transactions?env=mainnet-beta&sort=desc&limit=100${token ? `&paginationToken=${encodeURIComponent(token)}` : ""}`,
        );
        found.push(...r.transactions.filter((t) => t.timestamp >= SCAN_FROM && isNvdaxTx(t, m)));
        const oldest = r.transactions.at(-1)?.timestamp ?? 0;
        if (!r.paginationToken || !r.transactions.length || oldest < SCAN_FROM) break;
        token = r.paginationToken;
      }
      return found;
    });
    let nvdaxTxs = 0;
    others.forEach((o, i) => {
      const f = hits[i] ?? [];
      if (!f.length) return;
      nvdaxTxs += f.length;
      discovered.set(o, { market: m.market, ixCount: f.length });
    });
    for (const o of current.values()) if (o.market === m.market) discovered.set(o.obligation, discovered.get(o.obligation) ?? { market: m.market, ixCount: 0 });

    console.log(`  signatures ${m.name}...`);
    const feeSigs = await signatures(m.feeVault);
    const feeNov = feeSigs.filter((s) => !s.err && s.blockTime * 1000 < DEC1);
    const stat: Record<string, unknown> = {
      market: m.market,
      obligationsInMarket: all.length,
      obligationsWithNvdaxNow: all.length - others.length,
      otherObligationsCheckedViaKaminoTxList: others.length,
      otherObligationsWithNvdaxTxSinceNov1: others.filter((_, i) => (hits[i] ?? []).length).length,
      nvdaxTxsFoundOnThem: nvdaxTxs,
      feeVault: m.feeVault,
      feeVaultSuccessfulTxsNov: feeNov.length,
      feeVaultTxsPerWindow: Object.fromEntries(
        EVENTS.map((e) => [e.id, feeSigs.filter((s) => !s.err && s.blockTime * 1000 >= e.searchFrom && s.blockTime * 1000 < e.searchTo).length]),
      ),
    };
    if (process.env.ONCHAIN_TX_SCAN === "1") {
      console.log(`  decoding ${feeNov.length} November fee-vault txs (slow)...`);
      const ixNames: Record<string, number> = {};
      const txs = await pool(feeNov, 2, (s) =>
        rpc<RawTx | null>("getTransaction", [s.signature, { encoding: "json", maxSupportedTransactionVersion: 1, commitment: "finalized" }]),
      );
      txs.forEach((tx, i) => {
        if (!tx || tx.meta?.err) return;
        for (const ix of klendIxs(tx)) ixNames[ix.name] = (ixNames[ix.name] ?? 0) + 1;
        for (const l of decodeLiquidationTx(tx, feeNov[i]!.signature, m)) {
          if (!l.withdrawReserves.includes(m.nvdaxReserve)) continue;
          liquidations.set(`${l.signature}:${l.obligation}`, l);
          discovered.set(l.obligation, discovered.get(l.obligation) ?? { market: m.market, ixCount: 1 });
        }
      });
      stat.onchainDecodedTxs = feeNov.length;
      stat.klendIxCountsInFeeVaultTxs = ixNames;
    }
    scanStats.push(stat);
  }
  sources.add(`RPC getProgramAccounts (all obligations per market, owner slice) + ${KAMINO}/v2/kamino-market/{market}/obligations/{obligation}/transactions?env=mainnet-beta&sort=desc&limit=100&paginationToken`);
  sources.add("RPC getSignaturesForAddress on each NVDAx reserve fee vault (liquidation protocol fee receiver)");
  console.log(`  ${discovered.size} obligations held or touched NVDAx since Nov 1`);

  // ---- 4. daily history for every candidate ----
  const candidates = new Map<string, string>(); // obligation -> market
  for (const o of current.values()) candidates.set(o.obligation, o.market);
  for (const [o, d] of discovered) candidates.set(o, d.market);
  for (const l of liquidations.values()) candidates.set(l.obligation, l.market);
  console.log(`daily history for ${candidates.size} candidates...`);
  const candList = [...candidates.entries()];
  const daily = await pool(candList, 3, async ([o, m]) => {
    const h = await kamino<ObligationHistory>(
      `/v2/kamino-market/${m}/obligations/${o}/metrics/history?env=mainnet-beta&start=${isoUtc(NOV1)}&end=${isoUtc(DEC1)}`,
    );
    return h.history.filter((p) => Date.parse(p.timestamp) >= NOV1 && Date.parse(p.timestamp) < DEC1).map(toPt);
  });
  sources.add(`${KAMINO}/v2/kamino-market/{market}/obligations/{obligation}/metrics/history?env=mainnet-beta&start=2026-11-01T00:00:00Z&end=2026-12-01T00:00:00Z (daily: range starts > 33 days ago)`);

  // which candidates held NVDAx in Nov, and which borrowed against it
  const heldNov: { obligation: string; market: string; daily: Pt[] }[] = [];
  candList.forEach(([o, m], i) => {
    const pts = daily[i] ?? [];
    const touchedNov = (discovered.get(o)?.ixCount ?? 0) > 0 || [...liquidations.values()].some((l) => l.obligation === o);
    if (pts.some((p) => p.nvdaxAmount > 0) || (touchedNov && pts.length)) heldNov.push({ obligation: o, market: m, daily: pts });
  });
  const loansBase = heldNov.filter((x) => x.daily.some((p) => p.nvdaxAmount > 0 && p.borrowsUsd > 0.01));
  console.log(`  ${heldNov.length} held NVDAx in Nov; ${loansBase.length} had debt at the same time`);

  // ---- 5. hourly windows + transactions for loans ----
  console.log(`hourly windows + transactions for ${loansBase.length} loans...`);
  const loanData = await pool(loansBase, 3, async (l) => {
    const hourly: Record<string, Pt[]> = {};
    for (const e of EVENTS) {
      if (e.id === "E1") continue; // expired from Kamino's hourly store; reconstructed below
      const h = await kamino<ObligationHistory>(
        `/v2/kamino-market/${l.market}/obligations/${l.obligation}/metrics/history?env=mainnet-beta&start=${isoUtc(e.hourlyFrom)}&end=${isoUtc(e.hourlyTo)}`,
      );
      const pts = h.history.map(toPt);
      const spacing = pts.length > 1 ? Date.parse(pts[1]!.t) - Date.parse(pts[0]!.t) : 0;
      hourly[e.id] = spacing === HOUR ? pts : [];
    }
    const txr = await kamino<{ transactions: KTx[] }>(`/v2/kamino-market/${l.market}/obligations/${l.obligation}/transactions?env=mainnet-beta`);
    return { hourly, txs: txr.transactions };
  });
  sources.add(`${KAMINO}/v2/kamino-market/{market}/obligations/{obligation}/metrics/history?env=mainnet-beta&start&end (hourly, E2/E3 Fri 12:00 ET -> Tue 00:00 ET)`);
  sources.add(`${KAMINO}/v2/kamino-market/{market}/obligations/{obligation}/transactions?env=mainnet-beta`);

  // E1 reconstruction (also run on E2 to measure its error against real hourly points)
  // Hourly oracle price, LTV and liquidation threshold of every reserve in each market around E1/E2
  // (E2 only to validate the reconstruction against real hourly snapshots).
  type RH = Map<number, { px: number; lt: number; mx: number }>;
  const reserveHourly = new Map<string, RH>(); // `${reserve}` -> hour -> values
  for (const m of markets) {
    const rows = await kamino<ReserveMetricsRow[]>(`/kamino-market/${m.market}/reserves/metrics?env=mainnet-beta`);
    for (const r of rows) {
      const map: RH = reserveHourly.get(r.reserve) ?? new Map();
      for (const e of EVENTS.slice(0, 2)) {
        const h = await kamino<ReserveHistory>(
          `/kamino-market/${m.market}/reserves/${r.reserve}/metrics/history?env=mainnet-beta&start=${isoUtc(e.hourlyFrom - 48 * HOUR)}&end=${isoUtc(e.hourlyTo)}&frequency=hour`,
        );
        for (const p of h.history) {
          map.set(Date.parse(p.timestamp), { px: num(p.metrics.assetOraclePriceUSD), lt: num(p.metrics.liquidationThreshold), mx: num(p.metrics.loanToValue) });
        }
      }
      reserveHourly.set(r.reserve, map);
    }
  }

  // Hourly reconstruction from the last daily snapshot before each hour, the obligation's own transactions
  // and every reserve's hourly oracle price (value ratio method), LTV and liquidation threshold.
  function reconstruct(e: EventDef, l: { market: string; daily: Pt[] }, txs: KTx[]): Pt[] {
    const m = marketBy.get(l.market)!;
    const out: Pt[] = [];
    const dayMs = 24 * HOUR;
    const at = (reserve: string, ms: number) => reserveHourly.get(reserve)?.get(Math.floor(ms / HOUR) * HOUR);
    const ratio = (reserve: string, from: number, to: number) => {
      const a = at(reserve, from)?.px;
      const b = at(reserve, to)?.px;
      return a && b ? b / a : 1;
    };
    for (let h = e.hourlyFrom; h < e.hourlyTo; h += HOUR) {
      // daily point labelled D holds the last snapshot of UTC day D; its state is ~ the hour bucket D+23h
      const snapLabel = Math.floor(h / dayMs) * dayMs - dayMs;
      const snap = l.daily.find((p) => Date.parse(p.t) === snapLabel);
      const nvPx = m.oracle.get(h);
      if (!snap || nvPx === undefined) continue;
      const snapEnd = snapLabel + dayMs;
      const snapHour = snapEnd - HOUR;
      const dep = new Map<string, number>();
      const bor = new Map<string, number>();
      for (const d of snap.deps ?? []) dep.set(d.reserve, (dep.get(d.reserve) ?? 0) + d.usd * ratio(d.reserve, snapHour, h));
      for (const b of snap.bors ?? []) bor.set(b.reserve, (bor.get(b.reserve) ?? 0) + b.usd * ratio(b.reserve, snapHour, h));
      let nv = snap.nvdaxAmount;
      for (const t of txs) {
        // value at hour bucket h is the last snapshot within [h, h+1h): include txs up to h+1h
        if (t.timestamp < snapEnd || t.timestamp >= h + HOUR || !t.reserve) continue;
        const amt = num(t.liquidityTokenAmount);
        const usdAtH = num(t.liquidityUsdValue) * ratio(t.reserve, t.timestamp, h);
        const name = t.transactionDisplayName;
        const isNv = t.liquidityTokenMint === NVDAX_MINT;
        const liq = /liquidat/i.test(t.transactionName);
        if (name === "deposit") {
          dep.set(t.reserve, (dep.get(t.reserve) ?? 0) + usdAtH);
          if (isNv) nv += amt;
        } else if (name === "withdraw" || (liq && t.isLiquidationWithdrawal)) {
          dep.set(t.reserve, (dep.get(t.reserve) ?? 0) - usdAtH);
          if (isNv) nv -= amt;
        } else if (name === "borrow") bor.set(t.reserve, (bor.get(t.reserve) ?? 0) + usdAtH);
        else if (name === "repay" || liq) bor.set(t.reserve, (bor.get(t.reserve) ?? 0) - usdAtH);
      }
      let deposits = 0;
      let liqLimit = 0;
      let borrowLimit = 0;
      for (const [r, v0] of dep) {
        const v = Math.max(0, v0);
        const rh = at(r, h);
        deposits += v;
        liqLimit += v * (rh?.lt ?? snap.liqLtv);
        borrowLimit += v * (rh?.mx ?? (snap.depositsUsd > 0 ? snap.borrowLimitUsd / snap.depositsUsd : 0));
      }
      const debt = Math.max(0, [...bor.values()].reduce((a, b) => a + b, 0));
      const bf = snap.borrowsUsd > 0 ? snap.bfBorrowsUsd / snap.borrowsUsd : 1;
      const bfDebt = debt * bf;
      const ltv = deposits > 0 ? bfDebt / deposits : 0;
      const liqLtv = deposits > 0 ? liqLimit / deposits : snap.liqLtv;
      nv = Math.max(0, nv);
      out.push({
        t: isoUtc(h),
        ltv,
        liqLtv,
        ltvOverLiq: liqLtv > 0 ? ltv / liqLtv : null,
        depositsUsd: deposits,
        borrowsUsd: debt,
        bfBorrowsUsd: bfDebt,
        borrowLimitUsd: borrowLimit,
        liqLimitUsd: liqLimit,
        nvdaxAmount: nv,
        nvdaxUsd: nv * nvPx,
        nvdaxPriceUsed: nvPx,
        src: "recon",
      });
    }
    return out;
  }

  // ---- 6. assemble loans ----
  const ownerOf = (o: string) => current.get(o)?.owner ?? owners.get(o);
  const obligations = loansBase.map((l, i) => {
    const d = loanData[i]!;
    const e1 = reconstruct(EVENTS[0]!, l, d.txs);
    const e2recon = reconstruct(EVENTS[1]!, l, d.txs);
    const hourly: Record<string, Pt[]> = { E1: e1, ...d.hourly };
    // reconstruction error on E2 (real hourly available)
    let reconErr: number | null = null;
    const real = new Map((d.hourly.E2 ?? []).map((p) => [p.t, p]));
    for (const p of e2recon) {
      const r = real.get(p.t);
      if (r) reconErr = Math.max(reconErr ?? 0, Math.abs(r.ltv - p.ltv));
    }
    const novTx = d.txs.filter((t) => t.timestamp >= NOV1 && t.timestamp < DEC1);
    const freezeActions = EVENTS.flatMap((e) =>
      novTx
        .filter((t) => t.timestamp >= e.freezeStart && t.timestamp < e.freezeEnd && t.transactionName !== "refreshObligation")
        .map((t) => ({
          event: e.id,
          t: isoUtc(t.timestamp),
          action: t.transactionDisplayName,
          token: t.liquidityToken,
          amount: num(t.liquidityTokenAmount),
          usd: num(t.liquidityUsdValue),
          signature: t.transactionSignature,
        })),
    );
    const windowStats = EVENTS.map((e) => {
      const pts = (hourly[e.id] ?? []).filter((p) => p.borrowsUsd > 0.01);
      const all = hourly[e.id] ?? [];
      if (!pts.length) return { event: e.id, hasDebt: false, source: e.id === "E1" ? "recon" : "hourly" };
      const worst = pts.reduce((a, b) => ((b.ltvOverLiq ?? 0) > (a.ltvOverLiq ?? 0) ? b : a));
      const at = (ms: number) => [...all].reverse().find((p) => Date.parse(p.t) <= ms);
      const pre = at(e.freezeStart);
      const post = all.find((p) => Date.parse(p.t) >= Math.floor(e.freezeEnd / HOUR) * HOUR);
      return {
        event: e.id,
        hasDebt: true,
        source: e.id === "E1" ? "recon" : "hourly",
        maxLtv: worst.ltv,
        maxLtvOverLiq: worst.ltvOverLiq,
        maxAt: worst.t,
        borrowsUsdAtMax: worst.borrowsUsd,
        depositsUsdAtMax: worst.depositsUsd,
        ltvBeforeFreeze: pre?.ltv ?? null,
        ltvFirstPostOpen: post?.ltv ?? null,
        firstPostOpenAt: post?.t ?? null,
      };
    });
    const peakBorrows = Math.max(...l.daily.map((p) => p.borrowsUsd), ...Object.values(d.hourly).flat().map((p) => p.borrowsUsd));
    const peakNvdax = Math.max(...l.daily.map((p) => p.nvdaxAmount));
    const peakNvdaxUsd = Math.max(...l.daily.map((p) => p.nvdaxUsd));
    return {
      obligation: l.obligation,
      owner: ownerOf(l.obligation) ?? null,
      market: l.market,
      marketName: marketBy.get(l.market)?.name,
      openNow: current.has(l.obligation),
      peak: { borrowsUsd: peakBorrows, nvdaxAmount: peakNvdax, nvdaxUsd: peakNvdaxUsd, maxDailyLtvOverLiq: Math.max(...l.daily.map((p) => p.ltvOverLiq ?? 0)) },
      reconLtvMaxAbsErrE2: reconErr,
      windowStats,
      freezeActions,
      novemberActions: novTx
        .filter((t) => t.transactionName !== "refreshObligation" && t.transactionDisplayName !== "create")
        .map((t) => ({ t: isoUtc(t.timestamp), action: t.transactionDisplayName, token: t.liquidityToken, amount: num(t.liquidityTokenAmount), usd: num(t.liquidityUsdValue) })),
      liquidationsInNov: 0,
      history: l.daily.map(row),
      hourly: undefined as Record<string, (string | number | null)[][]> | undefined,
      _hourly: hourly,
      _txs: d.txs,
    };
  });

  // liquidation details from Kamino tx lists: per tx, the repay leg(s) and the seized-collateral leg(s)
  const kaminoLegsSeen = new Set<string>();
  for (const o of obligations) {
    for (const t of o._txs) {
      if (!/liquidat/i.test(t.transactionName)) continue;
      if (t.timestamp < NOV1 || t.timestamp >= DEC1) continue;
      const key = `${t.transactionSignature}:${o.obligation}`;
      const l: Liq = liquidations.get(key) ?? {
        signature: t.transactionSignature,
        slot: null,
        time: isoUtc(t.timestamp),
        obligation: o.obligation,
        market: o.market,
        windows: windowTags(t.timestamp),
        liquidator: null,
        repaid: [],
        seized: [],
        nvdaxSeized: 0,
        repaidUsd: 0,
        seizedUsd: 0,
        withdrawReserves: [],
        onchainVerified: false,
        source: "kamino",
      };
      if (!kaminoLegsSeen.has(key)) {
        // the on-chain decode may have set nvdaxSeized from token deltas; Kamino legs are authoritative
        if (l.source === "onchain") l.nvdaxSeized = 0;
        l.source = l.source === "onchain" ? "onchain + kamino" : "kamino";
        kaminoLegsSeen.add(key);
      }
      const leg = { token: t.liquidityToken, amount: num(t.liquidityTokenAmount), usd: num(t.liquidityUsdValue) };
      const extra = t as unknown as Record<string, string | undefined>;
      if (t.isLiquidationWithdrawal) {
        l.seized.push({ ...leg, bonusRate: extra.liquidationBonusRate !== undefined ? num(extra.liquidationBonusRate) : undefined });
        l.seizedUsd += leg.usd;
        if (t.liquidityTokenMint === NVDAX_MINT) l.nvdaxSeized += leg.amount;
        if (extra.liquidationReason) l.reason = extra.liquidationReason;
      } else {
        l.repaid.push(leg);
        l.repaidUsd += leg.usd;
      }
      liquidations.set(key, l);
    }
  }
  // verify every Kamino-reported liquidation on-chain (a few dozen getTransaction calls)
  for (const l of liquidations.values()) {
    if (l.onchainVerified) continue;
    const m = marketBy.get(l.market)!;
    const tx = await rpc<RawTx | null>("getTransaction", [l.signature, { encoding: "json", maxSupportedTransactionVersion: 1, commitment: "finalized" }]);
    const dec = tx && !tx.meta?.err ? decodeLiquidationTx(tx, l.signature, m).find((x) => x.obligation === l.obligation) : undefined;
    if (!dec) continue;
    l.onchainVerified = true;
    l.slot = dec.slot;
    l.liquidator = dec.liquidator;
    l.withdrawReserves = dec.withdrawReserves;
    l.time = dec.time;
  }
  const liqList = [...liquidations.values()].filter((l) => Date.parse(l.time) >= NOV1 && Date.parse(l.time) < DEC1).sort((a, b) => a.time.localeCompare(b.time));

  for (const o of obligations) o.liquidationsInNov = liqList.filter((l) => l.obligation === o.obligation).length;

  // ---- 7. per-window summaries ----
  const windows = EVENTS.map((e) => {
    const ranked = obligations
      .map((o) => ({ o, s: o.windowStats.find((w) => w.event === e.id) as Record<string, unknown> }))
      .filter((x) => x.s?.hasDebt)
      .sort((a, b) => num(b.s.maxLtvOverLiq) - num(a.s.maxLtvOverLiq));
    const oracleFrozen = markets.map((m) => {
      const pts = [...m.oracle.entries()].filter(([t]) => t >= e.freezeStart - 6 * HOUR && t < e.freezeEnd + 6 * HOUR).sort((a, b) => a[0] - b[0]);
      // longest run of an unchanged oracle price around the weekend
      let best = { from: 0, to: 0, price: 0 };
      let runStart = 0;
      for (let i = 1; i <= pts.length; i++) {
        if (i === pts.length || pts[i]![1] !== pts[i - 1]![1]) {
          if (pts[i - 1]![0] - pts[runStart]![0] > best.to - best.from) best = { from: pts[runStart]![0], to: pts[i - 1]![0], price: pts[runStart]![1] };
          runStart = i;
        }
      }
      const series = pts.map(([t, p]) => ({ t: isoUtc(t), price: p }));
      return {
        market: m.market,
        frozenPrice: best.price,
        frozenFromBucket: isoUtc(best.from),
        frozenToBucket: isoUtc(best.to),
        oraclePriceHourly: series,
      };
    });
    const actions = obligations.flatMap((o) => o.freezeActions.filter((a) => a.event === e.id).map((a) => ({ obligation: o.obligation, ...a })));
    return {
      event: e.id,
      label: e.label,
      freezeStart: isoUtc(e.freezeStart),
      freezeEnd: isoUtc(e.freezeEnd),
      liquidationSearch: { from: isoUtc(e.searchFrom), to: isoUtc(e.searchTo) },
      healthSource: e.id === "E1" ? "reconstructed hourly (daily position + txs + hourly oracle price)" : "Kamino hourly obligation snapshots",
      loansWithDebt: ranked.length,
      liquidations: liqList.filter((l) => l.windows.includes(e.id)).length,
      nearestMiss: ranked.slice(0, 5).map((x) => ({ obligation: x.o.obligation, market: x.o.market, ...x.s })),
      nearestMissDebtOver1k: ranked
        .filter((x) => num(x.s.borrowsUsdAtMax) >= 1000)
        .slice(0, 5)
        .map((x) => ({ obligation: x.o.obligation, market: x.o.market, ...x.s })),
      loansAboveLiqLtv: ranked.filter((x) => num(x.s.maxLtvOverLiq) >= 1).length,
      freezeActionSummary: {
        borrows: actions.filter((a) => a.action === "borrow").length,
        borrowUsd: actions.filter((a) => a.action === "borrow").reduce((s, a) => s + a.usd, 0),
        withdrawals: actions.filter((a) => a.action === "withdraw").length,
        withdrawUsd: actions.filter((a) => a.action === "withdraw").reduce((s, a) => s + a.usd, 0),
        deposits: actions.filter((a) => a.action === "deposit").length,
        repays: actions.filter((a) => a.action === "repay").length,
        obligations: new Set(actions.map((a) => a.obligation)).size,
      },
      oracle: oracleFrozen,
    };
  });

  // hourly series: big loans, liquidated loans, nearest misses, and loans that borrowed/withdrew in a freeze
  // (per window, to keep the file small)
  for (const o of obligations) {
    const hourly: Record<string, (string | number | null)[][]> = {};
    for (const w of windows) {
      const notable = [...w.nearestMiss, ...w.nearestMissDebtOver1k].some((x) => x.obligation === o.obligation);
      const liquidated = liqList.some((l) => l.obligation === o.obligation && l.windows.includes(w.event));
      const drew = o.freezeActions.some((a) => a.event === w.event && (a.action === "borrow" || a.action === "withdraw") && a.usd >= 100);
      const e = EVENTS.find((x) => x.id === w.event)!;
      // written rows: Fri 16:00 ET -> Mon 16:00 ET (stats above use the full Fri 12:00 -> Tue 00:00 ET fetch)
      const pts = (o._hourly[w.event] ?? []).filter((p) => Date.parse(p.t) >= e.freezeStart - 4 * HOUR && Date.parse(p.t) < e.freezeEnd + 6.5 * HOUR);
      if (pts.length && (o.peak.borrowsUsd >= HOURLY_SERIES_MIN_BORROW_USD || notable || liquidated || drew)) hourly[w.event] = pts.map(row);
    }
    if (Object.keys(hourly).length) o.hourly = hourly;
    if (o.peak.borrowsUsd < 1000) o.novemberActions = []; // freezeActions still list every in-freeze action
    if (o.peak.borrowsUsd < SMALL_LOAN_USD) o.history = []; // tiny loans: summary + window stats only
  }

  // E2 reconstruction accuracy
  const errs = obligations.map((o) => o.reconLtvMaxAbsErrE2).filter((x): x is number => x !== null).sort((a, b) => a - b);
  if (errs.length) {
    notes.push(
      `E1 hourly is reconstructed. Validation on E2 (real hourly exists): max |LTV recon - LTV real| median ${errs[Math.floor(errs.length / 2)]!.toFixed(4)}, p90 ${errs[Math.floor(errs.length * 0.9)]!.toFixed(4)}, max ${errs.at(-1)!.toFixed(4)} over ${errs.length} loans.`,
    );
  }

  // ---- 8. Jupiter Lend vault snapshot ----
  let jupiter: unknown = null;
  try {
    const v = await fetchJsonCached<unknown>("https://api.jup.ag/lend/v1/borrow/vaults", { cacheKey: "jup/borrow-vaults", minIntervalMs: 1000 });
    const arr = (Array.isArray(v) ? v : ((v as { vaults?: unknown[] }).vaults ?? [])) as Record<string, any>[];
    jupiter = {
      source: "https://api.jup.ag/lend/v1/borrow/vaults (current snapshot only)",
      vaults: arr
        .filter((x) => JUP_VAULT_IDS.includes(x.id))
        .map((x) => ({
          id: x.id,
          address: x.address,
          collateral: x.supplyToken?.symbol,
          debt: x.borrowToken?.symbol,
          totalCollateral: num(x.totalSupply) / 10 ** (x.supplyToken?.decimals ?? 8),
          totalDebt: num(x.totalBorrow) / 10 ** (x.borrowToken?.decimals ?? 6),
          collateralFactor: num(x.collateralFactor) / 1000,
          liquidationThreshold: num(x.liquidationThreshold) / 1000,
          liquidationMaxLimit: num(x.liquidationMaxLimit) / 1000,
          liquidationPenalty: num(x.liquidationPenalty) / 10000,
          totalPositions: x.totalPositions,
          oracleSourceTypes: (x.oracleSources ?? []).map((s: any) => Object.keys(s.sourceType ?? {})[0]),
          snapshotAt: x.supplyToken?.updatedAt,
        })),
      notes: [
        "GET https://api.jup.ag/lend/v1/borrow/positions?users=<wallet> returns positions per wallet only; there is no public per-vault position list, position history or liquidation endpoint (vault/position/history/liquidation paths 404 or are rate-limited).",
        "Position-level Jupiter Lend history would need on-chain decoding of the Jupiter Lend vaults program; not done here.",
      ],
    };
  } catch (err) {
    jupiter = { error: String(err) };
  }

  // ---- notes ----
  const borrowers = obligations.length;
  notes.push(
    "History point convention: t is the Kamino bucket label (UTC). Each value is the LAST snapshot inside the bucket: an hourly point labelled 14:00Z holds the state at ~14:59Z (it already reflects a 14:30Z open); a daily point labelled D 00:00Z holds the state at end of UTC day D.",
    "Kamino keeps hourly obligation history for 34 days; ranges starting more than 33 days ago come back daily. On 2026-12-13 hourly data from ~2026-11-10 onward was available, so E1 (Nov 6-9) hourly points are reconstructed (src: recon) and E2/E3 are real hourly snapshots.",
    "ltv is Kamino's loanToValue (borrow-factor-adjusted debt / collateral); liqLtv is the obligation's liquidation LTV; liquidation happens when ltv >= liqLtv (ltvOverLiq >= 1).",
    "Obligation discovery: current NVDAx holders (getProgramAccounts with NVDAx reserve in a deposit slot; klend clears a slot when it is fully withdrawn) plus every other obligation in the market whose Kamino transaction list has an NVDAx transaction since 2026-11-01. klend has no close-obligation instruction, so obligations that held NVDAx in November still exist and were all checked.",
    `obligations[] lists only loans (NVDAx collateral and debt at the same daily snapshot in November): ${borrowers}. Series (history, hourly.E1/E2/E3) are compact rows with columns seriesColumns. Hourly rows cover Fri 16:00 ET -> Mon 16:00 ET; windowStats use Fri 12:00 ET -> Tue 00:00 ET. Hourly series (per window) are included for loans with peak debt >= $${HOURLY_SERIES_MIN_BORROW_USD}, and for smaller loans that were a top-5 nearest miss, were liquidated, or borrowed/withdrew >= $100 during that window's freeze. Loans with peak debt < $${SMALL_LOAN_USD} have no daily rows; novemberActions are listed for loans with peak debt >= $1000 (freezeActions are listed for all). windowStats and window rankings cover all loans. E1 reconstruction reprices every deposit and borrow from the last daily snapshot with each reserve's hourly Kamino oracle price, applies the obligation's own transactions, and uses each reserve's hourly LTV / liquidation threshold; interest accrual and elevation-group overrides are ignored.`,
    "Liquidation search: liquidation entries in the Kamino transaction list of every November NVDAx loan (and of every other market obligation with an NVDAx tx since Nov 1), each verified on-chain with getTransaction (decoded klend liquidate instruction with the NVDAx reserve as withdraw reserve). scan[].feeVaultTxsPerWindow counts all txs touching the NVDAx fee vault (liquidations + NVDAx flash loans) as an upper bound; ONCHAIN_TX_SCAN=1 decodes all of them (slow on the public RPC).",
    "Liquidation and flash-loan instructions run inside the same tx as the price refresh, so on-chain token deltas are per-tx; repaidUsd / collateralSeizedUsd come from Kamino's transaction API.",
  );

  const nonLoans = heldNov.length - borrowers;
  const out = {
    meta: {
      script: scriptPath(import.meta.url),
      generatedAt: isoUtc(Date.now()),
      method:
        "Markets: Kamino API reserves/metrics scan for the NVDAx mint. Obligations: RPC getProgramAccounts (klend, memcmp market + NVDAx reserve in deposit slots) for current holders, plus every other obligation in the market (getProgramAccounts) whose Kamino transaction list shows an NVDAx tx since 2026-11-01. History: Kamino v2 obligation metrics/history (daily Nov 1-Dec 1, hourly E2/E3 windows), E1 hourly reconstructed. Liquidations: Kamino per-obligation transactions, verified by decoding the klend liquidate instruction on-chain; fee-vault signature counts per window as an upper bound.",
      sources: [...sources],
      nvdaxMint: NVDAX_MINT,
      klendProgram: KLEND,
    },
    markets: markets.map((m) => ({
      market: m.market,
      name: m.name,
      nvdaxReserve: m.nvdaxReserve,
      nvdaxSupplyVault: m.supplyVault,
      nvdaxFeeVault: m.feeVault,
      maxLtv: m.maxLtv,
      liquidationLtv: m.liquidationLtv,
      nvdaxSuppliedNow: m.nvdaxSupplyNow,
      obligationsWithNvdaxNow: [...current.values()].filter((o) => o.market === m.market).length,
      loansWithNvdaxNow: [...current.values()].filter((o) => o.market === m.market && o.borrowedValueUsd > 0.01).length,
      obligationsWithNvdaxInNov: heldNov.filter((o) => o.market === m.market).length,
      loansInNov: obligations.filter((o) => o.market === m.market).length,
    })),
    summary: {
      obligationsWithNvdaxNow: current.size,
      obligationsTouchingNvdaxSinceNov1: discovered.size,
      obligationsWithNvdaxInNov: heldNov.length,
      depositOnlyInNov: nonLoans,
      loansInNov: borrowers,
      liquidationsInNov: liqList.length,
      liquidationsInWindows: Object.fromEntries(EVENTS.map((e) => [e.id, liqList.filter((l) => l.windows.includes(e.id)).length])),
      topLoansByPeakDebt: [...obligations]
        .sort((a, b) => b.peak.borrowsUsd - a.peak.borrowsUsd)
        .slice(0, 10)
        .map((o) => ({ obligation: o.obligation, market: o.market, ...o.peak })),
    },
    windows,
    seriesColumns: SERIES_COLS,
    obligations: obligations
      .sort((a, b) => b.peak.borrowsUsd - a.peak.borrowsUsd)
      .map(({ _txs, _hourly, ...o }) => o),
    liquidations: liqList,
    searchedWindows: EVENTS.map((e) => ({ event: e.id, from: isoUtc(e.searchFrom), to: isoUtc(e.searchTo) })).concat([
      { event: "NOV", from: isoUtc(NOV1), to: isoUtc(DEC1) },
    ]),
    scan: scanStats,
    jupiterLend: jupiter,
    notes,
  };
  writeOut("kamino-nvdax-loans.json", out, 4);
  console.log(JSON.stringify(out.summary, null, 1));
  for (const w of windows) console.log(w.event, "liqs", w.liquidations, "nearest", JSON.stringify(w.nearestMiss[0] ?? null), JSON.stringify(w.freezeActionSummary));
}

await main();
