import { describe, expect, it } from "vitest";
import {
  mapCandles,
  mapHolders,
  mapNews,
  mapPools,
  mapRwa,
  mapTokenInfo,
  mapTrades,
  mapTreasury,
  num,
  summarizePerps,
} from "../src/views";
import type { DerivativeTicker, OnchainPool, OnchainTrade, RwaDetail } from "../src/types";

const TSLAX = "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

describe("num", () => {
  it("parses numbers and numeric strings, nulls the rest", () => {
    expect(num(1.5)).toBe(1.5);
    expect(num("353.72")).toBe(353.72);
    expect(num(null)).toBeNull();
    expect(num("")).toBeNull();
    expect(num("abc")).toBeNull();
    expect(num(Number.NaN)).toBeNull();
  });
});

describe("mapRwa", () => {
  const rwa: RwaDetail = {
    id: "tesla",
    symbol: "tsla",
    name: "Tesla",
    asset_type: "stock",
    image: { small: "s.png", large: "l.png" },
    tokens: [
      {
        id: "tesla-ondo",
        symbol: "tslaon",
        name: "Tesla (Ondo)",
        platforms: { ethereum: "0x1", solana: "Ke..ondo" },
        issuer_details: { id: "ondo", name: "Ondo Finance" },
      },
      {
        id: "tesla-b",
        symbol: "tslab",
        name: "Tesla (bStocks)",
        platforms: { "binance-smart-chain": "0x2" },
      },
      {
        id: "tesla-xstock",
        symbol: "tslax",
        name: "Tesla xStock",
        platforms: { solana: TSLAX, ethereum: "0x3" },
        issuer_details: { id: "xstocks-ecosystem", name: "xStocks" },
        perps_market_data: { volume_24h: 509531.8, open_interest_24h: 1624547.2 },
      },
    ],
    tokenized_market_data: {
      current_price: 352.69,
      market_cap: 117255632,
      total_volume: 9030755,
      high_24h: 353.2,
      low_24h: 350.3,
      price_change_percentage_24h: 0.42,
      price_change_percentage_7d_in_currency: -13.7,
      last_updated: "2026-12-13T06:11:40Z",
    },
    perps_market_data: { volume_24h: 382208960.7, open_interest_24h: 225505883.6 },
  };

  it("puts the collateral wrapper first and keeps issuer and chains", () => {
    const s = mapRwa(rwa, TSLAX);
    expect(s.tokens[0]).toMatchObject({
      coinId: "tesla-xstock",
      symbol: "TSLAx",
      issuer: "xStocks",
      collateral: true,
      solanaMint: TSLAX,
    });
    expect(s.tokens[1]!.solanaMint).toBe("Ke..ondo");
    expect(s.tokens[2]!.solanaMint).toBeNull();
    expect(s.tokens[0]!.chains).toEqual(["solana", "ethereum"]);
  });

  it("reads the aggregate and perps market data", () => {
    const s = mapRwa(rwa, TSLAX);
    expect(s).toMatchObject({
      image: "l.png",
      price: 352.69,
      change7d: -13.7,
      perpsOpenInterest: 225505883.6,
      change30d: null,
    });
  });
});

