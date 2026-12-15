<p align="center">
  <a href="https://unfreeze-market.vercel.app"><img src="docs/diagrams/banner.svg" alt="Unfreeze: the 24/7 price layer for tokenized stocks" width="100%"></a>
</p>

<p align="center">
  <a href="https://unfreeze-market.vercel.app"><img alt="Live app" src="https://img.shields.io/badge/live-unfreeze--market.vercel.app-7350ff?style=flat-square"></a>
  <a href="https://superteam.fun/earn/hackathon/long-tail"><img alt="Track" src="https://img.shields.io/badge/Long%20Tail-Trading%20%26%20Financial%20Markets-0c0c0c?style=flat-square"></a>
  <a href="#how-coingecko-api-is-used"><img alt="Data by CoinGecko API" src="https://img.shields.io/badge/data-CoinGecko%20API-8dc63f?style=flat-square"></a>
  <a href="#how-solana-is-used"><img alt="Solana" src="https://img.shields.io/badge/Solana-mainnet%20reads%20%C2%B7%20devnet%20program-9945ff?style=flat-square"></a>
  <a href="#tests"><img alt="Tests" src="https://img.shields.io/badge/tests-271%20vitest%20%2B%2029%20rust%20passing-12b76a?style=flat-square"></a>
  <a href="https://github.com/Adityaakr/unfreeze-market/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/Adityaakr/unfreeze-market/ci.yml?branch=main&style=flat-square&label=CI"></a>
</p>

<p align="center">
  <b>The 24/7 price layer for tokenized stocks.</b><br>
  Tokenized stocks trade around the clock, but lending markets price them at Friday's close all weekend.<br>
  Unfreeze delivers a live weekend price with a confidence grade, and scores it in public at every reopen.
</p>

<p align="center">
  <b>Past weekends, rebuilt and scored:</b> when our price moved 1% or more from Friday's, it was closer
  to the lending oracle's next print <b>82%</b> of the time (235 of 288), and the average miss fell
  from 2.83% to <b>1.32%</b>. Over every stock-weekend it was closer 71% of the time.<br>
  <b>Live, sealed before the reopen on 13 Dec:</b> closer on <b>4 of 4</b> Jupiter Lend markets, and on
  4 of 13 Kamino stocks, where the call was 14 hours old by the print.<br>
  <a href="#results">Results</a> ·
  <a href="#this-weekend-live-11-14-dec-2026">Live evidence</a> ·
  <a href="research/out/evidence-2026-12-14.json">as JSON</a>
</p>

<p align="center">
  <a href="https://youtu.be/EO7JNopEtFY">Watch the demo (2:57)</a> ·
  <a href="https://unfreeze-market.vercel.app/app/called-shot">See the called shot</a> ·
  <a href="https://unfreeze-market.vercel.app/app/desk?mode=demo">Open the Desk</a> ·
  <a href="https://unfreeze-market.vercel.app/app/position?wallet=UnsfpGYSj9aBBtvE4Bvn7XHMmv8C258rJr28pKuuSYR&mode=demo">See a real loan</a> ·
  <a href="https://unfreeze-market.vercel.app/app/cover?stock=NVDA&mode=demo">Price weekend cover</a> ·
  <a href="docs/api.md">API</a> ·
  <a href="AGENTS.md">For agents</a>
</p>

<details>
<summary><b>All live links</b>: app, API, recorder, devnet programs, keeper, called shot, alerts</summary>

