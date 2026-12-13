import Decimal from "decimal.js";
import { CoinGecko, type PublicTreasuryEntity } from "@unfreeze/coingecko";
import { CoinGeckoStream, subs, type WsTrade } from "@unfreeze/coingecko/ws";
import { ASSETS, KAMINO_MARKETS, TREASURY_COINS, type RecorderEnv } from "./config";
import { guardGrade, isIdleOracle } from "@unfreeze/engine";
import { insertMany, type Db } from "./db";
import { SolanaRpc } from "./rpc";
import { SHADOW_METHOD, computeShadow, gapPct, type TreasuryInput } from "./shadow";
import { floorMinute, inFreezeWindow } from "./schedule";
import { discoverAsset, perpRows, poolRows, tickerRows } from "./sources/coingecko";
import { fetchJupVaults, jupOraclePrice } from "./sources/jupiter";
import { decodeReserve, scopeChainPrice, fetchKaminoReserves, fetchObligations, fetchReservePricing, repriceObligation, type KaminoReserveMeta, type ReservePricing } from "./sources/kamino";
import { readJupiterLoans } from "./sources/jupiterLoans";
import { effectiveMultiplier, fetchMultipliers, type MintMultiplier } from "./sources/multipliers";
import type { AssetState, LoanRow, OracleRow, QuoteRow } from "./types";
import { TradeAggregator } from "./wsagg";

const DISCOVERY_EVERY_MS = 30 * 60_000;
const MULTIPLIER_EVERY_MS = 10 * 60_000;
const TREASURY_EVERY_MS = 5 * 60_000;
const KEY_EVERY_MS = 60 * 60_000;

export interface TickSummary {
  minute: string;
  mode: string;
  ms: number;
  cgCalls: number;
  rpcCalls: number;
  quotes: number;
  oracles: number;
  loans: number;
  shadows: number;
  errors: string[];
}

export class Recorder {
  readonly cg: CoinGecko;
  readonly rpc: SolanaRpc;
  readonly trades = new TradeAggregator();
  private stream: CoinGeckoStream | null = null;
  private assets = new Map<string, AssetState>();
  private aggregates: QuoteRow[] = [];
  private reserves: KaminoReserveMeta[] = [];
  private multipliers = new Map<string, MintMultiplier>();
  private treasury = new Map<string, PublicTreasuryEntity>();
  private coinAtCache = new Map<string, Decimal>();
  private lastDiscovery = 0;
  private lastMultipliers = 0;
  private lastTreasury = 0;
  private lastLoans = 0;
  private lastKey = 0;
  private wsPools = "";
  private lastJupLoans = 0;
  private jupLoansRunning = false;
  jupLoans: { at: string | null; loans: number; ms: number; errors: string[] } = { at: null, loans: 0, ms: 0, errors: [] };
  lastTick: TickSummary | null = null;
  wsState = "off";
  running = false;

  constructor(
    private readonly db: Db,
    private readonly env: RecorderEnv,
  ) {
    this.cg = new CoinGecko({ apiKey: env.coingeckoKey, ratePerMinute: env.ratePerMinute });
    this.rpc = new SolanaRpc(env.rpcUrl);
  }

  mintToAsset(): Map<string, string> {
    const m = new Map<string, string>();
    for (const a of this.assets.values()) for (const t of a.solanaTokens) m.set(t.mint, a.asset);
    for (const c of ASSETS) for (const x of c.extraMints ?? []) m.set(x.mint, c.asset);
    return m;
  }

  private multiplierOf = (mint: string): number | null => {
    const m = this.multipliers.get(mint);
    return m ? effectiveMultiplier(m, new Date()) : null;
  };

  // ---------------- refreshers ----------------