describe("summarizePerps", () => {
  const row = (
    market: string,
    price: string,
    oi: number,
    funding: number,
    basis: number,
    extra: Partial<DerivativeTicker> = {},
  ): DerivativeTicker => ({
    market,
    symbol: "TSLAUSDT",
    index_id: "TSLA",
    coin_id: null,
    price,
    price_percentage_change_24h: 0.4,
    contract_type: "perpetual",
    index: 353.2,
    basis,
    spread: 0.01,
    funding_rate: funding,
    open_interest: oi,
    volume_24h: 1000,
    last_traded_at: 1797142240,
    expired_at: null,
    ...extra,
  });

  it("weights funding, basis and price by open interest and sorts by it", () => {
    const s = summarizePerps([
      row("A", "350", 100, 0.01, -0.1),
      row("B", "354", 300, 0.03, 0.1),
      row("C", "1", 0, 9, 9),
    ]);
    expect(s.rows.map((r) => r.venue)).toEqual(["B", "A", "C"]);
    expect(s.openInterest).toBe(400);
    expect(s.fundingRate).toBeCloseTo(0.025, 10);
    expect(s.basis).toBeCloseTo(0.05, 10);
    expect(s.price).toBeCloseTo(353, 10);
    expect(s.volume24h).toBe(3000);
  });

  it("drops dated futures and expired contracts", () => {
    const s = summarizePerps([
      row("A", "350", 100, 0, 0, { contract_type: "futures" }),
      row("B", "350", 100, 0, 0, { expired_at: 1 }),
    ]);
    expect(s.venues).toBe(0);
    expect(s.fundingRate).toBeNull();
    expect(s.price).toBeNull();
  });
});

describe("mapPools", () => {
  const pool = (address: string, reserve: string | null): OnchainPool => ({
    id: `solana_${address}`,
    type: "pool",
    attributes: {
      address,
      name: "TSLAx / USDC",
      base_token_price_usd: "353.72",
      quote_token_price_usd: "1.0",
      reserve_in_usd: reserve,
      pool_created_at: "2026-02-11T11:43:11Z",
      price_change_percentage: { h24: "0.36" },
      transactions: { h24: { buys: 4487, sells: 4224 } },
      volume_usd: { h24: "430370.79" },
    },
    relationships: {
      dex: { data: { id: "raydium-clmm", type: "dex" } },
      base_token: { data: { id: `solana_${TSLAX}`, type: "token" } },
      quote_token: { data: { id: `solana_${USDC}`, type: "token" } },
    },
  });

  it("sorts by reserve and parses strings", () => {
    const out = mapPools([pool("small", "10"), pool("big", "1917033.1"), pool("none", null)]);
    expect(out.map((p) => p.address)).toEqual(["big", "small", "none"]);
    expect(out[0]).toMatchObject({
      dex: "raydium-clmm",
      priceUsd: 353.72,
      reserveUsd: 1917033.1,
      volume24h: 430370.79,
      change24h: 0.36,
      buys24h: 4487,
      sells24h: 4224,
      baseMint: TSLAX,
      quoteMint: USDC,
    });
    expect(out[2]!.reserveUsd).toBeNull();
  });
});

describe("mapCandles", () => {
  it("orders oldest first and drops bad rows", () => {
    const out = mapCandles({
      data: {
        id: "x",
        type: "ohlcv",
        attributes: {
          ohlcv_list: [
            [200, 2, 3, 1, 2.5, 10],
            [100, 1, 2, 0.5, 1.5, 5],
            [300, Number.NaN, 1, 1, 1, 1],
          ],
        },
      },
    });
    expect(out.map((c) => c.t)).toEqual([100, 200]);
    expect(out[1]).toEqual({ t: 200, o: 2, h: 3, l: 1, c: 2.5, v: 10 });
  });
});

describe("mapTrades", () => {
  const trade = (id: string, at: string, sell: boolean, anomalous = false): OnchainTrade => ({
    id,
    type: "trade",
    attributes: {
      pool_address: "pool",
      pool_dex: "orca",
      block_number: 1,
      tx_hash: `tx${id}`,
      tx_from_address: "w",
      from_token_address: sell ? TSLAX : USDC,
      to_token_address: sell ? USDC : TSLAX,
      from_token_amount: sell ? "0.5" : "176",
      to_token_amount: sell ? "176" : "0.5",
      price_from_in_usd: sell ? "352" : "1.0",
      price_to_in_usd: sell ? "1.0" : "352",
      block_timestamp: at,
      kind: sell ? "sell" : "buy",
      volume_in_usd: "176",
      is_anomalous: anomalous,
    },
  });

  it("takes the stock side's price and amount, newest first, without anomalies", () => {
    const out = mapTrades(
      [
        trade("1", "2026-12-13T06:00:00Z", true),
        trade("2", "2026-12-13T06:05:00Z", false),
        trade("3", "2026-12-13T06:06:00Z", false, true),
      ],
      TSLAX,
    );
    expect(out.map((t) => t.id)).toEqual(["2", "1"]);
    expect(out[0]).toMatchObject({
      kind: "buy",
      priceUsd: 352,
      amount: 0.5,
      volumeUsd: 176,
      dex: "orca",
      tx: "tx2",
    });
    expect(out[1]).toMatchObject({ kind: "sell", priceUsd: 352, amount: 0.5 });
  });
});

