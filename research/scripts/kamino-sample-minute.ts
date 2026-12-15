// When inside the hour does Kamino's hourly reserve history read the price? Each hourly value is
// matched with the recorder's minute readings of the same reserve. Used by docs/results-protocol.md
// to explain why that history cannot judge "the price at 10:00 ET".
// Run: node research/scripts/kamino-sample-minute.ts [fromIso] [toIso]     (no key)
import { KAMINO_API, KAMINO_MARKETS } from "../lib/kamino.ts";

const RECORDER = process.env.RECORDER_URL ?? "https://recorder-production-0e34e716.up.railway.app";
const MARKET = KAMINO_MARKETS.xstocks.market;
const RESERVES: Record<string, string> = {
  NVDA: KAMINO_MARKETS.xstocks.nvdaxReserve,
  TSLA: "5iTiczqgUegqA3PpoNpotizMbY9n1sRWr3oL6igKvWuf",
  MSTR: "Cwy2WJoswCMyfPtWTrmiaDLXC3phz3qwr1TaT4kaSAyD",
  HOOD: "4UBJu5Xp1aziV9frBQBhc1RnKrgXHAWHYejQytkYr8gq",
  CRCL: "57qagnQFuWw1seEqi6Z5JBvkm5xH5svdmq9dtqxG1rYy",
};
const from = process.argv[2] ?? "2026-12-14T14:00:00Z";
const to = process.argv[3] ?? "2026-12-14T21:00:00Z";

async function get<T>(url: string): Promise<T> {
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return (await res.json()) as T;
}

const count = new Map<number, number>();
let hours = 0;
for (const [ticker, reserve] of Object.entries(RESERVES)) {
  const hist = await get<{
    history: Array<{ timestamp: string; metrics: { assetPriceUSD: string } }>;
  }>(
    `${KAMINO_API}/kamino-market/${MARKET}/reserves/${reserve}/metrics/history?env=mainnet-beta&start=${from}&end=${to}&frequency=hour`,
  );
  const minutes = (
    await get<{
      rows: Array<{ minute: string; protocol: string; market: string; price: string }>;
    }>(`${RECORDER}/api/oracle?asset=${ticker}&from=${from}&to=${to}`)
  ).rows.filter((r) => r.protocol === "kamino" && r.market === MARKET);
  for (const h of hist.history) {
    const start = Date.parse(h.timestamp);
    const hits = minutes
      .filter((m) => Date.parse(m.minute) >= start && Date.parse(m.minute) < start + 3_600_000)
      .filter((m) => Math.abs(Number(m.price) / Number(h.metrics.assetPriceUSD) - 1) < 1e-6)
      .map((m) => (Date.parse(m.minute) - start) / 60_000);
    hours++;
    if (hits.length > 10) continue; // a price that did not move fits every minute
    for (const m of hits) count.set(m, (count.get(m) ?? 0) + 1);
  }
}
console.log(`${hours} reserve-hours, ${from} to ${to}. Minute past the hour: exact matches`);
for (const [m, n] of [...count].sort((a, b) => b[1] - a[1]).slice(0, 6))
  console.log(`  :${String(m).padStart(2, "0")}  ${n}`);
