import { Alerts } from "./alerts";
import { readEnv } from "./config";
import { createPool, migrate } from "./db";
import { inFreezeWindow } from "./schedule";
import { startServer } from "./server";
import { Telegram } from "./telegram";

const env = readEnv();
const db = createPool(env.databaseUrl);
const args = new Set(process.argv.slice(2));
const log = (o: object) => console.log(JSON.stringify({ at: new Date().toISOString(), ...o }));

const applied = await migrate(db);
if (applied.length) log({ migrated: applied });

const tg = new Telegram(env.telegramToken);
await tg.init().catch((e: unknown) => log({ telegram: `disabled: ${e instanceof Error ? e.message : String(e)}` }));
const alerts = new Alerts(db, env, tg);

if (args.has("--once")) {
  log({ run: await alerts.run() });
  await db.end();
  process.exit(0);
}

const server = startServer(alerts, env.port, env.apiSecret);
if (!env.apiSecret) log({ warning: "ALERTS_API_SECRET is empty: the API is open (local use only)" });
log({ telegram: tg.enabled ? `@${tg.username}` : "off (no TELEGRAM_BOT_TOKEN)" });
void tg.poll((m) => alerts.onTelegram(m));

// Every minute inside the freeze window (Fri 19:00 ET to Mon 10:30 ET), every OFF_HOURS_EVERY_MIN otherwise.
let lastMinute = 0;
setInterval(() => {
  const now = new Date();
  const idx = Math.floor(now.getTime() / 60_000);
  const every = inFreezeWindow(now) ? 1 : env.offHoursEveryMin;
  if (idx === lastMinute || idx % every !== 0) return;
  lastMinute = idx;
  alerts
    .run(now)
    .then((s) => log({ run: s }))
    .catch((e: unknown) => log({ error: e instanceof Error ? e.stack : String(e) }));
}, 5_000);

for (const sig of ["SIGTERM", "SIGINT"] as const)
  process.on(sig, () => {
    tg.stop();
    server.close();
    void db.end().finally(() => process.exit(0));
  });
