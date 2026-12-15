# Market and business

How big the market for a weekend stock price is, who would pay for it, and what it costs to run.
Measured on 15 Dec 2026. The page is [`/market`](https://unfreeze-market.08quant.workers.dev/market).

Every figure comes from one of three places, and the data file keeps them apart:

- **Measured:** read live by [`research/scripts/market.ts`](../research/scripts/market.ts).
- **Cited:** read on a named page, with the quote and the day it was checked.
- **Estimated:** arithmetic on the first two plus our own assumptions, all listed below.

```sh
node research/scripts/market.ts     # no key, about seven minutes; writes research/out/market.json
```

## Loans against stocks, on every chain

| Lender       | Chain           | Borrowed    | Stock collateral | How it was read                                                 |
| ------------ | --------------- | ----------- | ---------------- | --------------------------------------------------------------- |
| Kamino       | Solana          | $12.8M      | $31.3M           | Our recorder: 1,580 open loans in 4 markets                     |
| Aave V4      | Base            | $10.0M      | $22.7M           | Aave API: the Coinbase Stocks market, opened 25 Sep 2026        |
| Morpho       | X Layer         | $4.2M       | $10.2M           | Morpho API: xStocks markets, opened 18 Nov 2026 with incentives |
| Jupiter Lend | Solana          | $2.7M       | $5.4M            | Our recorder: 1,414 open loans in 8 vaults                      |
| Morpho       | Robinhood Chain | $1.6M       | $3.8M            | Morpho API                                                      |
| Morpho       | Base, Ethereum  | under $0.1M | $0.6M            | Morpho API                                                      |
| **Total**    | **5 chains**    | **$31.3M**  | **$73.8M**       | Solana is 50% of the debt                                       |

- **Matching:** a market counts only if its collateral's contract address is on CoinGecko's
  Tokenized Stocks or Tokenized ETFs list, or is an xStocks wrapper. Tickers are never used, because
  anyone can name a token NVDA.
- **Opening dates:** Aave's market [launched on 25 Sep 2026](https://theblock.co/news/defi/2026-09-25-aave-v4-on-base-adds-coinbase-tokenized-stocks-as-collateral-for-usdc-loans-416372).
  Morpho [reached X Layer on 18 Nov 2026](https://cryptobriefing.com/morpho-launches-okx-x-layer-usdc-vaults/),
  with $350,000 of OKX Wallet rewards: $200,000 for stock collateral, $100,000 for lenders and $50,000
  for borrowers. That book may shrink when the rewards end.
- **Cross-check:** DefiLlama shows $9.95M borrowed on Aave V4 on Base, the same as our read.
- **Not counted:** loans inside exchanges, which are not public. Binance and Kraken both take
  tokenized stocks as margin. Also left out are Venus, Frankencoin, Poppie, Arrow, Own and smaller
  lenders; DefiLlama shows about $0.1M borrowed against stocks on Frankencoin and less elsewhere.
- **Not every one is frozen.** Kamino and Jupiter Lend hold Friday's price
  ([lending.md](lending.md)). Aave is the launch partner for Chainlink's weekend prices
  ([R3g](references.md)), so there Unfreeze would be a second opinion.

## The assets around those loans

| Figure                                              | Value                                                                                      | Source                                                                                                                                                                                                                    |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tokenized stocks, all chains                        | $3.47B                                                                                     | [rwa.xyz](https://app.rwa.xyz/stocks), 15 Dec 2026. CoinGecko's stock and ETF lists add up to $3.50B                                                                                                                      |
| The same in January 2026                            | $678M                                                                                      | [Tokenizedpedia](https://tokenizedpedia.com/), citing rwa.xyz                                                                                                                                                             |
| Change over the last 30 days                        | down 7.2%                                                                                  | rwa.xyz                                                                                                                                                                                                                   |
| Holders; monthly transfers                          | 5.18M; $91.7B                                                                              | rwa.xyz                                                                                                                                                                                                                   |
| Largest issuers                                     | bStocks $1.2B, Ondo $890M, xStocks $707M, Reality $201M, Securitize $153M, Robinhood $140M | rwa.xyz                                                                                                                                                                                                                   |
| Stock perps traded in November                      | $915.7B, up 68.9%                                                                          | [TokenPost](https://www.tokenpost.com/news/investing/73720), 12 Dec 2026                                                                                                                                                  |
| Stock, commodity and index perps traded at weekends | $83.4B in November                                                                         | Same article; 7.1% of the month                                                                                                                                                                                           |
| Open stock perps on Hyperliquid                     | $3.54B in 153 markets                                                                      | Hyperliquid API, 15 Dec 2026                                                                                                                                                                                              |
| Their volume over the last three weekends           | $1.68B, $2.15B, $0.89B                                                                     | Hyperliquid hourly candles, Fri 20:00 to Sun 20:00 ET                                                                                                                                                                     |
| Perp venues quoting the 13 stocks we cover          | 76                                                                                         | CoinGecko, through our recorder, one minute on 15 Dec 2026                                                                                                                                                                |
| US margin debt                                      | $1.361T, Nov 2026                                                                          | [FINRA](https://www.finra.org/rules-guidance/key-topics/margin-accounts/margin-statistics). Down 6.1% on the month                                                                                                        |
| Tokenized US equities in 2030, base case            | $2.6T                                                                                      | Citi Institute, via [The Asian Banker](https://www.theasianbanker.com/updates-and-articles/citi-institute-projects-5-5t-tokenised-asset-market-by-2030-as-dtcc-nyse-and-nasdaq-embed-tokenisation-in-core-infrastructure) |

## TAM, SAM and SOM

All three are yearly spending.

| Size                      | Per year   | How it is worked out                                                                                                                                                                                                                                     |
| ------------------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **TAM**                   | **$49.2B** | World spending on financial market data in 2025, from Burton-Taylor via [TRG Screen](https://www.trgscreen.com/market-data-spend-hits-another-record-as-complexity-grows). Most of it is for data we do not sell                                         |
| **SAM**                   | **$89.0M** | What on-chain finance paid in the last 12 months for prices, risk work and cover, from DefiLlama: Chainlink $61.8M, other price oracles $6.4M (Pyth Pro $6.1M), the share risk curators keep $16.1M, cover $4.7M. Geodnet is left out: it sells GPS data |
| **SOM**, year three       | **$1.2M**  | 20 price customers × $2,500 × 12 = $600K; 5 lenders × $1,500 × 12 = $90K; cover fee $488K                                                                                                                                                                |
| Whole pool, 2030 scenario | **$90.8M** | Citi's $2.6T × 1.58% (margin debt ÷ the $86T US equity market) = $41.1B of loans. At our prices: risk desk $20.6M, cover $64.2M, 200 price customers $6.0M                                                                                               |

Chainlink's total includes products other than prices, so the SAM is on the high side. The 2030 line
is a scenario that needs Citi's base case to happen. It is not a forecast.

## Who pays, and how much

These are planned prices. Everything is free today.

| Product              | Buyer                                                                  | Price                                                              | Set against                                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Price API**        | Perp venues, exchanges that take stocks as margin, wallets, data sites | $2,500 a month                                                     | Pyth Pro's US equities plan is [$5,000 a month](https://solanacompass.com/news/pyth-pro-reaches-749m-arr-in-july-with-22-monthly-growth-and-3501-market-feeds), with 122 paying accounts in July 2026. GMX agreed to give Chainlink [1.2% of protocol fees](https://gov.gmx.io/t/gmx-v2-new-low-latency-chainlink-feeds/2050)                                                                                       |
| **Lender risk desk** | Lending protocols and the curators who set their limits                | From $1,500 a month, or 5 bps a year of the debt watched if higher | [Gauntlet for Compound](https://www.comp.xyz/t/compound-x-gauntlet-year-6-renewal/8181): $450K a year proposed, down from $2.3M. [LlamaRisk for Aave](https://governance.aave.com/t/arfc-renew-llamarisk-as-risk-service-provider-epoch-4/24446): 3M GHO plus 5,000 AAVE. [Chaos Labs for Aave](https://governance.aave.com/t/chaos-labs-x-aave-dao-early-renewal-proposal/22346): $3M a year, Jul 2025 to Jul 2026 |
| **Weekend cover**    | Borrowers holding through a weekend, and their lenders                 | 20% of each premium; underwriters keep 80%                         | Nexus Mutual took $2.9M in cover fees in the last 12 months (DefiLlama)                                                                                                                                                                                                                                                                                                                                             |

The risk desk starts low on purpose. The largest stock book is $12.8M of loans, which we judge too
small to support a six-figure risk contract today, so that line grows with the loans.

## Unit economics

| Item                                             | Figure                      | How it is worked out                                                                                                                         |
| ------------------------------------------------ | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Data for one more stock                          | $7.24 a month               | 12,163 CoinGecko calls in 24 hours ÷ 13 stocks × 30 days, at [$129 for 500,000 credits](https://www.coingecko.com/en/api/pricing.md)         |
| Price customers needed to cover data and hosting | 1                           | Budget of $2,000 a month for a data licence and $150 for hosting                                                                             |
| Price API gross margin at 10 customers           | 91%                         | $25,000 of revenue against that $2,150. Salaries are not included                                                                            |
| One $10,000 NVDA weekend policy                  | $59.27 premium              | Pays from a 5% drop, up to 15%. Modelled payout $10.11; our fee $11.85; $47.42 to underwriters, who carry the loss (`/api/cover?stock=NVDA`) |
| Average premium over eight stocks                | 0.32% of the amount covered | Same terms, from $7.63 (QQQ) to $86.23 (MSTR) per $10,000                                                                                    |

CoinGecko's Analyst plan does not allow reselling API access, so a paid feed needs its Enterprise
licence. That price is not public. The $2,000 is our budget, not a quote.

## Assumptions

They are in the `ASSUMPTIONS` block of the script, so anyone can change them and rerun it.

| Assumption                                        | Value | If it is wrong                                                                                    |
| ------------------------------------------------- | ----- | ------------------------------------------------------------------------------------------------- |
| Price customers in year three                     | 20    | Each one is $30K a year                                                                           |
| Lenders in year three                             | 5     | We count 4 lending protocols with stock books today, plus the curators on them                    |
| Growth in on-chain stock collateral by year three | 10×   | At no growth the cover line is $49K, and the year-three total $739K                               |
| Share of collateral covered each weekend          | 2%    | Cover at 0.32% a weekend is dear to hold all year, so it is bought around events such as earnings |
| Our share of premiums                             | 20%   | The rest pays underwriters for the risk                                                           |

## Path to market

1. **Now: free and scored in public.** The price, its sources and its misses are open. Each weekend
   adds a scored call ([called-shot.md](called-shot.md)).
2. **One lender pilot.** Run the risk desk free for one curator or protocol over four weekends. First
   targets are the teams behind the largest books above: Kamino, Jupiter Lend, Aave with LlamaRisk,
   and Gauntlet, which runs the USDC vaults on X Layer. We have not spoken to any of them yet.
3. **Charge for the feed.** Signed prices, history and uptime terms, for the 76 perp venues that
   already quote these stocks and the exchanges that take them as margin.
4. **Cover with real capital.** Audit the program, bring outside underwriters, move to mainnet.

## Why a lender would pay

Over 588 past stock-weekends, Friday's price misvalued the stock deposits in Kamino's xStocks
reserves by $15.4M in total. Our price, taken at 09:00 ET on Monday, misvalued them by $7.7M
([track-record.md](track-record.md)). That is collateral priced wrong, not money lost, and it is a
backtest under rules published before it ran.

## Why not just use Chainlink or Pyth?

A lender should use them. Chainlink has priced stocks at weekends since 29 Oct 2026, and Pyth Pro
sells stock prices too. Unfreeze is the second opinion: it shows every source and its weight, grades
its own confidence, and publishes its error after every weekend.

## What is not proved

- There are no customers, no revenue and no design partners.
- Cover runs on devnet with test USDC. No real premium has been collected.
- Our price was closer than Friday's on 71% of past stock-weekends, short of our 80% bar. When it
  had moved 1% or more it was closer 82% of the time, but the bar was set for every row
  ([track-record.md](track-record.md)).
- On-chain stock lending is $31.3M. The large figures on this page are the markets around it.