describe("mapTokenInfo", () => {
  it("reads holders, distribution, score and authorities", () => {
    const f = mapTokenInfo({
      data: {
        id: "solana_x",
        type: "token",
        attributes: {
          address: TSLAX,
          name: "Tesla xStock",
          symbol: "TSLAx",
          decimals: 8,
          image: { large: "l.png" },
          gt_score: 79.2,
          gt_verified: true,
          holders: {
            count: 71700,
            distribution_percentage: { top_10: "66.54", "11_20": "9.1", rest: "18.45" },
          },
          mint_authority: "yes",
          freeze_authority: "yes",
          description: '"Tokenized stocks."',
          websites: ["https://xstocks.com"],
          categories: ["Tokenized Stocks"],
        },
      },
    });
    expect(f).toMatchObject({
      image: "l.png",
      gtScore: 79.2,
      holders: 71700,
      top10Share: 66.54,
      mintAuthority: "yes",
      description: "Tokenized stocks.",
    });
    expect(f.distribution).toEqual([
      { label: "Top 10", pct: 66.54 },
      { label: "11–20", pct: 9.1 },
      { label: "Rest", pct: 18.45 },
    ]);
  });
});

describe("mapHolders", () => {
  it("applies our labels over CoinGecko's", () => {
    const out = mapHolders(
      {
        data: {
          id: "x",
          type: "top_holder",
          attributes: {
            holders: [
              {
                rank: 1,
                address: "A",
                label: null,
                amount: "1",
                percentage: "39.0",
                value: "3169",
              },
              { rank: 2, address: "B", label: "cex", amount: "1", percentage: "9.6", value: null },
            ],
          },
        },
      },
      { A: "Kamino reserve" },
    );
    expect(out).toEqual([
      { rank: 1, address: "A", label: "Kamino reserve", pct: 39, valueUsd: 3169 },
      { rank: 2, address: "B", label: "cex", pct: 9.6, valueUsd: null },
    ]);
  });
});

describe("mapTreasury", () => {
  it("picks the held coin and per-share figures", () => {
    const t = mapTreasury(
      {
        name: "Strategy",
        id: "strategy",
        type: "company",
        symbol: "MSTR.US",
        total_treasury_value_usd: 41313593352,
        m_nav: 0.82,
        total_asset_value_per_share_usd: 96.14,
        unrealized_pnl: -23e9,
        holdings: [
          {
            coin_id: "bitcoin",
            amount: 853000,
            amount_per_share: 0.001985,
            current_value_usd: 41e9,
            average_entry_value_usd: 75408,
          },
        ],
      },
      "bitcoin",
      48433,
    );
    expect(t).toMatchObject({
      coin: "bitcoin",
      amount: 853000,
      perShare: 0.001985,
      mNav: 0.82,
      navPerShare: 96.14,
      coinPrice: 48433,
      avgEntry: 75408,
      unrealizedPnl: -23e9,
    });
  });
});

describe("mapNews", () => {
  it("keeps the source and limits the list", () => {
    const items = Array.from({ length: 9 }, (_, i) => ({
      title: `t${i}`,
      url: `u${i}`,
      posted_at: "2026-12-13T00:00:00Z",
      type: "news",
      source_name: "CoinGecko",
    }));
    const out = mapNews(items, 3);
    expect(out).toHaveLength(3);
    expect(out[0]).toMatchObject({ title: "t0", source: "CoinGecko", image: null });
  });
});