  async discover(errors: string[]): Promise<void> {
    const aggregates: QuoteRow[] = [];
    await Promise.all(
      ASSETS.map(async (cfg) => {
        try {
          const { state, aggregate } = await discoverAsset(this.cg, cfg);
          this.assets.set(cfg.asset, state);
          if (aggregate) aggregates.push(aggregate);
        } catch (e) {
          errors.push(`discover ${cfg.asset}: ${msg(e)}`);
        }
      }),
    );
    this.aggregates = aggregates;
    try {
      this.reserves = await fetchKaminoReserves();
    } catch (e) {
      errors.push(`kamino reserves: ${msg(e)}`);
    }
    const rows = [...this.assets.values()].map((a) => [
      a.asset, a.rwaId, a.name, a.kind, a.treasuryEntity, a.treasuryCoin, JSON.stringify(a.solanaTokens), JSON.stringify(a.pools), new Date(),
    ]);
    if (rows.length) {
      await insertMany(this.db, "assets", ["asset", "rwa_id", "name", "kind", "treasury_entity", "treasury_coin", "solana_tokens", "pools", "updated_at"], rows,
        "on conflict (asset) do update set rwa_id=excluded.rwa_id, name=excluded.name, kind=excluded.kind, treasury_entity=excluded.treasury_entity, treasury_coin=excluded.treasury_coin, solana_tokens=excluded.solana_tokens, pools=excluded.pools, updated_at=excluded.updated_at");
    }
    this.lastDiscovery = Date.now();
    this.ensureStream();
  }

  private wsDay = "";
  private wsDayMessages = 0;

  /**
   * OnchainTrade bills 0.1 credit a message and busy xStocks pools send ~900 a minute together, so
   * stream only the deepest pool per asset and stop for the rest of the UTC day at WS_DAILY_MSG_CAP.
   */
  private ensureStream(): void {
    if (!this.env.enableWs) return;
    const day = new Date().toISOString().slice(0, 10);
    if (day !== this.wsDay) {
      this.wsDay = day;
      this.wsDayMessages = 0;
      if (this.wsState.startsWith("paused")) this.wsPools = "";
    }
    if (this.wsDayMessages >= this.env.wsDailyMsgCap) return;
    const pools = [...this.assets.values()]
      .map((a) => [...a.pools].sort((x, y) => (y.reserveUsd ?? 0) - (x.reserveUsd ?? 0))[0])
      .filter((p): p is NonNullable<typeof p> => !!p && (p.reserveUsd ?? 0) >= this.env.wsMinReserveUsd)
      .map((p) => p.pool)
      .sort();
    const key = pools.join(",");
    if (key === this.wsPools || pools.length === 0) return;
    this.wsPools = key;
    this.stream?.stop();
    this.stream = new CoinGeckoStream({
      apiKey: this.env.coingeckoKey,
      subscriptions: [subs.trades("solana", pools)],
      onEvent: (e) => {
        if ("c" in e && e.c === "G2") this.trades.add(e as WsTrade);
        if (++this.wsDayMessages >= this.env.wsDailyMsgCap) {
          this.stream?.stop();
          this.wsState = "paused:daily-cap";
        }
      },
      onStatus: (st) => {
        if (!this.wsState.startsWith("paused")) this.wsState = `${st.state}${st.detail ? `:${st.detail}` : ""}`;
      },
    });
    this.stream.start();
  }

  async refreshMultipliers(minute: Date, errors: string[]): Promise<void> {
    const mints = [...this.mintToAsset().keys()];
    if (mints.length === 0) return;
    try {
      const list = await fetchMultipliers(this.rpc, mints);
      const owner = this.mintToAsset();
      for (const m of list) this.multipliers.set(m.mint, m);
      await insertMany(this.db, "mint_multipliers", ["minute", "mint", "asset", "multiplier", "new_multiplier", "new_multiplier_effective_at"],
        list.map((m) => [minute, m.mint, owner.get(m.mint) ?? null, m.multiplier, m.newMultiplier, m.newMultiplierEffectiveAt]), "on conflict do nothing");
      this.lastMultipliers = Date.now();
    } catch (e) {
      errors.push(`multipliers: ${msg(e)}`);
    }
  }

  async refreshTreasury(errors: string[]): Promise<void> {
    await Promise.all(
      ASSETS.filter((a) => a.treasuryEntity).map(async (a) => {
        try {
          this.treasury.set(a.asset, await this.cg.publicTreasury(a.treasuryEntity!));
        } catch (e) {
          errors.push(`treasury ${a.asset}: ${msg(e)}`);
        }
      }),
    );
    this.lastTreasury = Date.now();
  }

