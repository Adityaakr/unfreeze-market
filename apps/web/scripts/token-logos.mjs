#!/usr/bin/env node
/**
 * Builds src/data/token-logos.json: the CoinGecko image for every asset, Solana token and protocol
 * the app shows. Run with COINGECKO_API_KEY set (Pro key): `pnpm logos`.
 *
 * Sources, in order:
 *   /rwas/{id}?tokens=true                        stock / ETF image + its tokenized versions
 *   /coins/markets?ids=...                        token images (xStocks, USDC, cbBTC, KMNO, JUP)
 *   /onchain/networks/solana/tokens/multi/{mints} tokens CoinGecko lists only onchain
 * The images are served from coin-images.coingecko.com (or the onchain CDN) through next/image,
 * which caches them on the server. Asset list mirrors apps/recorder/src/config.ts.
 */
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const KEY = process.env.COINGECKO_API_KEY;
if (!KEY) {
  console.error("COINGECKO_API_KEY is not set");
  process.exit(1);
}
const BASE = "https://pro-api.coingecko.com/api/v3";

const ASSETS = [
  ["NVDA", "nvidia"],
  ["TSLA", "tesla"],
  ["SPY", "spdr-s-p-500-etf-trust"],
  ["QQQ", "invesco-qqq-etf"],
  ["AAPL", "apple"],
  ["GOOGL", "alphabet-class-a"],
  ["META", "meta-platforms"],
  ["HOOD", "robinhood-markets"],
  ["CRCL", "circle-internet-group"],
  ["MSTR", "microstrategy"],
  ["FWDI", "forward-industries"],
  ["GLXY", "galaxy-digital"],
  ["STRC", "strategy-pp-variable"],
];

/** Mints accepted as collateral that the RWA token list may not carry (recorder extraMints). */
const EXTRA_MINTS = {
  FWDI: "7GzQgf6DPo6ZANjnbhe9tNCpkGTv3zqHbsDx74jyQf9",
  GLXY: "2HehXG149TXuVptQhbiWAWDjbbuCsXSAtLTB5wc2aajK",
  JUPUSD: "JuprjznTrTSp2UFa3ZBUFgwdAmtZCq4MQCwysN55USD",
};

/** Debt and other collateral tokens, plus the two protocols (their governance tokens' logos). */
const COINS = {
  USDC: "usd-coin",
  USDT: "tether",
  SOL: "solana",
  CBBTC: "coinbase-wrapped-btc",
  WBTC: "wrapped-bitcoin",
  JITOSOL: "jito-staked-sol",
  PYUSD: "paypal-usd",
  BTC: "bitcoin",
  ETH: "ethereum",
};
const PROTOCOLS = { kamino: "kamino", jupiter: "jupiter-exchange-solana" };

async function get(path) {
  for (let i = 0; i < 4; i++) {
    const r = await fetch(BASE + path, {
      headers: { "x-cg-pro-api-key": KEY, accept: "application/json" },
    });
    if (r.status === 429) {
      await new Promise((res) => setTimeout(res, 1500 * (i + 1)));
      continue;
    }
    if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
    return r.json();
  }
  throw new Error(`${path}: rate limited`);
}

const assets = {};
const tokens = {};
const tokenIds = new Map(); // coin id -> { symbol, mint }

for (const [asset, rwaId] of ASSETS) {
  const d = await get(`/rwas/${rwaId}?tokens=true`);
  assets[asset] = {
    name: d.name,
    rwaId,
    image: d.image?.large ?? d.image?.small ?? null,
    source: `CoinGecko /rwas/${rwaId}`,
  };
  for (const t of d.tokens ?? []) {
    const mint = t.platforms?.solana;
    if (!mint) continue;
    tokenIds.set(t.id, { symbol: t.symbol.toUpperCase(), mint, asset });
  }
}

const ids = [...tokenIds.keys(), ...Object.values(COINS), ...Object.values(PROTOCOLS)];
const markets = [];
for (let i = 0; i < ids.length; i += 200) {
  markets.push(
    ...(await get(
      `/coins/markets?vs_currency=usd&per_page=250&ids=${ids.slice(i, i + 200).join(",")}`,
    )),
  );
}
const byId = new Map(markets.map((m) => [m.id, m]));

for (const [id, t] of tokenIds) {
  const m = byId.get(id);
  if (!m?.image) continue;
  tokens[t.symbol] ??= {
    name: m.name,
    coinId: id,
    mint: t.mint,
    asset: t.asset,
    image: m.image,
    source: `CoinGecko /coins/markets?ids=${id}`,
  };
}
for (const [sym, id] of Object.entries(COINS)) {
  const m = byId.get(id);
  if (m?.image)
    tokens[sym] = {
      name: m.name,
      coinId: id,
      image: m.image,
      source: `CoinGecko /coins/markets?ids=${id}`,
    };
}

const missing = Object.entries(EXTRA_MINTS).filter(([sym]) => !tokens[sym]);
if (missing.length) {
  const r = await get(
    `/onchain/networks/solana/tokens/multi/${missing.map(([, m]) => m).join(",")}`,
  );
  for (const t of r.data ?? []) {
    const a = t.attributes;
    const sym = missing.find(([, m]) => m === a.address)?.[0];
    if (!sym || !a.image_url || a.image_url === "missing.png") continue;
    tokens[sym] = {
      name: a.name,
      mint: a.address,
      image: a.image_url,
      source: `CoinGecko /onchain/networks/solana/tokens/multi/${a.address}`,
    };
  }
}

const protocols = {};
for (const [p, id] of Object.entries(PROTOCOLS)) {
  const m = byId.get(id);
  protocols[p] = {
    name: p === "kamino" ? "Kamino" : "Jupiter Lend",
    coinId: id,
    image: m?.image ?? null,
    source: `CoinGecko /coins/markets?ids=${id}`,
  };
}

const out = { generatedAt: new Date().toISOString(), assets, tokens, protocols };
const file = join(dirname(fileURLToPath(import.meta.url)), "../src/data/token-logos.json");
writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`);
console.log(
  `assets ${Object.keys(assets).length}, tokens ${Object.keys(tokens).length}, protocols ${Object.keys(protocols).length} -> ${file}`,
);
for (const [a, v] of Object.entries(assets)) if (!v.image) console.log("no image for asset", a);
