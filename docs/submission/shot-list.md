# Demo video: recording shot list and script

The video is the called shot (storyboard: 13 Dec 2026, from the owner). It runs 3:00 at most, has
on-screen captions and no voiceover, and leaves gap cover out. Every number in a caption comes from
the recorder, the forecast reconciliation or a replay script. A `{…}` placeholder is filled from
the source named next to it once tonight's data exists.

Record each shot below as its own clip. Use 1440×900 or larger, a clean browser profile, no
bookmarks bar and the system clock visible where a shot says so. Keep two to three seconds of
still screen before and after each action, because the edit trims there.

App: https://unfreeze-market.vercel.app · Recorder: https://recorder-production-0e34e716.up.railway.app

## Before recording

1. **Dedicated RPC (strongly advised).** On the public mainnet RPC the Markets and Asset screens
   can show "Oracle prices from the recorder's latest minute read … the direct chain read is still
   loading." That banner is correct, but it is noise on camera. Set `SOLANA_RPC_URL` and
   `NEXT_PUBLIC_SOLANA_RPC_URL` on Vercel to a Helius URL and redeploy (docs/deploy.md).
2. **Your own loan (shots 1 and 4).** Open a small stock-backed loan with your own wallet on
   Kamino or Jupiter Lend, for example $20 of NVDAx collateral with USDC borrowed. Keep around
   $5 of USDC in the wallet so "Repay from wallet" can pass. Write the wallet address here:
   `{OWNER_WALLET}`. If you open no loan, use the real Kamino loan
   `UnsfpGYSj9aBBtvE4Bvn7XHMmv8C258rJr28pKuuSYR` (276,643 USDC debt on NVDAx) for shots 1 and 2,
   and record shot 4 up to the wallet prompt only.
3. **Wallet.** Phantom or Solflare on **mainnet**, with only that wallet's account visible.

## Timeline at a glance

| #   | Time      | Beat              | Screen                                                             |
| --- | --------- | ----------------- | ------------------------------------------------------------------ |
| 1   | 0:00-0:12 | One real loan     | Split screen: lending app beside Unfreeze Position                 |
| 2   | 0:12-0:35 | Why they disagree | Asset page NVDA with the Sources panel and the shadow price drawer |
| 3a  | 0:35-0:50 | The call, stamped | Called shot hash row, X post, memo transaction on Solscan          |
| 3b  | 0:50-1:10 | The reopen        | Called shot chart: countdown to zero, oracle snaps to our line     |
| 4   | 1:10-1:45 | One tap to fix it | Alerts inbox, Blink in dial.to, wallet signs, loan re-read         |
| 5a  | 1:45-2:05 | Scale             | Lender view, all stock markets                                     |
| 5b  | 2:05-2:40 | History           | Replay Nov 7-8 with the scrubber                                   |
| 6   | 2:40-3:00 | Close             | Data sources page (endpoint list), then the live link              |

## Shots

### 1. One real loan (0:00-0:12)

- **Left half:** the lending app showing your loan. Kamino: https://app.kamino.finance (connect,
  then open your xStocks market position). Jupiter Lend: https://jup.ag/lend (connect, then
  open your vault position). The app shows the loan healthy at Friday's price.
- **Right half:** https://unfreeze-market.vercel.app/app/position?wallet={OWNER_WALLET}. Wait
  for the "Stock-backed loans" table to fill. Hover the loan row so "Health now", "At shadow" and
  "Liquidation by T2" are visible.
- Record it while the oracles are frozen (before Mon 14 Dec 06:30 IST). Both windows are side by
  side on one screen, recorded together.
- Caption: "Same loan. Same minute. The lending app prices it at Friday's close. Unfreeze prices
  it where the market is trading now."

### 2. Why they disagree (0:12-0:35)

- https://unfreeze-market.vercel.app/app/desk/NVDA, during the freeze (any time before Mon
  06:30 IST).
- 0:12 Hold on the hero: shadow price, the gap to the frozen oracle and grade A.
- 0:17 Click the big shadow price. Its drawer opens with the formula, inputs, sources and time.
  Hold 3 s, then close it.
- 0:23 In the **Sources** panel, click **Perps**, then **Venues**, then **Pools** (about 3 s
  each) so the CoinGecko perps, exchange tickers and Solana pools scroll by with their weights.
- 0:32 Point the cursor at the "Data by CoinGecko API" mark.
- Captions: "Lending oracles hold Friday's close from Fri 20:00 ET to the reopen." ·
  "The tokens and the equity perps keep trading. CoinGecko sees all of it." · "{N} live quotes →
  one shadow price, band {low}-{high}, grade A" (from the hero and the drawer at recording time).