  private async coinAt(coin: string, at: Date): Promise<Decimal | null> {
    const hour = Math.floor(at.getTime() / 3_600_000);
    const key = `${coin}:${hour}`;
    const hit = this.coinAtCache.get(key);
    if (hit) return hit;
    const t = Math.floor(at.getTime() / 1000);
    const res = await this.cg.coinMarketChartRange(coin, { from: t - 3600, to: t + 3600 });
    let best: [number, number] | null = null;
    for (const p of res.prices) if (!best || Math.abs(p[0] - at.getTime()) < Math.abs(best[0] - at.getTime())) best = p;
    if (!best) return null;
    const d = new Decimal(best[1]);
    this.coinAtCache.set(key, d);
    return d;
  }

  // ---------------- tick ----------------

  mode(now: Date, remaining: number | null): "freeze" | "off-hours" {
    if (remaining !== null && remaining < this.env.creditFloor) return "off-hours";
    return inFreezeWindow(now) ? "freeze" : "off-hours";
  }

  async tick(now = new Date(), modeLabel = "freeze"): Promise<TickSummary> {
    const started = Date.now();
    const minute = floorMinute(now);
    const errors: string[] = [];
    const cg0 = this.cg.http.stats.total;
    const rpc0 = this.rpc.calls;

    const ins = await this.db.query<{ id: string }>(
      "insert into ticks (minute, started_at, mode) values ($1, now(), $2) on conflict (minute) do nothing returning id",
      [minute, modeLabel],
    );
    if (ins.rows.length === 0) {
      return { minute: minute.toISOString(), mode: "skipped", ms: 0, cgCalls: 0, rpcCalls: 0, quotes: 0, oracles: 0, loans: 0, shadows: 0, errors: ["minute already recorded"] };
    }
    const tickId = ins.rows[0]!.id;

    if (Date.now() - this.lastDiscovery > DISCOVERY_EVERY_MS || this.assets.size === 0) await this.discover(errors);
    const aggregates = this.lastDiscovery >= started ? this.aggregates : [];
    this.ensureStream();
    const tasks: Promise<unknown>[] = [];
    if (Date.now() - this.lastMultipliers > MULTIPLIER_EVERY_MS) tasks.push(this.refreshMultipliers(minute, errors));
    if (Date.now() - this.lastTreasury > TREASURY_EVERY_MS) tasks.push(this.refreshTreasury(errors));
    if (Date.now() - this.lastKey > KEY_EVERY_MS) tasks.push(this.recordKeyUsage(errors));
    await Promise.all(tasks);

    const assets = [...this.assets.values()];
    const quotes: QuoteRow[] = [...aggregates];
    const oracles: OracleRow[] = [];
    let loans: LoanRow[] = [];

    const cgWork = async () => {
      await Promise.all(
        assets.flatMap((a) => [
          this.cg.rwaTickers(a.rwaId, { depth: true }).then(
            (r) => quotes.push(...tickerRows(a, r.tickers, this.multiplierOf)),
            (e) => errors.push(`tickers ${a.asset}: ${msg(e)}`),
          ),
          this.cg.derivatives({ rwaIds: [a.rwaId] }).then(
            (r) => quotes.push(...perpRows(a.asset, r.filter((p) => !p.rwa_id || p.rwa_id === a.rwaId))),
            (e) => errors.push(`perps ${a.asset}: ${msg(e)}`),
          ),
        ]),
      );
    };

    const poolWork = async () => {
      const refs = new Map<string, { asset: string; mint: string }>();
      // Pools under the shadow's $25k reserve floor never count, so they are not polled (saves ~10 calls a minute).
      for (const a of assets) for (const p of a.pools) if ((p.reserveUsd ?? 0) >= this.env.poolMinReserveUsd) refs.set(p.pool, { asset: a.asset, mint: p.mint });
      const all = [...refs.keys()];
      for (let i = 0; i < all.length; i += 30) {
        try {
          const r = await this.cg.poolsMulti("solana", all.slice(i, i + 30));
          quotes.push(...poolRows(r.data, refs, this.multiplierOf, (p) => this.trades.lastTradeAt(p)));
        } catch (e) {
          errors.push(`pools: ${msg(e)}`);
        }
      }
      const owner = this.mintToAsset();
      const mints = [...owner.keys()].slice(0, 100);
      try {
        const r = await this.cg.onchainTokenPrice("solana", mints);
        const at = r.data.attributes;
        for (const mint of mints) {
          const price = at.token_prices[mint] ?? at.token_prices[mint.toLowerCase()];
          if (price == null) continue;
          const lt = at.last_trade_timestamp?.[mint];
          quotes.push({
            asset: owner.get(mint)!, source: "token_price", venue: "geckoterminal", instrument: mint, coinId: mint,
            priceUsd: Number(price), multiplier: this.multiplierOf(mint), weightBasis: "total_reserve_usd",
            weightUsd: numOrNull(at.total_reserve_in_usd?.[mint]), volume24hUsd: numOrNull(at.h24_volume_usd?.[mint]),
            observedAt: lt ? new Date(lt * 1000) : null, stale: false, anomaly: false, extra: null,
          });
        }
      } catch (e) {
        errors.push(`token_price: ${msg(e)}`);
      }
      try {
        const coins = await this.cg.simplePrice(TREASURY_COINS);
        for (const a of ASSETS.filter((x) => x.treasuryCoin)) {
          const c = coins[a.treasuryCoin!];
          if (!c) continue;
          quotes.push({
            asset: a.asset, source: "coin", venue: "coingecko", instrument: a.treasuryCoin!, coinId: a.treasuryCoin!,
            priceUsd: c.usd ?? null, multiplier: null, weightBasis: null, weightUsd: null, volume24hUsd: null,
            observedAt: c.last_updated_at ? new Date(c.last_updated_at * 1000) : null, stale: false, anomaly: false, extra: null,
          });
        }
      } catch (e) {
        errors.push(`simple_price: ${msg(e)}`);
      }
      for (const [asset, t] of this.treasury) {
        const h = t.holdings[0];
        quotes.push({
          asset, source: "treasury", venue: "coingecko", instrument: t.id, coinId: h?.coin_id ?? null,
          priceUsd: t.total_asset_value_per_share_usd, multiplier: null, weightBasis: null, weightUsd: null, volume24hUsd: null,
          observedAt: null, stale: false, anomaly: false,
          extra: { m_nav: t.m_nav, amount_per_share: h?.amount_per_share ?? null, amount: h?.amount ?? null, holdings: t.holdings.map((x) => ({ coin_id: x.coin_id, amount_per_share: x.amount_per_share })) },
        });
      }
    };

    const kaminoWork = async () => {
      const owner = this.mintToAsset();
      const stock = this.reserves.filter((r) => owner.has(r.mint));
      if (stock.length === 0) return;
      try {
        const { slot, accounts } = await this.rpc.getMultipleAccounts(stock.map((r) => r.reserve));
        const decoded = accounts.map((buf) => (buf ? decodeReserve(buf) : null));
        // Price from the reserve's Scope feed, as a liquidation would refresh it; the reserve's cached
        // price is kept as the fallback and in extra.
        const feeds = [...new Set(decoded.flatMap((d) => (d && d.scopeChain.length ? [d.scopeFeed] : [])))];
        const scope = new Map<string, Buffer>();
        if (feeds.length) {
          try {
            const r = await this.rpc.getMultipleAccounts(feeds);
            feeds.forEach((f, i) => { const b = r.accounts[i]; if (b) scope.set(f, b); });
          } catch (e) {
            errors.push(`kamino scope: ${msg(e)}`);
          }
        }
        stock.forEach((r, i) => {
          const d = decoded[i];
          if (!d) return;
          const sbuf = scope.get(d.scopeFeed);
          const sp = sbuf ? scopeChainPrice(sbuf, d.scopeChain) : null;
          const ts = sp ? sp.updatedTs : d.marketPriceUpdatedTs;
          oracles.push({
            protocol: "kamino", market: r.market, account: r.reserve, asset: owner.get(r.mint) ?? null, mint: r.mint, symbol: r.symbol,
            price: sp?.price ?? d.marketPrice, oracleUpdatedAt: ts ? new Date(ts * 1000) : null,
            slot: Number(d.lastUpdateSlot),
            extra: {
              market_name: r.marketName, read_slot: slot, stale: d.stale, price_status: d.priceStatus, borrowed_amount: d.borrowedAmount,
              available_amount: d.availableAmount.toString(), decimals: d.mintDecimals, max_ltv: r.maxLtv,
              price_source: sp ? "scope" : "reserve_cache", scope_feed: d.scopeFeed, scope_chain: d.scopeChain,
              reserve_cached_price: d.marketPrice, reserve_cached_at: d.marketPriceUpdatedTs ? new Date(d.marketPriceUpdatedTs * 1000) : null,
            },
          });
        });
      } catch (e) {
        errors.push(`kamino oracle: ${msg(e)}`);
      }
    };

    const jupWork = async () => {
      const owner = this.mintToAsset();
      try {
        const vaults = await fetchJupVaults();
        for (const v of vaults) {
          const asset = owner.get(v.supplyToken.address);
          if (!asset) continue;
          oracles.push({
            protocol: "jupiter", market: "jupiter-lend", account: v.address, asset, mint: v.supplyToken.address, symbol: v.supplyToken.symbol,
            price: jupOraclePrice(v), oracleUpdatedAt: v.oracleTimestamp ? new Date(v.oracleTimestamp) : null, slot: null,
            extra: {
              vault_id: v.id, oracle: v.oracle, borrow_token: v.borrowToken.symbol, price_operate: jupOraclePrice(v, "oraclePriceOperate"),
              price_liquidate: jupOraclePrice(v, "oraclePriceLiquidate"), oracle_sources: v.oracleSources, supply_token_price: v.supplyToken.price,
              collateral_factor: v.collateralFactor, liquidation_threshold: v.liquidationThreshold, liquidation_max_limit: v.liquidationMaxLimit,
              liquidation_penalty: v.liquidationPenalty, total_positions: v.totalPositions, total_borrow: v.totalBorrow, total_supply: v.totalSupply,
              scaled_ui: v.supplyToken.scaledUiConfig ?? null,
            },
          });
        }
      } catch (e) {
        errors.push(`jupiter vaults: ${msg(e)}`);
      }
    };

    const loansDue = Date.now() - this.lastLoans >= this.env.loansEveryMin * 60_000 - 5_000;
    const loanWork = async () => {
      if (!loansDue) return;
      loans = await this.readKaminoLoans(errors);
      this.lastLoans = Date.now();
    };

    await Promise.all([cgWork(), poolWork(), kaminoWork(), jupWork(), loanWork()]);

    // ---- write ----
    const client = await this.db.connect();
    let shadows = 0;
    try {
      await client.query("begin");
      await insertMany(client, "quotes",
        ["tick_id", "minute", "asset", "source", "venue", "instrument", "coin_id", "price_usd", "multiplier", "weight_basis", "weight_usd", "volume_24h_usd", "observed_at", "stale", "anomaly", "extra"],
        quotes.map((q) => [tickId, minute, q.asset, q.source, q.venue, q.instrument, q.coinId, finite(q.priceUsd), finite(q.multiplier), q.weightBasis, finite(q.weightUsd), finite(q.volume24hUsd), q.observedAt, q.stale, q.anomaly, q.extra ? JSON.stringify(q.extra) : null]));
      await insertMany(client, "oracle_prices",
        ["tick_id", "minute", "protocol", "market", "account", "asset", "mint", "symbol", "price", "oracle_updated_at", "slot", "extra"],
        oracles.map((o) => [tickId, minute, o.protocol, o.market, o.account, o.asset, o.mint, o.symbol, o.price, o.oracleUpdatedAt, o.slot, JSON.stringify(o.extra)]));
      if (loans.length) {
        await insertMany(client, "loans",
          ["tick_id", "minute", "protocol", "market", "account", "owner", "collateral", "debt", "deposited_value_usd", "debt_value_usd", "bf_adjusted_debt_usd", "allowed_borrow_usd", "liquidation_borrow_usd", "last_update_slot", "extra"],
          loans.map((l) => [tickId, minute, l.protocol, l.market, l.account, l.owner, JSON.stringify(l.collateral), JSON.stringify(l.debt), l.depositedValueUsd, l.debtValueUsd, l.bfAdjustedDebtUsd, l.allowedBorrowUsd, l.liquidationBorrowUsd, l.lastUpdateSlot, l.extra ? JSON.stringify(l.extra) : null]));
      }
      const buckets = this.trades.drain();
      if (buckets.size) {
        const poolAsset = new Map<string, string>();
        for (const a of assets) for (const p of a.pools) poolAsset.set(p.pool, a.asset);
        await insertMany(client, "ws_trades_minute", ["minute", "pool", "asset", "trades", "volume_usd", "vwap_usd", "last_price_usd", "last_trade_at"],
          [...buckets].map(([pool, b]) => [minute, pool, poolAsset.get(pool) ?? null, b.trades, b.volume, b.volume > 0 ? b.pv / b.volume : null, b.lastPrice, b.lastAt ? new Date(b.lastAt) : null]),
          "on conflict (minute, pool) do update set trades = ws_trades_minute.trades + excluded.trades, volume_usd = ws_trades_minute.volume_usd + excluded.volume_usd, last_price_usd = excluded.last_price_usd, last_trade_at = excluded.last_trade_at");
      }
      const shadowRows = await this.shadowRows(minute, quotes, oracles, now, errors);
      shadows = shadowRows.length;
      await insertMany(client, "shadow_prices", ["minute", "asset", "method", "price", "band_low", "band_high", "grade", "sources", "oracle_price", "oracle_protocol", "gap_pct", "detail"], shadowRows, "on conflict do nothing");
      await client.query(
        "update ticks set finished_at = now(), cg_calls = $2, rpc_calls = $3, quotes = $4, oracles = $5, loans = $6, errors = $7 where id = $1",
        [tickId, this.cg.http.stats.total - cg0, this.rpc.calls - rpc0, quotes.length, oracles.length, loans.length, JSON.stringify(errors)],
      );
      await client.query("commit");
    } catch (e) {
      await client.query("rollback");
      await this.db.query("update ticks set finished_at = now(), errors = $2 where id = $1", [tickId, JSON.stringify([...errors, `write: ${msg(e)}`])]);
      throw e;
    } finally {
      client.release();
    }

    this.maybeJupiterLoans(BigInt(tickId), minute);

    const summary: TickSummary = {
      minute: minute.toISOString(), mode: modeLabel, ms: Date.now() - started, cgCalls: this.cg.http.stats.total - cg0, rpcCalls: this.rpc.calls - rpc0,
      quotes: quotes.length, oracles: oracles.length, loans: loans.length, shadows, errors,
    };
    this.lastTick = summary;
    return summary;
  }

