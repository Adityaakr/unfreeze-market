# Alerts and the Solana Action (Blink)

Live: screen https://unfreeze-market.vercel.app/app/alerts · Action https://unfreeze-market.vercel.app/api/actions/fix · service https://alerts-production-49a20eb9.up.railway.app/health

A borrower sets a line such as "projected health under 1.10". A server job checks it every minute
of the freeze; when it fires, a Telegram message, a webhook post and an in-app inbox entry each carry
a Solana Action link that opens the prebuilt fix for signing.

## Pieces

| Piece | Where | What |
|---|---|---|
| Alerts service | `apps/alerts` (Railway service `alerts`, project `unfreeze`) | Rules, evaluator job, Telegram bot, webhook sender, HTTP API. Own tables (`alert_rules`, `alert_events`, `alert_runs`, `alert_schema_migrations`) in the recorder's Postgres; never writes the recorder's tables. |
| Alerts screen | `apps/web` `/app/alerts?wallet=` | New rule, rules with test/delete, inbox, live Blink preview. |
| Alerts proxy | `apps/web` `/api/alerts`, `/api/alerts/[id]`, `/api/alerts/[id]/test` | Forwards to the service with `ALERTS_API_SECRET` (the Postgres has no public proxy). |
| Solana Action | `apps/web` `GET/POST/OPTIONS /api/actions/fix`, `/api/actions/fix/icon` | Blink card per loan and the fix transaction for the signer. |
| actions.json | `apps/web` `/actions.json` | Maps `/app/fix` links to `/api/actions/fix`, so a shared Fix link unfurls as a Blink. |

## Rules

| Metric | Fires when | Value |
|---|---|---|
| `health_shadow` | value < line (default 1.10) | health at the CoinGecko shadow price |
| `health_conservative` | value < line | health at the band low |
| `p_liq` | value > line (default 10%) | max(P by T1, P by T2) |

A rule watches one loan or the worst loan of the wallet. The job reads each watched wallet once
per pass from the web app's `GET /api/position?wallet=&mode=live` (recorder shadow prices +
chain reads + `@unfreeze/engine`, the exact numbers the Position screen shows). It fires once on
crossing, reminds every `REMIND_HOURS` (6) while still past the line, and re-arms with a "back on
the safe side" note once the value is 0.02 past the line on the safe side. Grade C shadows and
recorded-snapshot fallbacks never fire. Cadence: every minute Fri 19:00 ET to Mon 10:30 ET, every
`OFF_HOURS_EVERY_MIN` (5) otherwise. Limits: 20 rules per wallet, 2,000 in all.

Anyone may set a rule on any wallet (loans are public). The creator gets a manage token, kept in
the browser's localStorage, which test and delete need. Rule listings never show the webhook URL
or the Telegram chat.

## Channels

- **Inbox** (always): `alert_events`, shown on `/app/alerts?wallet=`, with "Sign the fix (Blink)" and
  "Open in Fix" buttons. No setup.
- **Webhook** (optional per rule): JSON POST with `text` (Slack) and `content` (Discord) plus the
  rule, loan, value and links. https only; private, loopback and internal hosts refused, also after DNS
  resolution; 5 s timeout; no redirects.
- **Telegram** (optional, needs a bot token; unit-tested against a stubbed Bot API): plain message with "Sign the fix (Blink)" and "Open in
  Unfreeze" buttons. Linking: the rule's answer carries `t.me/<bot>?start=<code>`; the bot long-polls
  and ties the chat to the rule on `/start <code>`. `/rules` lists, `/stop` unlinks.

### One-step Telegram setup

1. In Telegram, message @BotFather, send `/newbot`, pick a name; copy the token.
2. `railway variables --service alerts --set TELEGRAM_BOT_TOKEN=<token>` (the service restarts and
   logs `telegram: @<bot>`). The Alerts screen then offers "Connect Telegram".

## Solana Action

`GET /api/actions/fix?wallet=&loan=&target=1.25` returns the Action card: title, description with
health at the shadow price, the band low and the frozen oracle, odds of liquidation, a generated
SVG image (`/api/actions/fix/icon`, plain SVG text, no server-side rendering), and one button per feasible fix sized from live data ("Repay 2.51
USDC", "Sell 0.0587 MSTRx, repay", "Add 0.1239 MSTRx"). Without `wallet` the card is generic and
the POST uses the signer's riskiest loan. If live numbers take more than 9 s, the generic card is
returned and the fix is sized on the button press.

`POST /api/actions/fix?...&kind=repay-from-wallet|repay-with-collateral|add-collateral` with
`{"account": "<signer>"}` builds the same transaction as the Fix screen (`buildFixTx`: re-read
from chain, `@unfreeze/lending` builder, mainnet simulation, guards) and returns
`{type: "transaction", transaction, message, links.next}` (inline "completed" card). Refusals are
`{message}` with 4xx: signer is not the loan owner (403), simulation failed or a guard refused (422), RPC busy after one retry (503).
The server never signs. Headers: CORS for Blink clients, `X-Action-Version: 2.4`,
`X-Blockchain-Ids: solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp`.

Open any loan as a Blink: `https://dial.to/?action=solana-action:<urlencoded action URL>&cluster=mainnet`
(the Alerts screen has "Open in dial.to" and "Copy share link").

## Env

| Where | Name | Value |
|---|---|---|
| alerts (Railway) | `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` |
| alerts | `WEB_URL` | `https://unfreeze-market.vercel.app` |
| alerts | `ALERTS_API_SECRET` | shared secret (also on Vercel) |
| alerts | `TELEGRAM_BOT_TOKEN` | optional |
| web (Vercel) | `ALERTS_API_URL` | the alerts service URL |
| web | `ALERTS_API_SECRET` | same secret |

## Local

```sh
createdb uf_alerts_local
DATABASE_URL=postgres:///uf_alerts_local PORT=8095 WEB_URL=http://localhost:3000 ALERTS_API_SECRET=dev pnpm --filter @unfreeze/alerts start
# apps/web/.env.local: ALERTS_API_URL=http://localhost:8095 ALERTS_API_SECRET=dev
pnpm dev   # /app/alerts
curl -X POST localhost:8095/api/run -H 'x-alerts-secret: dev'   # one evaluation pass now
```

Tests: `pnpm --filter @unfreeze/alerts test` (fire/remind/re-arm, loan pick, grade C, p_liq, message
and links, webhook guard, schedule).
