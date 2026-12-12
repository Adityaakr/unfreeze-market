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
// 3. Past obligations and liquidations: getSignaturesForAddress on the NVDAx supply vault and fee vault
//    back to 2026-11-01, getTransaction on (a) every fee-vault tx in November (every liquidation that
//    seizes NVDAx pays the protocol fee into this vault; flash loans of NVDAx also touch it) and
//    (b) every supply-vault tx since Nov 1 that did not touch the fee vault (deposits / withdrawals).
//    klend instructions (top level and CPI) are matched by Anchor discriminator; account #1 is the
//    obligation for deposit / withdraw / borrow / repay / liquidate instructions.
// 4. History: GET /v2/kamino-market/{m}/obligations/{o}/metrics/history. Kamino keeps hourly points
//    for 34 days, older ranges come back daily, so Nov 1 - Dec 1 is daily and the E2/E3 windows are
//    hourly (fetched before they expire on ~Dec 17 / ~Dec 24 2026). E1 hourly is reconstructed from the
//    daily position, the obligation's transactions and Kamino's hourly NVDAx oracle price
//    (GET /kamino-market/{m}/reserves/{r}/metrics/history?frequency=hour).
// 5. Transactions per loan: GET /v2/kamino-market/{m}/obligations/{o}/transactions (deposits, withdrawals,
//    borrows, repays, liquidations with USD values) -> freeze-window actions and liquidation details.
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
// Snapshot of "now" for the signature scan; fixed so cached pages stay consistent between runs.
const SCAN_FROM = NOV1;
const HOURLY_SERIES_MIN_BORROW_USD = 1000; // hourly series are written only for loans at least this big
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
const rpcGate = makeGate(260);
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
  for (let attempt = 0; attempt < 6; attempt++) {
    const refresh = attempt > 0;
    if (refresh || !cached(key)) await rpcGate();
    const res = await fetchJsonCached<RpcResponse<T>>(RPC_URL, {
      method: "POST",
      body,
      cacheKey: key,
      minIntervalMs: 0,
      refresh,
      headers: { "content-type": "application/json" },
    });
    if (!res.error && res.result !== undefined) return res.result;
    if (attempt === 5) throw new Error(`RPC ${method} failed: ${res.error?.message ?? "no result"}`);
    await sleep(2000 * (attempt + 1));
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
}
const num = (v: unknown) => (v === undefined || v === null || v === "" ? 0 : Number(v));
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

  // ---- 3. signatures on NVDAx supply + fee vaults since Nov 1, parse txs ----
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

  interface Liq {
    signature: string;
    slot: number;
    time: string;
    obligation: string;
    market: string;
    liquidator: string;
    repayReserve: string;
    repayToken?: string;
    repaidAmount: number | null;
    repaidUsd?: number;
    collateralSeizedNvdax: number | null;
    collateralSeizedUsd?: number;
    maxRepayArg: number;
    windows: string[];
    source: string;
  }
  const liquidations = new Map<string, Liq>();
  const discovered = new Map<string, { market: string; ixCount: number }>();
  const scanStats: Record<string, unknown>[] = [];
  const windowTags = (ms: number) => EVENTS.filter((e) => ms >= e.searchFrom && ms < e.searchTo).map((e) => e.id);

  for (const m of markets) {
    console.log(`signatures ${m.name}...`);
    const feeSigs = await signatures(m.feeVault);
    const supplySigs = await signatures(m.supplyVault);
    const feeSet = new Set(feeSigs.map((s) => s.signature));
    const toFetch = [
      ...feeSigs.filter((s) => !s.err && s.blockTime * 1000 < DEC1),
      ...supplySigs.filter((s) => !s.err && !feeSet.has(s.signature)),
    ];
    console.log(`  fee vault ${feeSigs.length} sigs, supply vault ${supplySigs.length} sigs, fetching ${toFetch.length} txs`);
    const ixNames: Record<string, number> = {};
    let flashOnly = 0;
    const txs = await pool(toFetch, 4, (s) =>
      rpc<RawTx | null>("getTransaction", [s.signature, { encoding: "json", maxSupportedTransactionVersion: 1, commitment: "finalized" }]),
    );
    txs.forEach((tx, i) => {
      if (!tx || tx.meta?.err) return;
      const sig = toFetch[i]!.signature;
      const ixs = klendIxs(tx).filter((x) => x.accounts[2] === m.market && x.accounts.includes(m.nvdaxReserve));
      if (!ixs.length) flashOnly++;
      for (const ix of ixs) {
        ixNames[ix.name] = (ixNames[ix.name] ?? 0) + 1;
        const obl = ix.accounts[1]!;
        const d = discovered.get(obl) ?? { market: m.market, ixCount: 0 };
        d.ixCount++;
        discovered.set(obl, d);
        if (ix.name.startsWith("liquidate_obligation") && ix.accounts[7] === m.nvdaxReserve) {
          const ms = tx.blockTime * 1000;
          const seized = tokenDelta(tx, ix.accounts[11]!);
          liquidations.set(sig, {
            signature: sig,
            slot: tx.slot,
            time: isoUtc(ms),
            obligation: obl,
            market: m.market,
            liquidator: ix.accounts[0]!,
            repayReserve: ix.accounts[4]!,
            repaidAmount: tokenDelta(tx, ix.accounts[6]!),
            collateralSeizedNvdax: seized === null ? null : -seized,
            maxRepayArg: Number(ix.data.readBigUInt64LE(8)),
            windows: windowTags(ms),
            source: "onchain fee-vault scan",
          });
        }
      }
    });
    scanStats.push({
      market: m.market,
      feeVault: m.feeVault,
      supplyVault: m.supplyVault,
      feeVaultSigsSinceNov1: feeSigs.length,
      feeVaultSigsNov: feeSigs.filter((s) => s.blockTime * 1000 < DEC1).length,
      supplyVaultSigsSinceNov1: supplySigs.length,
      txsParsed: toFetch.length,
      txsWithoutNvdaxObligationIx: flashOnly,
      klendIxCounts: ixNames,
    });
  }
  sources.add("RPC getSignaturesForAddress (NVDAx reserve supply vault + fee vault) + getTransaction maxSupportedTransactionVersion=1");
  console.log(`  ${discovered.size} obligations touched NVDAx since Nov 1; ${liquidations.size} on-chain liquidations found`);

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
    const touchedNov = discovered.has(o) || [...liquidations.values()].some((l) => l.obligation === o);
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
  function reconstruct(e: EventDef, l: { market: string; daily: Pt[] }, txs: KTx[]): Pt[] {
    const m = marketBy.get(l.market)!;
    const out: Pt[] = [];
    const dayMs = 24 * HOUR;
    for (let h = e.hourlyFrom; h < e.hourlyTo; h += HOUR) {
      // daily point labelled D holds the last snapshot of UTC day D (~D+24h); use the latest one before h
      const snapLabel = Math.floor(h / dayMs) * dayMs - dayMs;
      const snap = l.daily.find((p) => Date.parse(p.t) === snapLabel);
      const px = m.oracle.get(h);
      if (!snap || px === undefined) continue;
      const snapEnd = snapLabel + dayMs;
      let nv = snap.nvdaxAmount;
      let debt = snap.borrowsUsd;
      for (const t of txs) {
        // value at hour bucket h is the last snapshot within [h, h+1h): include txs up to h+1h
        if (t.timestamp < snapEnd || t.timestamp >= h + HOUR) continue;
        const amt = num(t.liquidityTokenAmount);
        const usd = num(t.liquidityUsdValue);
        const name = t.transactionDisplayName;
        if (t.liquidityTokenMint === NVDAX_MINT && (name === "deposit")) nv += amt;
        else if (t.liquidityTokenMint === NVDAX_MINT && (name === "withdraw" || t.isLiquidationWithdrawal || /liquidat/i.test(name))) nv -= amt;
        else if (name === "borrow") debt += usd;
        else if (name === "repay" || /liquidat/i.test(t.transactionName)) debt -= usd;
      }
      const otherUsd = Math.max(0, snap.depositsUsd - snap.nvdaxUsd);
      const nvUsd = nv * px;
      const deposits = nvUsd + otherUsd;
      const bf = snap.borrowsUsd > 0 ? snap.bfBorrowsUsd / snap.borrowsUsd : 1;
      const bfDebt = Math.max(0, debt) * bf;
      const ltv = deposits > 0 ? bfDebt / deposits : 0;
      const maxLtvW = snap.depositsUsd > 0 ? snap.borrowLimitUsd / snap.depositsUsd : 0;
      out.push({
        t: isoUtc(h),
        ltv,
        liqLtv: snap.liqLtv,
        ltvOverLiq: snap.liqLtv > 0 ? ltv / snap.liqLtv : null,
        depositsUsd: deposits,
        borrowsUsd: Math.max(0, debt),
        bfBorrowsUsd: bfDebt,
        borrowLimitUsd: deposits * maxLtvW,
        liqLimitUsd: deposits * snap.liqLtv,
        nvdaxAmount: nv,
        nvdaxUsd: nvUsd,
        nvdaxPriceUsed: px,
        src: "recon",
      });
    }
    return out;
  }

  // ---- 6. assemble loans ----
  const ownerOf = (o: string) => current.get(o)?.owner;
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
          ix: t.transactionName,
          token: t.liquidityToken,
          amount: num(t.liquidityTokenAmount),
          usd: num(t.liquidityUsdValue),
          priceUsed: num(t.liquidityTokenPrice),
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
    const keepHourly = peakBorrows >= HOURLY_SERIES_MIN_BORROW_USD;
    const strip = (p: Pt) => {
      const { ltvOverLiq: _r, nvdaxUsd: _u, ...rest } = p;
      return rest;
    };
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
      history: l.daily.map(strip),
      hourly: keepHourly ? Object.fromEntries(Object.entries(hourly).map(([k, v]) => [k, v.map(strip)])) : undefined,
      _txs: d.txs,
    };
  });

  // liquidation details from Kamino tx lists (merge with on-chain scan)
  for (const o of obligations) {
    for (const t of o._txs) {
      if (!/liquidat/i.test(t.transactionName) && !t.isLiquidationWithdrawal) continue;
      if (t.timestamp < NOV1 || t.timestamp >= DEC1) continue;
      const l: Liq = liquidations.get(t.transactionSignature) ?? {
        signature: t.transactionSignature,
        slot: 0,
        time: isoUtc(t.timestamp),
        obligation: o.obligation,
        market: o.market,
        liquidator: "",
        repayReserve: "",
        repaidAmount: null,
        collateralSeizedNvdax: null,
        maxRepayArg: 0,
        windows: windowTags(t.timestamp),
        source: "kamino obligation transactions",
      };
      if (t.liquidityTokenMint === NVDAX_MINT && (t.isLiquidationWithdrawal || /withdraw/i.test(t.transactionDisplayName))) {
        l.collateralSeizedUsd = num(t.liquidityUsdValue);
        l.collateralSeizedNvdax ??= num(t.liquidityTokenAmount);
      } else if (t.liquidityTokenMint !== NVDAX_MINT || !t.isLiquidationWithdrawal) {
        l.repaidUsd = num(t.liquidityUsdValue);
        l.repayToken = t.liquidityToken;
      }
      liquidations.set(t.transactionSignature, l);
    }
  }
  const liqList = [...liquidations.values()].filter((l) => Date.parse(l.time) >= NOV1 && Date.parse(l.time) < DEC1).sort((a, b) => a.time.localeCompare(b.time));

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
      nearestMiss: ranked.slice(0, 5).map((x) => ({
        obligation: x.o.obligation,
        market: x.o.market,
        ...x.s,
      })),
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
    `Obligation discovery covers current NVDAx holders (getProgramAccounts) plus every obligation that ran an NVDAx deposit/withdraw/liquidate instruction since 2026-11-01. An obligation that held NVDAx all of November and was closed with no NVDAx instruction is impossible (closing requires withdrawing), so the union is complete for November barring RPC gaps.`,
    `obligations[] lists only loans (NVDAx collateral and debt at the same daily snapshot in November): ${borrowers}. Hourly series are included only for loans with peak debt >= $${HOURLY_SERIES_MIN_BORROW_USD}; window stats cover all loans.`,
    "Liquidation search: every November tx touching an NVDAx reserve fee vault (the liquidation protocol fee always lands there) was fetched and decoded; plus liquidation entries in each loan's Kamino transaction history.",
    "Liquidation and flash-loan instructions run inside the same tx as the price refresh, so on-chain token deltas are per-tx; repaidUsd / collateralSeizedUsd come from Kamino's transaction API.",
  );

  const nonLoans = heldNov.length - borrowers;
  const out = {
    meta: {
      script: scriptPath(import.meta.url),
      generatedAt: isoUtc(Date.now()),
      method:
        "Markets: Kamino API reserves/metrics scan for the NVDAx mint. Obligations: RPC getProgramAccounts (klend, memcmp market + NVDAx reserve in deposit slots) for current holders, plus obligations found in decoded txs from getSignaturesForAddress on the NVDAx reserve supply vault and fee vault since 2026-11-01. History: Kamino v2 obligation metrics/history (daily Nov 1-Dec 1, hourly E2/E3 windows), E1 hourly reconstructed. Liquidations: decoded klend liquidate instructions in every November fee-vault tx, cross-checked with Kamino per-obligation transactions.",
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
    obligations: obligations
      .sort((a, b) => b.peak.borrowsUsd - a.peak.borrowsUsd)
      .map(({ _txs, ...o }) => o),
    liquidations: liqList,
    searchedWindows: EVENTS.map((e) => ({ event: e.id, from: isoUtc(e.searchFrom), to: isoUtc(e.searchTo) })).concat([
      { event: "NOV", from: isoUtc(NOV1), to: isoUtc(DEC1) },
    ]),
    scan: scanStats,
    jupiterLend: jupiter,
    notes,
  };
  writeOut("kamino-nvdax-loans.json", out);
  console.log(JSON.stringify(out.summary, null, 1));
  for (const w of windows) console.log(w.event, "liqs", w.liquidations, "nearest", JSON.stringify(w.nearestMiss[0] ?? null), JSON.stringify(w.freezeActionSummary));
}

await main();