| What                                                       | Where                                                                                                                                                                                                                                                                                       |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Demo video (2:57)                                          | https://youtu.be/EO7JNopEtFY                                                                                                                                                                                                                                                                |
| App (no wallet needed; paste any address or use demo mode) | https://unfreeze-market.vercel.app                                                                                                                                                                                                                                                          |
| Public JSON API, OpenAPI 3.1, agent docs                   | [`/api`](https://unfreeze-market.vercel.app/api) · [`/openapi.json`](https://unfreeze-market.vercel.app/openapi.json) · [`/llms.txt`](https://unfreeze-market.vercel.app/llms.txt) · [`/llms-full.txt`](https://unfreeze-market.vercel.app/llms-full.txt)                                   |
| Recorder (minute data since Sat 12 Dec 2026 21:06 UTC)     | [status page](https://recorder-production-0e34e716.up.railway.app) · [`/health`](https://recorder-production-0e34e716.up.railway.app/health) · [`/api/latest`](https://recorder-production-0e34e716.up.railway.app/api/latest)                                                              |
| Gap-cover program on Solana devnet                         | [`8drrAqAg5nXsNYAXkKJVdbE9ac82wNQsaQz5rZuvXXYc`](https://explorer.solana.com/address/8drrAqAg5nXsNYAXkKJVdbE9ac82wNQsaQz5rZuvXXYc?cluster=devnet)                                                                                                                                           |
| Lending program behind Portfolio, on Solana devnet         | [`CSdZJzEJibe3vGANmYAtY8YPECTbAk6o7CgfcHCxVb7h`](https://explorer.solana.com/address/CSdZJzEJibe3vGANmYAtY8YPECTbAk6o7CgfcHCxVb7h?cluster=devnet) ([docs/devnet.md](docs/devnet.md))                                                                                                        |
| First devnet policy (NVDA, 10,000 USDC notional)           | [transaction](https://explorer.solana.com/tx/2yM6Y1F5GA8ZcMA3isx3wituyvgHhScfPBUrQAQGR7NGcmdshCHiMkWnLTSyktt5c57ZJF7ugkKo9qxefXAgPhdy?cluster=devnet)                                                                                                                                       |
| Settlement keeper                                          | [status](https://cover-keeper-production.up.railway.app/)                                                                                                                                                                                                                                   |
| Called shot, this weekend (call, reopen, track record)     | [`/app/called-shot`](https://unfreeze-market.vercel.app/app/called-shot) · [`/api/forecast/reconcile`](https://recorder-production-0e34e716.up.railway.app/api/forecast/reconcile?cutoff=2026-12-14T00:15:00Z) · [evidence JSON](research/out/evidence-2026-12-14.json)                     |
| Alerts service and Solana Action (Blink)                   | [`/app/alerts`](https://unfreeze-market.vercel.app/app/alerts) · [service health](https://alerts-production-49a20eb9.up.railway.app/health) · [`/actions.json`](https://unfreeze-market.vercel.app/actions.json) · [`/api/actions/fix`](https://unfreeze-market.vercel.app/api/actions/fix) |

</details>

---

## Contents

[Results](#results) · [This weekend, live](#this-weekend-live-11-14-dec-2026) · [The problem](#the-problem) ·
[Why it matters](#why-it-matters) · [Market and business](#market-and-business) ·
[What Unfreeze does](#what-unfreeze-does) · [Screens](#screens) ·
[How CoinGecko API is used](#how-coingecko-api-is-used) · [How Solana is used](#how-solana-is-used) ·
[Quick start](#quick-start) · [Architecture](#architecture) · [Evidence](#data-and-evidence) ·
[Repo map](#repo-map) · [Tests](#tests) · [Security and trust](#security-model-and-stated-trust) ·
[Limitations](#limitations) · [Roadmap](#roadmap) · [For agents](#for-agents) · [Credits](#credits-and-references)

## Results

Two kinds of evidence: a backtest over every weekend since July 2025, and a live call sealed before
the answer existed. The backtest rebuilds the price we publish, perps included, from the exchanges'
own candles. Its rules went to GitHub before it ran
([docs/results-protocol.md](docs/results-protocol.md), commit `639d372`).

| Price taken Mon 09:00 ET, against Kamino's first print | Stock-weekends | Closer than Friday's price | Average miss, ours | Average miss, Friday's price |
| ------------------------------------------------------ | -------------- | -------------------------- | ------------------ | ---------------------------- |
| **When our price has moved 1% or more**                | 288            | **82%**                    | **1.32%**          | 2.83%                        |
| Every stock-weekend with perp prices                   | 588            | 71%                        | 1.11%              | 1.92%                        |

- **It matters in dollars.** Added up over those weekends, Friday's price misvalued the stock deposits in
  Kamino's xStocks reserves by $15.4M. Our price misvalued it by $7.7M, half as much.
- **It wins most weekends.** Closer on most stocks in 53 of 73 weekends, tied in 9, behind in 11.
- **It flagged a real liquidation early.** On 9 Nov 2026 Kamino liquidated an NVDAx loan at the open. The
  frozen price still showed health 1.03. Our price had it below 1 for the last 11.5 hours.
- **The 95% band held** on 92% of prints (our bar: 90 to 97%).
- **Where it falls short.** Our bar was 80% closer on every stock-weekend, and 71% misses it. Priced
  on Sunday evening instead of Monday morning, it is closer 59% of the time. When the print moved
  less than 1%, it was a coin flip (closer on 115 of 239).

**What a big weekend looks like.** This is our best weekend, picked as an example. On 23 Nov 2026
Kamino reopened Nvidia 25% higher, and our price was closer on 10 of 10 stocks, with a median miss of 0.64%
against 8.05%:

| Stock | Our price, Mon 09:00 ET | Kamino printed | Our miss  | Friday's miss |
| ----- | ----------------------- | -------------- | --------- | ------------- |
| NVDA  | +26.7%                  | +25.4%         | **1.02%** | 22.66%        |
| MSTR  | +14.3%                  | +13.1%         | **1.07%** | 12.34%        |
| TSLA  | +4.7%                   | +12.0%         | **6.78%** | 11.35%        |
| HOOD  | +9.6%                   | +11.2%         | **1.48%** | 10.66%        |
| CRCL  | +11.3%                  | +11.0%         | **0.26%** | 10.46%        |
| QQQ   | +6.1%                   | +5.8%          | **0.26%** | 5.63%         |
| META  | +4.8%                   | +4.9%          | **0.16%** | 4.82%         |
| GOOGL | +5.8%                   | +4.7%          | **1.03%** | 4.58%         |
| SPY   | +3.6%                   | +3.7%          | **0.11%** | 3.68%         |
| AAPL  | +1.1%                   | +1.2%          | **0.10%** | 1.17%         |

Check it yourself from a clone, with no install, no key and no network:

```sh
node research/scripts/perp-record.ts check     # recomputes every figure above from the committed rows
jq '.results.primary.preopen, .results.weekends.best_pickedAfterTheFact[0]' research/out/perp-record.json
```

The worst weekends, the ideas that did not help, and a second judge that went against us are in
[docs/track-record.md](docs/track-record.md) and [docs/results-protocol.md](docs/results-protocol.md).

<p align="center"><a href="https://unfreeze-market.vercel.app/app/called-shot"><img src="docs/screenshots/called-shot-track.png" alt="Track record panel: 82% closer than Friday's price when ours moves 1% or more, 71% over all stock-weekends against a bar of 80%, 53 of 73 weekends won, and the 23 Nov 2026 example stock by stock" width="100%"></a></p>

## This weekend, live (11-14 Dec 2026)

A forecast is only worth something if it is made before the answer exists. So this weekend
Unfreeze locked its prediction of each oracle's first print 45 minutes before the reopen, proved
when it was made, and scored it against the chain. Every line below has a file or a URL;
[`research/out/evidence-2026-12-14.json`](research/out/evidence-2026-12-14.json) is the same list
as JSON, with a command per claim.

The call is the shadow price at the cut-off: a liquidity-weighted median of every live CoinGecko
quote for the same share ([how it is built](#how-coingecko-api-is-used)).

| When (UTC)       | What happened                                                                                                                                              | Evidence                                                                                                                                                                                     |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fri 11 Dec 21:00 | Friday close. Oracles freeze from Sat 01:00 (20:00 ET).                                                                                                    | [`docs/called-shot.md`](docs/called-shot.md#timeline-weekend-of-11-14-dec-2026)                                                                                                              |
| Sat 12 Dec 21:06 | Recorder's first minute. From here to the reopen, Jupiter Lend's NVDAx, TSLAx, SPYx and QQQx oracles did not change once (1,683 to 1,686 minutes each).    | [`live-2026-12-11.json`](research/out/live-2026-12-11.json) `.assets[].oracles[].longestUnchanged`                                                                                           |
| Mon 14 Dec 00:15 | **Cut-off (19:15 ET).** The recorder builds the forecast from that minute's quotes, oracles and 3,095 loans and stores its sha256 `c6b92aac…cb5bb`.        | [`/api/forecast`](https://recorder-production-0e34e716.up.railway.app/api/forecast?cutoff=2026-12-14T00:15:00Z)                                                                              |
| 00:15:46         | Hash submitted to four OpenTimestamps calendars.                                                                                                           | [`forecast-2026-12-14.ots.json`](research/out/forecast-2026-12-14.ots.json)                                                                                                                  |
| **00:22:13**     | **Bitcoin block 980059** commits the hash (merkle root checked against the block header). The forecast provably existed 48 minutes before the first print. | [`forecast-2026-12-14.json.ots`](research/out/forecast-2026-12-14.json.ots), [block](https://blockstream.info/block/000000000000000000008d5ced6dcc5ca66e791b0cfceff17b798848dcccfaf0)        |
| 01:00            | T1: Jupiter Lend's feed is due back (20:00 ET).                                                                                                            |                                                                                                                                                                                              |
| 01:10 to 01:13   | **First prints.** NVDA 129.01, TSLA 353.61, SPY 710.49, QQQ 645.27.                                                                                        | [`/api/forecast/reconcile`](https://recorder-production-0e34e716.up.railway.app/api/forecast/reconcile?cutoff=2026-12-14T00:15:00Z)                                                          |
| 02:30            | Reveal. The released bytes hash to the locked sha256; committed byte-identical.                                                                            | [`forecast-2026-12-14.json`](research/out/forecast-2026-12-14.json), [`/api/forecast/raw`](https://recorder-production-0e34e716.up.railway.app/api/forecast/raw?cutoff=2026-12-14T00:15:00Z) |
| 14:27 to 14:33   | **T2: Kamino prints** (AAPL, FWDI and GLXY changed earlier, from 09:00). Its 13 stocks and 4 watch-list loans are scored.                                  | same reconcile route; [`called-shot-2026-12-14.json`](research/out/called-shot-2026-12-14.json)                                                                                              |

**The result at the Jupiter Lend reopen (T1)** ([`called-shot-2026-12-14.json`](research/out/called-shot-2026-12-14.json)):

| Stock | Frozen oracle | Our call | First print (UTC) | Our miss  | Frozen miss |
| ----- | ------------- | -------- | ----------------- | --------- | ----------- |
| NVDA  | 128.14        | 128.27   | 129.01 (01:11)    | **0.57%** | 0.67%       |
| TSLA  | 351.30        | 351.98   | 353.61 (01:12)    | **0.46%** | 0.65%       |
| SPY   | 708.09        | 709.47   | 710.49 (01:13)    | **0.14%** | 0.34%       |
| QQQ   | 642.28        | 643.54   | 645.27 (01:10)    | **0.27%** | 0.46%       |

Closer than the frozen price on 4 of 4; median miss 0.36% against 0.56%. What did not go right:
every stock rose further than the call, so 0 of 4 prints fell inside the narrow source band (the
spread of live quotes at the cut-off), though all 4 fell inside the 95% band from weekend-gap
history.

**The result at Kamino's print (T2)**, same file. NVDA, SPY and QQQ print the same price in both
Kamino markets that list them, so each stock is counted once:

| Stock | Frozen oracle | Our call | First print (UTC) | Our miss  | Frozen miss |
| ----- | ------------- | -------- | ----------------- | --------- | ----------- |
| NVDA  | 127.47        | 128.27   | 127.48 (14:28)    | 0.62%     | **0.01%**   |
| TSLA  | 349.27        | 351.98   | 357.10 (14:31)    | **1.43%** | 2.19%       |
| SPY   | 705.85        | 709.47   | 707.10 (14:32)    | 0.34%     | **0.18%**   |
| QQQ   | 640.77        | 643.54   | 641.61 (14:32)    | 0.30%     | **0.13%**   |
| AAPL  | 338.66        | 339.74   | 338.71 (13:08)    | 0.31%     | **0.01%**   |
| GOOGL | 268.84        | 270.85   | 270.22 (14:32)    | **0.24%** | 0.51%       |
| META  | 687.34        | 690.92   | 687.68 (14:27)    | 0.47%     | **0.05%**   |
| HOOD  | 67.15         | 68.25    | 67.36 (14:32)     | 1.32%     | **0.32%**   |
| CRCL  | 44.10         | 45.36    | 44.67 (14:31)     | 1.54%     | **1.28%**   |
| MSTR  | 60.19         | 62.09    | 60.67 (14:31)     | 2.35%     | **0.78%**   |
| FWDI  | 2.64          | 2.73     | 2.71 (10:39)      | **0.92%** | 2.40%       |
| GLXY  | 9.33          | 9.26     | 9.31 (09:00)      | 0.54%     | **0.16%**   |
| STRC  | 92.00         | 92.60    | 93.09 (14:33)     | **0.53%** | 1.17%       |

The call lost at Kamino: closer than the frozen price on 4 of 13 stocks, median miss 0.54% against
0.32%. The Sunday-evening call carried the weekend's rise, and by Kamino's Monday print most stocks
were back near Friday's close. The four watch-list loans (all Kamino xStocks, $2,102 of debt) stayed
above health 1 at the print (lowest 1.009). Over all 20 market rows the recorder's summary is 8 of
20 closer, median miss 0.50% against 0.33%. Seventeen stock-markets are a small sample, so they are
scored next to the full history below rather than on their own.

<p align="center"><a href="https://unfreeze-market.vercel.app/app/called-shot"><img src="docs/screenshots/called-shot-snap.png" alt="NVDA from Sun 16:15 to 22:00 ET: the Jupiter Lend oracle flat at Friday's price, then snapping to the shadow price after the reopen" width="100%"></a><br><b>The snap</b>, NVDA from the recorder's minutes: the Jupiter Lend oracle (black) holds Friday's price past the forecast lock and the reopen, then steps onto the shadow price (purple).</p>

<p align="center"><a href="https://unfreeze-market.vercel.app/app/called-shot"><img src="docs/screenshots/called-shot-call.png" alt="The call on the live page: frozen oracle, our call, first print and miss for four Jupiter Lend stocks at T1 and nine more Kamino stocks at T2" width="100%"></a><br><b>The call</b>, scored live on the page after both reopens: four Jupiter Lend rows at T1, then the Kamino rows at T2.</p>

Every past weekend, rebuilt with perps and scored the same way, is under [Results](#results).

**From next weekend, Kamino gets its own call.** It locks at 09:00 ET on the reopening day, because
Kamino holds its price to the 09:30 open and the Sunday call is 14 hours old by then. The judge is
Kamino's price at 10:00 ET, and that rule is sealed in the hashed file. First call: Mon 21 Dec
([docs/called-shot.md](docs/called-shot.md#two-calls-a-weekend-from-18-21-dec-2026)).

**Check it yourself** (no key, no clone needed for the first three):

```sh
# 1. the locked hash, and the released bytes hash to it
curl -s 'https://recorder-production-0e34e716.up.railway.app/api/forecast?cutoff=2026-12-14T00:15:00Z' | jq '{sha256, createdAt, revealed}'
curl -s 'https://recorder-production-0e34e716.up.railway.app/api/forecast/raw?cutoff=2026-12-14T00:15:00Z' | shasum -a 256
# 2. the Bitcoin block the proof points to: its merkle root is 042b6af3...ec33, as in the .ots file
curl -s https://blockstream.info/api/block/000000000000000000008d5ced6dcc5ca66e791b0cfceff17b798848dcccfaf0 | jq '{height, merkle_root, timestamp}'
# 3. the score, recomputed by the recorder from its own minute readings
curl -s 'https://recorder-production-0e34e716.up.railway.app/api/forecast/reconcile?cutoff=2026-12-14T00:15:00Z' | jq '.summary | {printed, forecastCloser, medianAbsForecastError, medianAbsFrozenError}'
# 4. in a clone: the committed file is the hashed file; the proof parses
shasum -a 256 research/out/forecast-2026-12-14.json
ots info research/out/forecast-2026-12-14.json.ots
```

## The problem

Stock-backed loans on Solana use oracles that stop at the weekend. Chainlink's tokenized equity
feeds stop from Friday 20:00 to Sunday 20:00 ET and hold their last value: they "do not publish
updates, including heartbeat updates, while markets are closed" ([R3a](docs/references.md)). Jupiter Lend says that "on weekends and U.S. market holidays,
the price stays locked at the last traded price while the xStock token remains tradeable on-chain"
([R4a](docs/references.md)). The xStocks themselves "can be traded on secondary markets 24/7"
([R6a](docs/references.md)), and equity perps trade all weekend.

So risk builds where the loan cannot see it, and then arrives in one step. In Chainlink's words,
"with a 24/5 feed that change is reflected onchain at the Sunday open, all at once"
([R3b](docs/references.md)). LlamaRisk: "the first opportunity to liquidate a position that
deteriorated on a Friday afternoon is the Sunday evening reopen" ([R13a](docs/references.md)).

<p align="center"><img src="docs/diagrams/weekend-gap.svg" alt="Kamino's NVDAx oracle held $187.22 from Friday 16:00 to Monday 09:00 ET while the token market fell; at T1 the shadow price was $182.24 (-2.7%), and the oracle stepped -5.7% at once" width="100%"></p>

Real data: Kamino xStocks oracle and the NVDAx token market, hourly, from
[`research/out/replay-2026-11-07-drop.json`](research/out/replay-2026-11-07-drop.json), drawn by
[`docs/diagrams/author.mjs`](docs/diagrams/author.mjs).

### It already happened, in November 2026

| When                 | What happened                                                                                                                                                                                                                                                                         | Source                                    |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| Nov 7-8              | Nvidia fell 7.3% over the weekend. "Morpho's and Aave's feeds held Friday's price for about 50 hours." "At their lows, the tokens had priced 80% to 88% of the stock's 7.3% fall before Monday's open." "The perpetual led, with about $120 million traded during the first weekend." | The Defiant ([R1a](docs/references.md))   |
| Weekend after Nov 12 | "The same feeds missed a weekend rally and stepped up just before it reversed."                                                                                                                                                                                                       | The Defiant ([R1a](docs/references.md))   |
| Nov 23               | NVDAx on Solana "rose from about $136 to about $158 between 13:55 and 14:00 UTC", a 16% move in five minutes before the open.                                                                                                                                                         | Solana Compass ([R2](docs/references.md)) |

### Who has written about it

<details>
<summary>Six published accounts: Chainlink, LlamaRisk, CryptoSlate, RedStone, a cover proposal and CoinGecko</summary>

- **Chainlink** tells integrators to "track issuer announcements and the token's secondary market
  price" ([R3a](docs/references.md)) and launched weekend pricing on Oct 29, 2026, with Aave as
  launch partner ([R3g](docs/references.md), [R10](docs/references.md)).
- **LlamaRisk** on the Aave forum: the feed's operating window is "120 of the 168 hours in a week"
  ([R13b](docs/references.md)); "the first new price can include the whole weekend's move"
  ([R1c](docs/references.md)).
- **CryptoSlate**: "A position made unsafe by a lower stock-linked price may first become
  liquidatable when the feed resumes" ([R13c](docs/references.md)).
- **RedStone, Four Pillars and Alea Research**: of stock collateral in DeFi, "over half of it is
  xStocks on Kamino and Jupiter Lend ($43.8 million)" and "almost a third is Superstate's
  tokenized Forward Industries shares in Kamino's Opening Bell market ($25.4 million)"
  ([R8a](docs/references.md)).
- **good (@tailpricer), via TechFlow**, Dec 2: proposed options-style cover for "weekend gaps",
  because "your real safety margin during the weekend depends on how large the weekend gap can
  be, not just your LTV" ([R9](docs/references.md)). It has no backtest and no live product.
- **CoinGecko**: tokenized stocks "more than doubled to $2.71 billion between 1 July and 21
  October 2026", and "weekend volume is 42% of the weekday level" ([R12a](docs/references.md)).

</details>

The published analysis covers Morpho and Aave. **No one had measured it on Solana, so Unfreeze
did** ([docs/research.md](docs/research.md)):

- Kamino's NVDAx reserves held one price for **65 hours** in all three November events, from the
  Friday 16:00 ET close to about Monday 09:00 ET, not to Sunday 20:00 ET. For Kamino loans the
  binding checkpoint is the Monday open.
- On Nov 7-9 the Kamino xStocks oracle held $187.22 and then stepped **-5.7%** at once. The NVDAx
  shadow price was 2.7% below it at T1 and 7.4% below just before the open, which came 0.2% from
  the shadow price.
- One loan shows the whole problem. Just before the Nov 9 open, Kamino loan `H3PyTc8j...` ($2.85k
  debt) was at health 0.98 at the shadow price while the frozen oracle showed 1.03. It was
  liquidated at 09:30:02 ET, the moment Kamino priced again. All 5 liquidations of NVDAx loans in
  that window came at or after the open, none during the freeze.
- The Defiant's 80-88% figure reproduces on Solana: the NVDAx shadow price reached **87.3%** of the
  drop at its overnight low, but only 57% by Sunday 20:00 ET, which is exactly the window Kamino
  keeps frozen.
- On Sat 12 Dec 2026 every stock oracle on both protocols was read twice, 13 minutes apart: all 24
  prices were identical. Kamino held the 16:00 ET close and Jupiter Lend the 20:00 ET overnight
  close, so the same stock is frozen at two different prices ([docs/lending.md](docs/lending.md)).

Every source above was opened and quoted word for word; ids, URLs and dates are in
[docs/references.md](docs/references.md).

## Why it matters

- **The collateral is growing and trades all weekend.** Tokenized stocks "more than doubled to
  $2.71 billion between 1 July and 21 October 2026", and "weekend volume is 42% of the weekday
  level" (CoinGecko, [R12a](docs/references.md)). The lending oracles that price them are open "120
  of the 168 hours in a week" (LlamaRisk, [R13b](docs/references.md)).
- **Solana is where the loans are.** Of stock collateral in DeFi, "over half of it is xStocks on
  Kamino and Jupiter Lend ($43.8 million)" ([R8a](docs/references.md)). At this weekend's call the
  recorder read 3,095 stock-backed loans on those two protocols, $15.8M of debt
  ([`loanSummary`](research/out/forecast-2026-12-14.json)).
- **The loss arrives in one step, on a schedule.** On 7-9 Nov Kamino's oracle held $187.22 for 65
  hours and then stepped -5.7% at once; all 5 NVDAx liquidations in that window came at or after the
  open, none during the freeze ([docs/research.md](docs/research.md)). A borrower who knew on
  Sunday could have repaid; one who did not found out from the liquidator.
- **Nobody else measures it on Solana.** The published analysis covers Morpho and Aave; the one
  proposal for weekend cover, from Dec 2, has no backtest and no live product
  ([above](#who-has-written-about-it)).

**Who uses it.** Borrowers see the price their loan cannot see and sign a fix before the step.
Lenders and risk curators see debt at risk and stale-price borrowing across the whole book.
Protocols and agents read the same numbers from an open JSON API, alerts and a Solana Action, each
with its formula and sources.

## Market and business

Solana is where Unfreeze started. The same gap exists on every chain where a stock trades while its
exchange is closed, so we measured all of them on 15 Dec 2026. The [market page](https://unfreeze-market.vercel.app/market) shows the
formula and source behind each number, and [docs/market.md](docs/market.md) has the full method.

| The market                                     | Size                                 | Source                                 |
| ---------------------------------------------- | ------------------------------------ | -------------------------------------- |
| Borrowed against stocks in US margin accounts  | $1.36T, Nov 2026                     | FINRA                                  |
| Stock perps traded in November                 | $915.7B                              | TokenPost                              |
| Tokenized stocks, all chains                   | $3.47B, 5.1× January                 | rwa.xyz                                |
| Borrowed against them on chain                 | $31.3M on 5 chains, 50% of it Solana | Our recorder, the Aave and Morpho APIs |
| **TAM:** market data spending worldwide        | $49.2B a year                        | Burton-Taylor, via TRG Screen          |
| **SAM:** prices, risk work and cover, on chain | $89.0M in the last 12 months         | DefiLlama                              |
| **SOM:** our year-three target                 | $1.2M a year                         | Our estimate, from the prices below    |

| What we would sell   | Who pays                                    | Planned price       | Set against                                    |
| -------------------- | ------------------------------------------- | ------------------- | ---------------------------------------------- |
| **Price API**        | Perp venues, exchanges, wallets, data sites | $2,500 a month      | Pyth Pro's US equities plan: $5,000 a month    |
| **Lender risk desk** | Lending protocols and curators              | From $1,500 a month | Gauntlet for Compound: $450K a year proposed   |
| **Weekend cover**    | Borrowers and lenders                       | 20% of each premium | Nexus Mutual: $2.9M of cover fees in 12 months |

Data for one more stock costs about $7 a month, and one Price API customer covers the data and
hosting budget. Unfreeze has no customers, revenue or design partners yet, and cover runs on devnet
only. Everything is free today.

## What Unfreeze does

Five jobs, and an alert that calls you back, for one risk: the moment a frozen price starts moving
again. A devnet sandbox lets anyone try the borrower side with their own wallet.

<p align="center"><img src="docs/diagrams/five-jobs.svg" alt="Desk shows the gap, Position projects the unfreeze, Fix builds the repair, Cover insures the rest; Lender and Replay views" width="100%"></p>

| Job                      | For                   | What you get                                                                                                                                                                            | Screen                                                                                                                   |
| ------------------------ | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| **Show the gap**         | everyone              | The frozen oracle price next to a live shadow price for each of 13 collateral stocks, the gap, a grade (A, B, C), the source mix and a countdown to T1 and T2                           | [Desk](https://unfreeze-market.vercel.app/app/desk?mode=demo)                                                            |
| **Project the unfreeze** | borrowers             | Health now, at the shadow price and at its band low; the liquidation price on a ladder; P(liquidated) at T1 and by T2 with sample sizes; the cost of a liquidation; act or wait         | [Position](https://unfreeze-market.vercel.app/app/position?wallet=UnsfpGYSj9aBBtvE4Bvn7XHMmv8C258rJr28pKuuSYR&mode=demo) |
| **Fix it**               | borrowers             | Repay from wallet, repay with collateral, or add collateral, sized to a target health (default 1.25), built as one transaction, simulated on mainnet, signed in your own wallet         | [Fix](https://unfreeze-market.vercel.app/app/fix)                                                                        |
| **Try it with a wallet** | anyone                | Get test funds, open a Kamino or Jupiter Lend loan, watch its health, sign each fix and buy or claim cover; every step is signed in your own wallet and settles on devnet               | [Portfolio](https://unfreeze-market.vercel.app/app/portfolio)                                                            |
| **Insure it**            | borrowers and lenders | A put-spread quote on the weekend drop, priced from 10 years of weekend gaps (or conditional on the live shadow price), signed by the server and settled by an Anchor program on devnet | [Cover](https://unfreeze-market.vercel.app/app/cover?stock=NVDA&mode=demo)                                               |
| **Alert me**             | borrowers             | A line such as "projected health under 1.10" checked every minute of the freeze; Telegram, webhook and an in-app inbox, each with a Solana Action (Blink) link to the prebuilt fix      | [Alerts](https://unfreeze-market.vercel.app/app/alerts)                                                                  |
| **Warn lenders**         | curators              | Debt at risk at shadow prices, shortfall at -5/-10/-20%, stale-price borrowing by wallet, ranked loans, weekend report export and webhook ([docs/lender.md](docs/lender.md))            | [Lender](https://unfreeze-market.vercel.app/app/lender)                                                                  |

Every number opens a drawer with its formula, inputs, source endpoint and time. A grade C shadow
price is shown grey and never produces advice.

## Screens

<table>
  <tr>
    <td width="50%"><a href="https://unfreeze-market.vercel.app/app/desk"><img src="docs/screenshots/markets.png" alt="Markets: 13 stocks, frozen oracle against the live shadow price, gap, grade and loans at shadow"></a><br><b>Markets</b> during the freeze (recorded snapshot, Sat 12 Dec 2026 22:12 UTC): frozen oracle against the shadow price, gap, grade and loans at the shadow price.</td>
    <td width="50%"><a href="https://unfreeze-market.vercel.app/app/desk/NVDA"><img src="docs/screenshots/asset.png" alt="NVDA asset page: shadow price 128.08 grade A, band 128.03 to 128.10, against the frozen oracle 127.47, with 136 live sources"></a><br><b>Asset</b>: NVDA's shadow price from 136 live CoinGecko quotes (perps, venues, Solana pools) against the frozen oracle.</td>
  </tr>
  <tr>
    <td width="50%"><a href="https://unfreeze-market.vercel.app/app/position?wallet=UnsfpGYSj9aBBtvE4Bvn7XHMmv8C258rJr28pKuuSYR"><img src="docs/screenshots/position.png" alt="Position: a real Kamino NVDAx loan, $597K collateral and $277K debt, with health now, at shadow, band low, liquidation odds by T2 and cost if liquidated"></a><br><b>Position</b>: a real Kamino NVDAx loan restated at the shadow price and projected to T1 and T2.</td>
    <td width="50%"><a href="https://unfreeze-market.vercel.app/app/replay"><img src="docs/screenshots/replay.png" alt="Replay of 7-8 Nov 2026: the Kamino oracle flat at Friday's price while the shadow price falls, then the step at the open"></a><br><b>Replay</b>, 7-8 Nov 2026: Kamino's oracle held $187.22 for 65 hours while the shadow price fell; at T2 the shadow was 0.20% from the open.</td>
  </tr>
</table>

<details>
<summary>Every screen, with a link to try it</summary>

| Screen                                                                                                                                         | Try it                                                                                                       |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Markets: 13 stocks, oracle against shadow, grade, sources, countdown, CoinGecko market data with 7-day sparklines                              | https://unfreeze-market.vercel.app/app/desk?mode=demo                                                        |
| Asset: every quote behind one shadow price, its weight and why any was dropped                                                                 | https://unfreeze-market.vercel.app/app/desk/NVDA?mode=demo                                                   |
| Asset (CoinGecko): wrappers, perps with funding and basis, pools, weekend candles with the freeze shaded, live trades, holders, treasury, news | https://unfreeze-market.vercel.app/app/asset/NVDAx                                                           |
| Position: a real 276,643 USDC NVDAx loan on Kamino projected to the unfreeze                                                                   | https://unfreeze-market.vercel.app/app/position?wallet=UnsfpGYSj9aBBtvE4Bvn7XHMmv8C258rJr28pKuuSYR&mode=demo |
| Fix: three options, health after at every price, mainnet simulation                                                                            | https://unfreeze-market.vercel.app/app/fix                                                                   |
| Portfolio: get test funds, open a loan from Kamino or Jupiter Lend market cards and an xStock picker with balances, sign each fix (devnet)     | https://unfreeze-market.vercel.app/app/portfolio                                                             |
| Cover: premium, payout curve, gap histogram, buy and claim (settles on devnet)                                                                 | https://unfreeze-market.vercel.app/app/cover?stock=NVDA&mode=demo                                            |
| Alerts: rules, test sends, inbox, live Blink preview                                                                                           | https://unfreeze-market.vercel.app/app/alerts                                                                |
| CoinGecko: every endpoint used, a sanitised live sample of each, the call budget                                                               | https://unfreeze-market.vercel.app/app/coingecko                                                             |

</details>

Every screen reads live data. `?mode=demo` loads a snapshot recorded mid-freeze on Sat 12 Dec 2026
instead, for screenshots and tests; the screen then says "Recorded snapshot" with a link back to
live.

## How CoinGecko API is used

The shadow price cannot exist without CoinGecko: it is a liquidity-weighted median of every live
price for the same share, and every one of those prices comes from the CoinGecko API (Analyst
plan). The recorder calls it every minute of the freeze and stores every quote; the web app reads
those through the recorder's API and also calls CoinGecko itself from `server-only` route
handlers (`/api/cg/*`). The key never reaches a browser. The live app lists every endpoint with a
sanitised live sample and the call budget at [/app/coingecko](https://unfreeze-market.vercel.app/app/coingecko).

<p align="center"><img src="docs/diagrams/shadow-price.svg" alt="Collect perps, tickers and pools; drop stale, anomalous and thin quotes; convert to per share; weight; take the weighted median and band; grade" width="100%"></p>

- **Asset pages** (`/app/asset/TSLAx`): RWA aggregate and every wrapper with issuer and mint, equity
  perps with OI-weighted funding and basis, Solana pools, 15-minute pool candles across the weekend
  with the oracle freeze shaded, recent and live swaps, holders and distribution, treasury holdings,
  news.
- **Markets** (`/app/desk`, "Explore collateral"): all 13 collateral stocks from one
  `/rwas/markets` call, with logos, changes and 7-day sparklines.
- **Live**: CoinGecko's WebSocket (OnchainTrade, OnchainSimpleTokenPrice) is bridged by the server to
  the browser as server-sent events (`/api/cg/stream`), with cached REST polling as fallback.
- **Context strip**: `/simple/price`-style coin prices, `/global`, tokenized-stock categories and
  trending categories on every market screen.
- **Key and budget**: the key lives only in server env vars. Every web read goes through one cache
  with request de-duplication and stale-while-revalidate; route responses carry CDN cache headers.
  The recorder (300 req/min) and the web app (150 req/min) share the Analyst plan's 500 req/min
  under separate limiters. Missing data renders a dash. Scores, grades, weighted funding and the
  shadow price are ours, not CoinGecko fields, and every panel carries "Data by CoinGecko API".

| Endpoint                                                                               | What it powers                                                                                                                                                                                                      | Screens                       | Called by     | Web cache |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- | ------------- | --------- |
| `/rwas/{id}?tokens=true&tokenized_market_data=true&perps_market_data=true`             | Every wrapper of a stock (xStocks, Ondo, bStocks…) with issuer and mint per chain, the aggregate tokenized price, 24h range, perp volume and open interest. Gives the asset page its header, issuer table and logo. | Asset, Desk                   | recorder, web | 2 min     |
| `/rwas/markets?ids={13 stocks}&sparkline=true&price_change_percentage=1h,24h,7d`       | All 13 collateral stocks in one call: logo, aggregate tokenized price, market cap, volume, 1h/24h/7d change and a 7-day sparkline. The Markets table and the Desk logos.                                            | Markets, Desk                 | web           | 2 min     |
| `/rwas/{id}/tickers?depth=true`                                                        | Every CEX and DEX market for the wrappers: last price, volume, spread, 2% depth, stale and anomaly flags. Venue quotes in the shadow price.                                                                         | Desk, Asset                   | recorder      | —         |
| `/rwas/{id}/market_chart?days=7`                                                       | Hourly aggregate tokenized price for the last week: the asset chart's background line across the weekend.                                                                                                           | Asset, Replay                 | web           | 10 min    |
| `/rwas/list`                                                                           | Maps each stock ticker to its RWA id.                                                                                                                                                                               | Setup                         | recorder      | —         |
| `/derivatives?rwa_ids={id}&contract_type=perpetual`                                    | Equity perps by venue: price, index, basis, funding rate, open interest and last trade. The heaviest input to the weekend shadow price, and the funding/basis table on the asset page.                              | Desk, Asset, Position         | recorder, web | 1 min     |
| `/onchain/networks/solana/tokens/{mint}/pools`                                         | The Solana pools for each wrapper with reserves, 24h volume and buy/sell counts: the top-pools table and the pool picked for minute candles.                                                                        | Asset, Desk                   | recorder, web | 2 min     |
| `/onchain/networks/solana/pools/multi/{pools}`                                         | Price and reserves of up to 30 pools per call: pool quotes in the shadow price.                                                                                                                                     | Desk                          | recorder      | —         |
| `/onchain/networks/solana/pools/{pool}/ohlcv/minute?aggregate=15`                      | 15-minute candles of the deepest Solana pool across the weekend, drawn over the frozen oracle with the freeze window shaded.                                                                                        | Asset                         | web           | 2 min     |
| `/onchain/networks/solana/tokens/{mint}/trades`                                        | The last 300 swaps across every pool of the wrapper: the recent-trades table and the opening frame of the live trade ticker.                                                                                        | Asset, Desk                   | web           | 30 s      |
| `/onchain/networks/solana/pools/{pool}/trades/range`                                   | Every swap in a past weekend window, for replays and the gap calibration.                                                                                                                                           | Replay, Cover                 | recorder      | —         |
| `/onchain/networks/solana/tokens/{mint}/info`                                          | Token logo, GT score, holder count and distribution, mint and freeze authority: the token facts card.                                                                                                               | Asset                         | web           | 30 min    |
| `/onchain/networks/solana/tokens/multi/{mints}`                                        | Names, logos and prices for up to 30 mints at once: every token logo in the app.                                                                                                                                    | Desk, Position, Asset, Lender | web           | 60 min    |
| `/onchain/networks/solana/tokens/{mint}/top_holders`                                   | The largest holders of the collateral mint, with their share and value: how concentrated the collateral is.                                                                                                         | Asset, Lender                 | web           | 30 min    |
| `/onchain/simple/networks/solana/token_price/{mints}`                                  | Price, 24h change, reserve and last trade time for every wrapper mint in one call.                                                                                                                                  | Desk                          | recorder, web | 30 s      |
| `/public_treasury/{entity_id}`                                                         | Holdings, amount per share, mNAV and asset value per share for Strategy, Forward Industries and Galaxy: the treasury model of the shadow price and the treasury card.                                               | Desk, Asset                   | recorder, web | 15 min    |
| `/simple/price?ids=bitcoin,solana,ethereum,usd-coin`                                   | The coin leg of a treasury company's shadow value, and the market strip.                                                                                                                                            | Desk, Asset, Everywhere       | recorder, web | 30 s      |
| `/coins/markets?ids=bitcoin,solana,ethereum,usd-coin,kamino,jupiter-exchange-solana`   | Prices, 24h change and logos of the coins in the market strip, plus the Kamino and Jupiter logos beside loans.                                                                                                      | Desk, Everywhere              | web           | 2 min     |
| `/coins/{id}`                                                                          | Wrapper metadata, links and supply, shown as a live sample here (asset descriptions come from onchain token info).                                                                                                  | CoinGecko                     | web           | 60 min    |
| `/coins/categories`                                                                    | Market cap and 24h change of Tokenized Stocks, xStocks, Ondo and RWA categories: the tokenization context strip.                                                                                                    | Desk, Everywhere              | web           | 10 min    |
| `/global`                                                                              | Total crypto market cap and 24h change, beside the tokenized-stock share.                                                                                                                                           | Everywhere                    | web           | 5 min     |
| `/search/trending`                                                                     | Trending categories, filtered to tokenized stocks and RWAs when they trend.                                                                                                                                         | Desk                          | web           | 10 min    |
| `/news?coin_id={wrapper}`                                                              | Headlines and guides tagged with the wrapper: the asset page news list.                                                                                                                                             | Asset                         | web           | 15 min    |
| `/coins/{id}/market_chart/range`                                                       | Coin prices over past weekends for the treasury model replay.                                                                                                                                                       | Replay                        | recorder      | —         |
| `wss://stream.coingecko.com/v1 · OnchainTrade, OnchainSimpleTokenPrice, CGSimplePrice` | Live swaps and token prices for the shadow-price inputs, bridged to the browser as server-sent events (/api/cg/stream) so the key stays on the server.                                                              | Desk, Asset                   | recorder, web | —         |
| `/key`                                                                                 | Monthly credits used and left: the budget meter on this page and the recorder's credit floor.                                                                                                                       | CoinGecko                     | recorder, web | 2 min     |

Where the calls are made:

| Caller                                                      | Endpoints                                                                                                                                                                                                   | Code                                                                                                    |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Recorder, every minute of the freeze                        | RWA tickers, derivatives, pools multi, onchain token price, public treasury, simple price, coin market chart range, `/key`, WebSocket `OnchainTrade`                                                        | `apps/recorder/src/recorder.ts`, `apps/recorder/src/sources/coingecko.ts`, `apps/recorder/src/wsagg.ts` |
| Web app, server-only route handlers (`/api/cg/*`) and pages | RWA and RWA markets, derivatives, onchain pools, OHLCV, trades, token info, tokens multi, top holders, treasury, coins, categories, global, trending, news, `/key`, WebSocket bridged to server-sent events | `apps/web/src/lib/cg/` (one cache, 150 req/min budget)                                                  |
| Research scripts                                            | onchain pools, OHLCV, trades range                                                                                                                                                                          | `research/lib/pools.ts`, `research/scripts/calibration.ts`, `research/scripts/replay.ts`                |
| Data checks                                                 | every endpoint above, once, with field-level notes                                                                                                                                                          | `packages/engine/scripts/data-checks.ts`, [docs/data-checks.md](docs/data-checks.md)                    |

Details: [docs/coingecko.md](docs/coingecko.md) (web) and [docs/recorder.md](docs/recorder.md) (recorder).

Every panel with CoinGecko data says "Data by CoinGecko API". The shadow price, band, grade, gap,
probabilities and verdicts are Unfreeze's own computations, not CoinGecko fields, and the UI says
so. Field-level checks of every endpoint: [docs/data-checks.md](docs/data-checks.md).

## How Solana is used

| What                                | How                                                                                                                                                                                                                                                           | Code                                                                                                                           |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Read every stock-backed loan        | Kamino obligations in four stock markets via `@kamino-finance/klend-sdk` (`getAllUserObligations`, `getAllObligationsByDepositedReserve`); Jupiter Lend vault positions decoded from chain with an exact port of its tick math (1,453 positions in about 1 s) | `packages/lending/src/kamino/reader.ts`, `packages/lending/src/jupiter/reader.ts`, `packages/lending/src/jupiter/tick-math.ts` |
| Read the price each market is using | Kamino reserve state plus its hourly reserve history (the scope timestamp is the crank time, not the price time); the Chainlink Data Streams report account behind each Jupiter vault (frozen timestamp, market status 5 = closed)                            | `packages/lending/src/oracle.ts`, `packages/lending/src/jupiter/oracle.ts`, `apps/recorder/src/sources/kamino.ts`              |
| Get units right                     | Token-2022 Scaled UI Amount multiplier of every wrapper mint, including pending changes (NVDAx moved from 1.001701 to 1.002820 on 1 Dec 2026)                                                                                                                 | `packages/lending/src/token2022.ts`, `apps/recorder/src/sources/multipliers.ts`                                                |
| Build real fix transactions         | v0 transactions with lookup tables: `KaminoAction` repay and deposit, `getRepayWithCollIxs` (flash borrow, repay, withdraw, swap, flash repay); Jupiter Lend `getOperateIx` and flash loans; swaps through Jupiter `swap/v2/build`                            | `packages/lending/src/fix/kamino.ts`, `packages/lending/src/fix/jupiter-lend.ts`, `packages/lending/src/fix/swap.ts`           |
| Test before signing                 | `simulateTransaction` on mainnet for every fix; failures come back in plain English                                                                                                                                                                           | `packages/lending/src/fix/tx.ts`, `packages/lending/src/fix/errors.ts`                                                         |
| Sign in the user's wallet           | Solana wallet adapter `sendTransaction`; the server never signs                                                                                                                                                                                               | `apps/web/src/components/wallet/`, `apps/web/src/components/fix/fix-view.tsx`                                                  |
| Settle weekend cover                | Anchor program `gap_cover` on devnet: pool, series, policy and underwriter PDAs; Ed25519-precompile verification of the server's signed quote; fully collateralised; 13 Rust tests in LiteSVM                                                                 | `programs/gap-cover/src/lib.rs`, `programs/gap-cover/src/quote.rs`                                                             |
| Share a fix as a Blink              | Solana Action at `/api/actions/fix` (with `/actions.json`): a card per loan whose buttons return the same simulated fix transaction; non-owner signers and failed simulations are refused                                                                     | `apps/web/src/app/api/actions/fix/route.ts`, `apps/web/src/lib/actions/blink.ts`                                               |
| Run settlement                      | A keeper marks the freeze and settles each series from Kamino's mainnet oracle, then pays winners and expires policies                                                                                                                                        | `packages/cover-client/src/keeper.ts`                                                                                          |
| Let anyone borrow on devnet         | Anchor program `replica_lending`: each real market's risk parameters, with feeds that post CoinGecko's live price and freeze on the real oracle's schedule; open, repay, add collateral, repay with collateral, liquidate; 16 Rust tests in LiteSVM           | `programs/replica-lending/src/lib.rs`, `packages/replica-client/src/`                                                          |
| Relay what the wallet signed        | The server builds each devnet transaction with an HMAC ticket over its intent; the relay accepts wallet-added priority fees and compute limits and refuses any other change                                                                                   | `packages/replica-client/src/relay.ts`, `apps/web/src/lib/devnet/server.ts`                                                    |

Unfreeze is one app on two networks, and the interface does not split them. Market data is live
mainnet: loans, oracles and fix simulations are read from Solana mainnet, and a Fix on a real loan
is signed only by the owner's wallet. Actions in Portfolio and Cover (open a loan, repay, add
collateral, buy and claim cover, get test funds) settle on Solana devnet, in Unfreeze's lending
program and the gap-cover program, with test tokens of no value
([docs/devnet.md](docs/devnet.md)).

<p align="center"><a href="https://unfreeze-market.vercel.app/app/portfolio"><img src="docs/screenshots/account.png" alt="Portfolio, open a loan: Kamino xStocks and Jupiter Lend market cards with their logos, a TSLAx collateral picker, target health 1.20, oracle price, USDC borrow and health on a banded scale" width="85%"></a><br><b>Portfolio</b>: pick a market and an xStock, set a target health, then Deposit and borrow, signed in your wallet and settled on devnet.</p>

## Quick start

Requires Node 22 and pnpm 10. No API key is needed for the main screens: Desk, Position, Fix and
Cover read CoinGecko-derived data from the public recorder, and demo mode needs nothing at all.
The `/api/cg/*` routes need `COINGECKO_API_KEY`.

```sh
git clone https://github.com/Adityaakr/unfreeze-market.git
cd unfreeze-market
pnpm install
pnpm dev                                  # http://localhost:3000, then open /app/desk
```

Check everything:

```sh
pnpm typecheck && pnpm lint && pnpm test  # 271 vitest tests across 7 packages, 5 node:test in apps/web
pnpm build                                # apps/web production build (webpack)
node scripts/smoke.mjs http://localhost:3000   # every page and GET route, plus no-wallet paths
```

### Environment

Copy [`.env.example`](.env.example) to `.env` (repo root) or `apps/web/.env.local`. It holds names
only; never commit values.

| Variable                                                                              | Used by                                                           | Needed for                                                                                |
| ------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `COINGECKO_API_KEY`                                                                   | recorder, web `/api/cg/*` routes, research scripts, `data-checks` | your own recorder, the web app's direct CoinGecko routes, rerunning research. Server-only |
| `DATABASE_URL`                                                                        | recorder                                                          | Postgres for your own recorder                                                            |
| `RECORDER_API_URL`                                                                    | web                                                               | optional; defaults to the public recorder                                                 |
| `SOLANA_RPC_URL`, `NEXT_PUBLIC_SOLANA_RPC_URL`                                        | web, lending, recorder                                            | optional; default public mainnet RPC (rate-limited)                                       |
| `QUOTE_SIGNER_SECRET`, `COVER_FAUCET_SECRET`, `COVER_SETTLER_SECRET`, `COVER_RPC_URL` | cover routes, keeper                                              | signing cover quotes, the demo faucet and settlement on devnet                            |
| `ALERTS_API_URL`, `ALERTS_API_SECRET`                                                 | web, alerts service                                               | the Alerts screen (proxy to `apps/alerts`)                                                |
| `TELEGRAM_BOT_TOKEN`                                                                  | alerts service                                                    | optional Telegram channel; inbox and webhooks work without it                             |
| `HELIUS_API_KEY`, `JUPITER_API_KEY`                                                   | optional                                                          | a paid RPC; higher Jupiter limits                                                         |

Run your own recorder, research or devnet program: [docs/recorder.md](docs/recorder.md#run-locally),
[research/README.md](research/README.md), [docs/cover.md](docs/cover.md#operating-it).

## Architecture

<p align="center"><img src="docs/diagrams/system.svg" alt="CoinGecko API and Solana mainnet feed the recorder and the lending package; the engine computes; the web app serves screens and unsigned transactions; the user's wallet signs; the gap-cover program runs on devnet" width="100%"></p>

<details>
<summary>The same map as a Mermaid flowchart</summary>

```mermaid
flowchart LR
  CG["CoinGecko API"] --> REC["Recorder<br/>(every minute)"]
  SOL["Solana mainnet<br/>Kamino, Jupiter Lend"] --> REC
  SOL --> LEND["packages/lending"]
  REC --> WEB["apps/web<br/>screens + JSON API"]
  LEND --> WEB
  ENG["packages/engine<br/>shadow price, simulator,<br/>fix sizing, cover pricing"] --> WEB
  RES["research/<br/>calibration, gaps"] --> ENG
  WEB -->|unsigned tx, simulated| WAL["User's wallet"]
  WAL -->|fix| SOL
  WAL -->|buy_cover| PROG["gap-cover program<br/>(devnet)"]
  KEEP["keeper"] --> PROG
```

</details>

More in [docs/architecture.md](docs/architecture.md): the data flow from quotes to screens, the
weekend timeline with T1 and T2, the fix transaction sequence, the cover program's state machine,
a table of where every formula lives, and the trust model.

## Data and evidence

Every number has a written method and a script that reproduces it.

**Recorder.** Since Sat 12 Dec 2026 21:06 UTC (inside the first weekend freeze) it stores, every
minute from Friday 19:00 to Monday 10:30 ET, every shadow-price input quote, the price each of the
24 stock oracles is using, and every open loan in the stock markets, for 13 stocks. Schema, units
and the read API: [docs/recorder.md](docs/recorder.md).

**Shadow price, checked on a recorded minute.** NVDA at Sat 12 Dec 2026 20:50 UTC: S = 127.970,
band 127.940 to 128.230 (0.23%), grade A, 146 live sources (dropped: 63 stale, 11 anomalous,
2 thin pools, 4 without weight); 88% of the weight on perps, whose index median was 128.04
(`packages/engine/test/fixtures/nvda-2026-12-12.json`).

**Loan reads reconcile with the protocols** (`pnpm --filter @unfreeze/lending reconcile`, 12 Dec 2026):

| Market                               | Loans | Sum of loan debt | Market's reported borrow | Difference               |
| ------------------------------------ | ----- | ---------------- | ------------------------ | ------------------------ |
| Kamino xStocks                       | 6,423 | $5,871,980       | $5,871,932               | 0.001%                   |
| Kamino Sentora xStocks               | 80    | $4,594,183       | $4,594,191               | 0.000%                   |
| Kamino Opening Bell                  | 14    | $2,520,563       | $2,520,513               | 0.002%                   |
| Kamino STRCx                         | 285   | $83,192          | $83,192                  | 0.001%                   |
| Jupiter Lend vaults 77-84 (8 vaults) | 3,444 | 2,761,946        | 2,761,961                | at most 0.003% per vault |

All 47 sampled loans' LTVs matched each protocol's own API within 0.1 percentage points (largest
difference 0.001 pp). Details: [docs/lending.md](docs/lending.md#reconciliation-pnpm---filter-unfreezelending-reconcile-passes).

**Calibration over 75 weekends** (10 xStocks, July 2025 to December 2026,
[`research/scripts/calibration.ts`](research/scripts/calibration.ts)). Median absolute error
against the Monday open:

| Hours before T2 | Shadow price | Frozen price |
| --------------- | ------------ | ------------ |
| 0-1             | 0.38%        | 0.95%        |
| 2-4             | 0.54%        | 0.95%        |
| 8-16            | 0.76%        | 0.94%        |
| 16-24           | 0.96%        | 0.95%        |

On a typical weekend the token-only shadow price is level with the frozen price until Monday's
pre-market and halves the error in the final hours; on a large weekend it is the only price that
moves. The probabilities are calibrated: events
predicted at 10% happened 10.2% of the time at T2 (90% interval 7.8-12.9%), leave-one-weekend-out.
The live shadow price adds equity perps; [Results](#results) scores past weekends with them.

**Ten years of weekend gaps** ([`research/scripts/gaps.ts`](research/scripts/gaps.ts)) price
the cover. Out of sample (448 weekends before the xStocks launch predicting the 75 after), the
1%, 5% and 10% downside quantiles were breached 0.3%, 4.5% and 9.2% of the time over 750
stock-weekends.

**Replays of November** ([`research/scripts/replay.ts`](research/scripts/replay.ts)):
the Nov 7-8 drop, the rally then reversal of Nov 14-15, and the Nov 23 pre-open jump, with the
price each Kamino market actually used hour by hour. Charts:
[drop](research/charts/replay-2026-11-07-drop.svg),
[rally](research/charts/replay-2026-11-14-rally.svg),
[pre-open](research/charts/replay-2026-11-23-preopen.svg),
[calibration error](research/charts/calibration-error.svg),
[reliability](research/charts/calibration-reliability.svg),
[gap histograms](research/charts/gaps-histograms.svg).

**Fixes simulate during the freeze.** On Sat 12 Dec 2026 21:30 UTC, repay and repay-with-collateral
both passed `simulateTransaction` on mainnet for a Kamino NVDAx loan and a Jupiter Lend NVDAx loan;
add-collateral was refused correctly for a wallet without the token.

**Cover on devnet.** The first purchase: NVDA, 10,000 USDC notional, 5% strike, 10% width, premium
59.17 USDC priced from 523 weekend gaps (P(any payout) 2.3%),
[policy transaction](https://explorer.solana.com/tx/2yM6Y1F5GA8ZcMA3isx3wituyvgHhScfPBUrQAQGR7NGcmdshCHiMkWnLTSyktt5c57ZJF7ugkKo9qxefXAgPhdy?cluster=devnet).

**Live weekend, 11-14 Dec 2026.** The called shot, its Bitcoin timestamp and the score at both
reopens are in [This weekend, live](#this-weekend-live-11-14-dec-2026)
([`research/scripts/forecast.ts reconcile`](research/scripts/forecast.ts) wrote
[`called-shot-2026-12-14.json`](research/out/called-shot-2026-12-14.json) after T2).
[`research/scripts/live-weekend.ts`](research/scripts/live-weekend.ts) writes the full weekend
report ([`live-2026-12-11.json`](research/out/live-2026-12-11.json), interim, written after T1).

## Repo map

| Path                                                   | What                                                                                                                                                       | Doc                                                                                                                  |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| [`apps/web`](apps/web)                                 | Next.js 16 site, the app under `/app`, JSON API under `/api`                                                                                               | [desk](docs/desk.md), [fix and cover](docs/fix-cover.md), [design system](docs/design-system.md), [API](docs/api.md) |
| [`apps/recorder`](apps/recorder)                       | Minute recorder into Postgres with a read-only API (Railway)                                                                                               | [recorder](docs/recorder.md)                                                                                         |
| [`apps/alerts`](apps/alerts)                           | Alert rules, evaluator, Telegram and webhooks (Railway)                                                                                                    | [alerts](docs/alerts.md)                                                                                             |
| [`packages/engine`](packages/engine)                   | Pure functions with `decimal.js`: shadow price, calendar, health, probability, cost, fix sizing, lender measures, cover pricing                            | [engine](docs/engine.md)                                                                                             |
| [`packages/coingecko`](packages/coingecko)             | Server-only CoinGecko Pro client, REST and WebSocket                                                                                                       | [data checks](docs/data-checks.md)                                                                                   |
| [`packages/lending`](packages/lending)                 | Kamino and Jupiter Lend readers, oracle state, Token-2022 multipliers, fix builders                                                                        | [lending](docs/lending.md)                                                                                           |
| [`programs/gap-cover`](programs/gap-cover)             | Anchor program for weekend gap cover (devnet)                                                                                                              | [cover](docs/cover.md)                                                                                               |
| [`packages/cover-client`](packages/cover-client)       | Client, quote signer, devnet scripts, keeper                                                                                                               | [cover](docs/cover.md)                                                                                               |
| [`programs/replica-lending`](programs/replica-lending) | Anchor lending program behind Portfolio (devnet): each real market's risk parameters, freezing on the real oracle's schedule                               | [devnet](docs/devnet.md)                                                                                             |
| [`packages/replica-client`](packages/replica-client)   | Client for it: transaction builders, the relay that checks a signed transaction against its server-issued ticket, the faucet, the keeper                   | [devnet](docs/devnet.md)                                                                                             |
| [`research`](research)                                 | Replays, calibration, weekend gaps; derived datasets and charts                                                                                            | [research](docs/research.md)                                                                                         |
| [`docs`](docs)                                         | Per-area docs, [architecture](docs/architecture.md), [references](docs/references.md), [decisions](docs/decisions.md), [diagrams](docs/diagrams/README.md) |                                                                                                                      |

## Tests

| Suite                                                  | Count                                | Run                                           |
| ------------------------------------------------------ | ------------------------------------ | --------------------------------------------- |
| `@unfreeze/engine`                                     | 91                                   | `pnpm --filter @unfreeze/engine test`         |
| `@unfreeze/coingecko`                                  | 61                                   | `pnpm --filter @unfreeze/coingecko test`      |
| `@unfreeze/replica-client`                             | 34                                   | `pnpm --filter @unfreeze/replica-client test` |
| `@unfreeze/cover-client`                               | 27 (3 need the built program, below) | `pnpm --filter @unfreeze/cover-client test`   |
| `@unfreeze/lending`                                    | 22                                   | `pnpm --filter @unfreeze/lending test`        |
| `@unfreeze/recorder`                                   | 19                                   | `pnpm --filter @unfreeze/recorder test`       |
| `@unfreeze/alerts`                                     | 12                                   | `pnpm --filter @unfreeze/alerts test`         |
| `programs/gap-cover` (LiteSVM on the real `.so`)       | 13                                   | `cd programs/gap-cover && cargo test`         |
| `programs/replica-lending` (LiteSVM on the real `.so`) | 16                                   | `cd programs/replica-lending && cargo test`   |
| `apps/web` end to end (Playwright, desktop and phone)  | desk, fix, cover and devnet specs    | `pnpm --filter @unfreeze/web test:e2e`        |

GitHub Actions ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs typecheck, lint, the
vitest suites and the web build on every push and pull request; the two Rust suites run locally,
because they need the SBF toolchain and the built `.so`.

The 3 cover-client program tests load `programs/gap-cover/target/deploy/gap_cover.so`, which
is not in git: run `cargo build-sbf --arch v3` in `programs/gap-cover` first, or they are skipped
(a fresh clone shows 268 passed, 3 skipped). The devnet e2e spec drives every Portfolio and Cover
flow with a fresh wallet against a deployment: test funds, deposit and borrow on both markets, the
three fixes, buying cover, the relay refusing a tampered transaction and accepting a wallet-added
priority fee. Engine tests run on recorded inputs (the NVDA freeze minute, the NVDAx multiplier, Forward
Industries holdings) with hand-checked numbers. The e2e suite also asserts that no API response
carries a CoinGecko key. Counts as of 15 Dec 2026.

## Security model and stated trust

- **Keys stay on servers.** The CoinGecko key lives only in server environments (recorder, web
  route handlers marked `server-only`, research), and `@unfreeze/coingecko` throws if loaded in a
  browser. Playwright asserts that no page or API response carries it. `.env.example` has no
  values, and the history is secret-scanned before every push.
- **No custody, no mainnet signing.** Unfreeze holds no funds. Fixes are unsigned transactions for
  the loan owner's wallet, shown only after a passing simulation, and rebuilt if older than 20 s (with a swap) or 60 s.
  Swap legs cap slippage at 50 bps and refuse more than 2% impact or a quote more than 1.5% from
  the shadow price.
- **Signed quotes.** Gap cover is bought only with a quote signed by the pool's quote signer; the
  program verifies the Ed25519 signature on chain, binds it to the buyer, and burns its nonce.
- **Devnet relay with tickets.** Portfolio transactions are built by the server and returned with
  an HMAC ticket over their intent (fee payer and instructions). The relay sends a signed
  transaction only if it still matches: a wallet may add its own priority fee or compute limit, but
  any other change is refused ([docs/devnet.md](docs/devnet.md#relay-and-faucet)).
- **Fully collateralised cover.** Open policies' maximum payouts never exceed pool capital, each
  stock has a cap, and deposits and withdrawals wait while a series is active.
- **Stated trust: the settler.** On devnet a settler key posts the reference close and settlement
  price it reads from Kamino's mainnet oracle. That is a trusted role, and the Cover screen says
  so. Production would read the oracle account on chain. If the settler never acts, the admin can
  void the series two days later and premiums are refunded. An independent review of the program
  found one high, two medium and three low issues; all are fixed ([docs/cover.md](docs/cover.md#review)).
- **Not advice.** Unfreeze measures risk; every screen says so.

## Limitations

- **Two histories.** The [results](#results) use perp candles read from the exchanges. The
  calibration, the replays and the 95% bands on live rows still use Solana pool prices only, because
  CoinGecko serves no history for equity perps.
- **T1 reference is a proxy** in the calibration: the token price in the first hour after Sunday
  20:00 ET, because historical overnight-session prints are not available.
- **Small samples where they are small.** CRCL has under 100 weekends and is marked low sample;
  every probability shows its sample size and a Student-t fit beside it.
- **Treasury-company model** (used only when market weight is under $250k) assumes the premium to
  NAV holds over the weekend and ignores debt; it is capped at grade B and labelled as a model.
- **Portfolio and Cover settle on devnet**, in Unfreeze's own lending program and the gap-cover
  program, with test tokens and a trusted settler. Mainnet is read-only, apart from the Fix a loan
  owner signs.
- **Oracles can change.** If a market adopts a weekend feed (Chainlink 24/7 launched with Aave on
  Oct 29, 2026), Unfreeze detects a moving oracle and switches that market to lag mode
  automatically, but the cliff story then no longer applies to it.

## Roadmap

1. Rerun the full weekend report for 11-14 Dec 2026 after T2 (`research/scripts/live-weekend.ts`; the called shot is already scored at both reopens).
2. Cover settlement from the oracle account on chain instead of a settler key, then mainnet.

## For agents

This repository and the live app are built to be read by agents as well as people.

- [`AGENTS.md`](AGENTS.md): layout, commands, invariants, how to verify any number end to end.
- [`llms.txt`](llms.txt) (also at [`/llms.txt`](https://unfreeze-market.vercel.app/llms.txt)) and
  [`/llms-full.txt`](https://unfreeze-market.vercel.app/llms-full.txt) with every doc in one file.
- [`/openapi.json`](https://unfreeze-market.vercel.app/openapi.json) and [docs/api.md](docs/api.md):
  the public JSON API. No key; every figure carries its formula, inputs and sources.
- [docs/architecture.md](docs/architecture.md#where-each-formula-lives): where every formula lives.
- [`research/out/evidence-2026-12-14.json`](research/out/evidence-2026-12-14.json): every claim
  about this weekend with its value, source and a command that checks it. Start there to audit the
  called shot; the [check-it-yourself block](#this-weekend-live-11-14-dec-2026) runs with `curl`
  and `jq` alone.
- Each `research/out/*.json` names the script that wrote it in `meta.script`; rerun it and diff.

## Credits and references

Built for [Long Tail](https://superteam.fun/earn/hackathon/long-tail), the CoinGecko API x
Superteam Solana hackathon, Trading & Financial Markets track, between 1 and 15 December 2026.

- Market data: [CoinGecko API](https://www.coingecko.com/en/api) (Analyst plan). Daily stock bars:
  Yahoo Finance chart API (research only; derived gaps committed, no raw prices).
- Lending: [Kamino](https://docs.kamino.com) (`@kamino-finance/klend-sdk`),
  [Jupiter Lend](https://developers.jup.ag/docs/lend) (`@jup-ag/lend`, `@jup-ag/lend-read`),
  [Jupiter Swap API](https://developers.jup.ag). Tokenized stocks:
  [xStocks](https://docs.xstocks.fi). Oracles: [Chainlink](https://docs.chain.link/data-feeds/tokenized-equity-feeds).
- Solana: [`@solana/kit`](https://github.com/anza-xyz/kit), Solana wallet adapter,
  [Anchor](https://www.anchor-lang.com), [LiteSVM](https://github.com/LiteSVM/litesvm).
- Diagrams: [roughjs](https://github.com/rough-stuff/rough) and Excalifont from
  [Excalidraw](https://excalidraw.com).
- Every source on the problem: [docs/references.md](docs/references.md).

Code is released under the [MIT licence](LICENSE). Logos, fonts and template artwork belong to
their owners.

Unfreeze measures risk; it is not financial advice. Data by CoinGecko API.