  private async shadowRows(minute: Date, quotes: QuoteRow[], oracles: OracleRow[], now: Date, errors: string[]): Promise<unknown[][]> {
    const rows: unknown[][] = [];
    for (const cfg of ASSETS) {
      const aq = quotes.filter((q) => q.asset === cfg.asset);
      // Reference oracle: the Kamino reserve with the most borrowed against it, else Jupiter.
      // An oracle untouched for a week is an idle reserve's snapshot, not a freeze: never a reference.
      const nowSec = Math.floor(now.getTime() / 1000);
      const ao = oracles.filter(
        (o) => o.asset === cfg.asset && o.price !== null &&
          !isIdleOracle(o.oracleUpdatedAt ? Math.floor(o.oracleUpdatedAt.getTime() / 1000) : null, nowSec),
      );
      const oracle = ao.find((o) => o.protocol === "kamino" && o.market === KAMINO_MARKETS[0]!.market) ?? ao.find((o) => o.protocol === "kamino") ?? ao[0] ?? null;
      // Lending oracles price the raw token (STRCx Kamino 102.48 vs perps 92.9 x 1.114), so divide by
      // the mint's Scaled UI multiplier to compare per share.
      const oracleRaw = oracle?.price ? new Decimal(oracle.price) : null;
      const oracleMult = oracle ? (this.multiplierOf(oracle.mint) ?? 1) : 1;
      const oraclePrice = oracleRaw ? oracleRaw.div(oracleMult) : null;
      let treasury: TreasuryInput | null = null;
      if (cfg.treasuryCoin && oraclePrice && oracle?.oracleUpdatedAt) {
        const t = this.treasury.get(cfg.asset);
        const aps = t?.holdings.find((h) => h.coin_id === cfg.treasuryCoin)?.amount_per_share;
        const coinNow = aq.find((q) => q.source === "coin")?.priceUsd;
        if (aps && coinNow) {
          try {
            const coinAtFreeze = await this.coinAt(cfg.treasuryCoin, oracle.oracleUpdatedAt);
            if (coinAtFreeze) treasury = { oraclePrice, amountPerShare: new Decimal(aps), coinNow: new Decimal(coinNow), coinAtFreeze };
          } catch (e) {
            errors.push(`coin_at ${cfg.asset}: ${msg(e)}`);
          }
        }
      }
      const s = computeShadow(aq, now, treasury);
      const gap = gapPct(s.price, oraclePrice);
      const grade = s.grade ? guardGrade(s.grade, gap ? gap.div(100).toNumber() : null, s.sources) : null;
      rows.push([
        minute, cfg.asset, SHADOW_METHOD, s.price?.toString() ?? null, s.bandLow?.toString() ?? null, s.bandHigh?.toString() ?? null, grade, s.sources,
        oraclePrice?.toString() ?? null, oracle ? `${oracle.protocol}:${oracle.market}` : null, gap?.toFixed(6) ?? null,
        JSON.stringify({
          unit: "per_share", oracle_raw: oracleRaw?.toString() ?? null, oracle_multiplier: oracleMult, total_weight_usd: s.totalWeightUsd.toString(), treasury_model: s.usedTreasuryModel,
          treasury: treasury ? { amount_per_share: treasury.amountPerShare.toString(), coin_now: treasury.coinNow.toString(), coin_at_freeze: treasury.coinAtFreeze.toString() } : null,
          oracle_updated_at: oracle?.oracleUpdatedAt ?? null, dropped: s.dropped, used: s.used,
        }),
      ]);
    }
    return rows;
  }