### 3a. The call, stamped before the reopen (0:35-0:50)

- At or after the cut-off (Mon 14 Dec 05:45 IST = Sun 19:15 ET), open
  https://unfreeze-market.vercel.app/app/called-shot. The proof row shows "Locked · sha256 …".
- Click **Copy post**. The drawer shows the post. Click **Open in X** and post it.
- Click **Stamp forecast**. Your wallet signs one SPL Memo transaction carrying the hash. Open
  the memo on Solscan and record the memo line beside the timestamp.
- Add the memo signature and the X post URL to `apps/web/src/data/called-shot.json` under the
  cut-off key (docs/called-shot.md, step 2), or send them to me and I will. The page then shows
  "Hash verified on chain".
- Record: the X post with its time, Solscan with its block time, and the page's hash row. Both
  timestamps must read before 06:30 IST.
- Caption: "05:45 IST: we froze the price each oracle would print, hashed the file and put the
  hash on Solana. 45 minutes before the reopen."

### 3b. The reopen (0:50-1:10)

- Keep https://unfreeze-market.vercel.app/app/called-shot open from 06:15 to 07:45 IST with
  the system clock visible. The status line counts "Reopen in …" down to zero. At 06:30 IST
  Jupiter Lend's feed prints, and the frozen oracle line on the chart snaps onto our line.
- One continuous screen recording of the whole window is the safest way to get this. The edit
  speeds up the wait and slows down the snap.
- Fallback if the live moment is missed: after the reopen, press **Play** on the same chart. It
  runs from the cut-off, slows for the last minutes and holds 900 ms when the oracle snaps.
- Caption, filled after 08:00 IST from `/api/forecast/reconcile` (or
  `research/out/called-shot-2026-12-14.json`): "NVDA: we called {call}. The oracle printed
  {print}. Miss {err}%. The frozen price missed by {frozenErr}%." If tonight is quiet, the caption
  says so plainly ("a quiet weekend: the call was within {err}%"). The November replay in shot 5b
  carries the drama.

### 4. One tap to fix it (1:10-1:45)

- https://unfreeze-market.vercel.app/app/alerts?wallet={OWNER_WALLET}. Create a rule ("health
  at shadow below 1.25" or the closest preset), then press **Send test** so an alert lands in the
  inbox.
- In the inbox item, click **Sign the fix (Blink)**, or click **Open in dial.to** on the Blink
  preview. dial.to shows the Unfreeze Blink card with three buttons.
- Connect the wallet that owns the loan and press **Repay from wallet**. The wallet shows the
  simulated transaction. Sign it on mainnet.
- Go back to https://unfreeze-market.vercel.app/app/position?wallet={OWNER_WALLET} (or the Fix
  screen's "after" panel) and show the loan re-read from chain: health before and after, plus
  the signature on Solscan.
- Captions: "The alert carries a Solana Action." · "The fix is sized to health 1.25 at the
  conservative shadow price and simulated on mainnet before you sign." · "Your wallet signs. The
  server never does."

### 5a. Scale (1:45-2:05)

- https://unfreeze-market.vercel.app/app/lender?market=all, recorded during the freeze.
- Hold on the headline numbers (total debt, debt at risk, watch list), then open the "Debt at
  risk" drawer for 3 s. Scroll to the −5/−10/−20% shortfall scenarios.
- Caption (values at recording time): "{loans} stock-backed loans, ${debt} of debt across Kamino
  and Jupiter Lend. ${watch} on the watch list at the shadow price." On 13 Dec 10:49 UTC it read
  3,005 loans, $15.73M debt, $2.01M on the watch list (335 loans) and $996 at risk (7 loans).

### 5b. History (2:05-2:40)

- https://unfreeze-market.vercel.app/app/replay. The **Nov 7-8** tab is the default.
- 2:05 Hold the four tiles: Friday close $186.64, Monday open $173.07 (gap −7.27%), shadow at T1
  $182.24, shadow at T2 −0.20% from the open against −7.56% for the frozen price.
- 2:13 Scroll to "Oracle against shadow, every 5 minutes". Drag the slider from Friday to Sunday
  afternoon, then press **Play** through T1 and T2. The shadow falls while the oracle line stays
  flat, then the oracle steps down at T2.
