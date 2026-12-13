import { readEnv } from "./config";
import { createPool, migrate } from "./db";
import { maybeForecast } from "./forecast";
import { Recorder } from "./recorder";
import { startServer } from "./server";

const env = readEnv();
const db = createPool(env.databaseUrl);
const args = new Set(process.argv.slice(2));

const applied = await migrate(db);
if (applied.length) console.log(`[db] applied ${applied.join(", ")}`);
if (args.has("--migrate")) {
  await db.end();
  process.exit(0);
}

const recorder = new Recorder(db, { ...env, enableWs: env.enableWs && !args.has("--once") });

function log(s: unknown): void {
  console.log(JSON.stringify({ at: new Date().toISOString(), ...(s as object) }));
}

if (args.has("--once")) {
  const s = await recorder.tick(new Date(), "manual");
  log(s);
  recorder.stop();
  await db.end();
  process.exit(s.errors.length ? 1 : 0);
}

startServer(db, recorder, env.port);

let lastRun = 0;
let busy = false;
async function loop(): Promise<void> {
  const now = new Date();
  const mode = recorder.mode(now, recorder.remaining);
  const every = mode === "freeze" ? 1 : env.offHoursEveryMin;
  const minuteIdx = Math.floor(now.getTime() / 60_000);
  if (!busy && minuteIdx !== lastRun && minuteIdx % every === 0) {
    lastRun = minuteIdx;
    busy = true;
    try {
      log(await recorder.tick(now, mode));
    } catch (e) {
      log({ error: e instanceof Error ? e.stack : String(e) });
    } finally {
      busy = false;
    }
  }
}
// The called shot: store the forecast once the cut-off minute is recorded (docs/called-shot.md).
let forecasting = false;
setInterval(() => {
  if (forecasting) return;
  forecasting = true;
  maybeForecast(db, new Date())
    .then((r) => r && log({ forecast: r }))
    .catch((e: unknown) => log({ forecastError: e instanceof Error ? e.stack : String(e) }))
    .finally(() => {
      forecasting = false;
    });
}, 20_000);

// Check every 5s; a tick starts in the first seconds of each due minute.
setInterval(() => void loop(), 5_000);
void loop();

for (const sig of ["SIGTERM", "SIGINT"] as const) {
  process.on(sig, async () => {
    recorder.stop();
    await db.end().catch(() => undefined);
    process.exit(0);
  });
}