  private async readKaminoLoans(errors: string[]): Promise<LoanRow[]> {
    const out: LoanRow[] = [];
    const byReserve = new Map(this.reserves.map((r) => [r.reserve, r]));
    const owner = this.mintToAsset();
    for (const m of KAMINO_MARKETS) {
      try {
        const obs = (await fetchObligations(this.rpc, m.market)).filter((o) => o.borrows.length > 0 && o.deposits.length > 0);
        const used = [...new Set(obs.flatMap((o) => [...o.deposits.map((d) => d.reserve), ...o.borrows.map((b) => b.reserve)]))];
        const pricing = await fetchReservePricing(this.rpc, used, errors).catch((e) => {
          errors.push(`kamino loan reserves ${m.name}: ${msg(e)}`);
          return new Map<string, ReservePricing>();
        });
        for (const o of obs) {
          // Stored obligation values are as of its last refresh; revalue at today's reserve state.
          const now = repriceObligation(o, pricing);
          out.push({
            protocol: "kamino", market: m.market, account: o.obligation, owner: o.owner,
            collateral: o.deposits.map((d, i) => {
              const r = byReserve.get(d.reserve);
              return { reserve: d.reserve, symbol: r?.symbol ?? null, mint: r?.mint ?? null, asset: r ? (owner.get(r.mint) ?? null) : null, deposited_ctokens: d.depositedAmount, market_value_usd: now?.deposits[i] ?? d.marketValueUsd, stored_market_value_usd: d.marketValueUsd };
            }),
            debt: o.borrows.map((b, i) => {
              const r = byReserve.get(b.reserve);
              const v = now?.borrows[i];
              return { reserve: b.reserve, symbol: r?.symbol ?? null, mint: r?.mint ?? null, borrowed_amount: b.borrowedAmount, market_value_usd: v?.marketValueUsd ?? b.marketValueUsd, bf_adjusted_usd: v?.bfAdjustedValueUsd ?? b.bfAdjustedValueUsd, stored_market_value_usd: b.marketValueUsd };
            }),
            depositedValueUsd: now?.depositedValueUsd ?? o.depositedValueUsd, debtValueUsd: now?.debtValueUsd ?? o.borrowedAssetsValueUsd,
            bfAdjustedDebtUsd: now?.bfAdjustedDebtUsd ?? o.bfAdjustedDebtUsd, allowedBorrowUsd: now?.allowedBorrowUsd ?? o.allowedBorrowUsd,
            liquidationBorrowUsd: now?.liquidationBorrowUsd ?? o.unhealthyBorrowUsd, lastUpdateSlot: Number(o.lastUpdateSlot),
            extra: {
              market_name: m.name, values: now ? "repriced" : "stored",
              stored: { deposited_value_usd: o.depositedValueUsd, debt_value_usd: o.borrowedAssetsValueUsd, allowed_borrow_usd: o.allowedBorrowUsd, liquidation_borrow_usd: o.unhealthyBorrowUsd },
            },
          });
        }
      } catch (e) {
        errors.push(`kamino loans ${m.name}: ${msg(e)}`);
      }
    }
    return out;
  }