- 2:30 Scroll to "Each loan's health at both prices" for 3 s.
- Captions: "7-8 Nov 2026: Nvidia fell 7.27% over the weekend." · "Kamino's oracle held $187.22 for 65
  hours." · "At the open our price was 0.20% from the print. The frozen price was 7.56%
  off." (all from `apps/web/src/data/replay/2026-11-07-drop.json`, made by `research/scripts/replay.ts`).

### 6. Close (2:40-3:00)

- https://unfreeze-market.vercel.app/app/coingecko. Scroll the endpoint list slowly (every
  CoinGecko endpoint in use, a sanitised live sample of each, the call budget).
- End card (made in the edit): "Unfreeze · unfreeze-market.vercel.app · Data by CoinGecko API ·
  Measures risk; not financial advice."

## What to send back

The clips (any format), `{OWNER_WALLET}`, the X post URL, the memo signature and the fix
signature. The edit uses only these clips plus title and caption cards.

## The cut as built (14 Dec 2026)

`firstmate/data/uf-submission/video/unfreeze-demo.mp4`: 2:52, 1920×1080, 30 fps, H.264, silent
stereo track, captions burned in. No memo transaction or X post was made before the reopen, so the
proof shown is the hash row on the page, which the recorder stored at 00:15:45 UTC. The owner opened
no loan, so the fix is shown up to "Build and simulate" on a real MSTRx loan; nothing is signed on
camera.

| Time      | Footage                                                                             | Source                             |
| --------- | ----------------------------------------------------------------------------------- | ---------------------------------- |
| 0:00-0:04 | Title card                                                                          | edit                               |
| 0:04-0:17 | Position, real Kamino NVDAx loan (health 1.404 at Kamino's price, 1.411 at shadow)  | live app, 14 Dec 04:0x UTC         |
| 0:17-0:37 | Asset NVDA: shadow price drawer, sources by perps, venues and pools                 | live app, 14 Dec                   |
| 0:37-0:45 | Called shot at the lock, "Reopen in 44m", hash row                                  | uf-calledshot recording, 05:46 IST |
| 0:45-1:00 | Called shot chart at 06:41 IST: oracle at $128.14, then printing $129.01            | uf-calledshot recording, 06:41 IST |
| 1:00-1:28 | Result (median miss 0.36% against 0.56%) and the snap played back                   | live app, 14 Dec                   |
| 1:28-1:55 | Alerts on a real MSTRx loan with the Blink, then the Fix screen's three sized fixes | live app, 14 Dec                   |
| 1:55-2:09 | Lender view, all stock markets, total-debt drawer, shortfall scenarios              | live app, 14 Dec                   |
| 2:09-2:34 | Replay 7-8 Nov: tiles, scrubber, play through T1 and T2                             | live app                           |
| 2:34-2:47 | Data sources: every CoinGecko endpoint                                              | live app                           |
| 2:47-2:52 | End card: link, attribution, not financial advice                                   | edit                               |

Captions use only the reconciliation (`research/out/called-shot-2026-12-14.json`), the replay data
(`apps/web/src/data/replay/2026-11-07-drop.json`) and figures on screen in the same shot. The
recording and edit scripts are in `firstmate/data/uf-submission/video/scripts/` (`rec.mjs`: CDP
screencast of the live app; `edit.mjs`: caption cards and the ffmpeg cut).

## Voiceover cut (14 Dec 2026)

`firstmate/data/uf-submission/video/unfreeze-demo-vo.mp4`, 2:57, with the narration script in
`unfreeze-demo-vo.txt` beside it. It reorders the same footage as problem, 7-8 Nov replay, the
locked call (timestamped on Bitcoin through OpenTimestamps), the reopen and result, the weekend
price and grade, the track record, the fix and CoinGecko data, then a 36-second animated closing (an HTML page rendered frame by frame, synced to the
narration's word timings; `scripts/close-anim.html`, `scripts/render-anim.mjs` beside the video), opening on an animated
mark (`scripts/title-anim.html`; the symbol is `brand/unfreeze-mark.svg`, three indigo quarter-discs, the
frozen markets, and one live purple-to-blue circle, the price that keeps trading) and ending on a silent end card with the URL. Every segment is
normalised to TV-range BT.709 before the join, so screencast and clip footage share one colour range: what Unfreeze
does, the market size ($2.71B of tokenized stocks, weekend volume 42% of weekdays, per CoinGecko;
$15.8M borrowed across 3,002 loans on Kamino and Jupiter Lend) and who uses it. The voice is Kokoro-82M
`af_heart`, run locally, one sentence per take; captions are the spoken sentences. The mix is
loudness-normalised to -16 LUFS with a peak of -4.1 dBFS. A whisper transcript of the voice track
matched the script.