  /** Jupiter vault reads take minutes on a public RPC, so they run beside the minute ticks. */
  private maybeJupiterLoans(tickId: bigint, minute: Date): void {
    if (this.jupLoansRunning || Date.now() - this.lastJupLoans < this.env.jupLoansEveryMin * 60_000) return;
    this.jupLoansRunning = true;
    this.lastJupLoans = Date.now();
    const started = Date.now();
    const errors: string[] = [];
    void (async () => {
      try {
        const loans = await readJupiterLoans(this.env.rpcUrl, errors);
        if (loans.length) {
          await insertMany(this.db, "loans",
            ["tick_id", "minute", "protocol", "market", "account", "owner", "collateral", "debt", "deposited_value_usd", "debt_value_usd", "bf_adjusted_debt_usd", "allowed_borrow_usd", "liquidation_borrow_usd", "last_update_slot", "extra"],
            loans.map((l) => [tickId.toString(), minute, l.protocol, l.market, l.account, l.owner, JSON.stringify(l.collateral), JSON.stringify(l.debt), l.depositedValueUsd, l.debtValueUsd, l.bfAdjustedDebtUsd, l.allowedBorrowUsd, l.liquidationBorrowUsd, l.lastUpdateSlot, l.extra ? JSON.stringify(l.extra) : null]));
        }
        this.jupLoans = { at: minute.toISOString(), loans: loans.length, ms: Date.now() - started, errors };
      } catch (e) {
        this.jupLoans = { at: minute.toISOString(), loans: 0, ms: Date.now() - started, errors: [...errors, msg(e)] };
      } finally {
        this.jupLoansRunning = false;
        console.log(JSON.stringify({ at: new Date().toISOString(), jupiterLoans: this.jupLoans }));
      }
    })();
  }

  private async recordKeyUsage(errors: string[]): Promise<void> {
    try {
      const k = await this.cg.key();
      this.remaining = k.current_remaining_monthly_calls;
      await this.db.query("insert into api_usage (at, monthly_credit, used, remaining) values (now(), $1, $2, $3) on conflict do nothing", [
        k.monthly_call_credit, k.current_total_monthly_calls, k.current_remaining_monthly_calls,
      ]);
      this.lastKey = Date.now();
    } catch (e) {
      errors.push(`key: ${msg(e)}`);
    }
  }

  remaining: number | null = null;

  status(): Record<string, unknown> {
    return {
      assets: [...this.assets.values()].map((a) => ({ asset: a.asset, mints: a.solanaTokens.length, pools: a.pools.length })),
      kaminoReserves: this.reserves.length,
      multipliers: this.multipliers.size,
      ws: { state: this.wsState, messagesToday: this.wsDayMessages, dailyCap: this.env.wsDailyMsgCap, trades: this.trades.total, pools: this.wsPools ? this.wsPools.split(",").length : 0 },
      coingecko: { calls: this.cg.http.stats.total, failed: this.cg.http.stats.failed, retries: this.cg.http.stats.retries, inLastMinute: this.cg.http.inWindow(), remainingMonthly: this.remaining },
      rpcCalls: this.rpc.calls,
      jupiterLoans: { ...this.jupLoans, running: this.jupLoansRunning },
      lastTick: this.lastTick,
    };
  }

  stop(): void {
    this.stream?.stop();
  }
}

function msg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
function finite(v: number | null): number | null {
  return v !== null && Number.isFinite(v) ? v : null;
}
