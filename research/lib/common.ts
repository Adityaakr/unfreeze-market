// Shared helpers for research scripts: paths, cached HTTP, JSON output.
// Scripts run on Node 22 with no dependencies: `node --env-file=.env research/scripts/<name>.ts`.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

export const RESEARCH_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
export const REPO_DIR = join(RESEARCH_DIR, "..");
export const CACHE_DIR = join(RESEARCH_DIR, ".cache");
export const OUT_DIR = join(RESEARCH_DIR, "out");
export const CHARTS_DIR = join(RESEARCH_DIR, "charts");

export function ensureDir(dir: string): void {
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
}

/** Repo-relative path of a script, for provenance fields. */
export function scriptPath(metaUrl: string): string {
  return relative(REPO_DIR, fileURLToPath(metaUrl));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let lastCall = 0;

/**
 * GET a URL as JSON with an on-disk cache under research/.cache (gitignored).
 * Raw responses never leave the cache; only derived numbers are committed.
 */
export async function fetchJsonCached<T = unknown>(
  url: string,
  opts: {
    headers?: Record<string, string>;
    cacheKey?: string;
    minIntervalMs?: number;
    refresh?: boolean;
    method?: "GET" | "POST";
    body?: string;
  } = {},
): Promise<T> {
  const key = opts.cacheKey ?? createHash("sha1").update(`${opts.method ?? "GET"} ${url} ${opts.body ?? ""}`).digest("hex");
  const file = join(CACHE_DIR, `${key}.json`);
  if (!opts.refresh && existsSync(file)) return JSON.parse(readFileSync(file, "utf8")) as T;
  const minInterval = opts.minIntervalMs ?? 150;
  for (let attempt = 0; attempt < 6; attempt++) {
    const wait = lastCall + minInterval - Date.now();
    if (wait > 0) await sleep(wait);
    lastCall = Date.now();
    let res: Response;
    try {
      res = await fetch(url, {
        method: opts.method ?? "GET",
        headers: { accept: "application/json", "user-agent": "unfreeze-research/1.0", ...opts.headers },
        body: opts.body,
        signal: AbortSignal.timeout(60_000),
      });
    } catch (err) {
      if (attempt === 5) throw err;
      await sleep(1000 * 2 ** attempt);
      continue;
    }
    if (res.status === 429 || res.status >= 500) {
      if (attempt === 5) throw new Error(`HTTP ${res.status} for ${redact(url)}`);
      await sleep(1500 * 2 ** attempt);
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${redact(url)}: ${(await res.text()).slice(0, 200)}`);
    const json = (await res.json()) as T;
    ensureDir(dirname(file));
    writeFileSync(file, JSON.stringify(json));
    return json;
  }
  throw new Error(`unreachable: ${redact(url)}`);
}

function redact(url: string): string {
  return url.replace(/(api[-_]?key=)[^&]+/gi, "$1***");
}

export const CG_BASE = "https://pro-api.coingecko.com/api/v3";

/** CoinGecko Pro GET with cache. Needs COINGECKO_API_KEY only on a cache miss. */
export async function cg<T = unknown>(path: string, opts: { refresh?: boolean } = {}): Promise<T> {
  const url = `${CG_BASE}${path}`;
  const key = `cg/${createHash("sha1").update(path).digest("hex")}`;
  const file = join(CACHE_DIR, `${key}.json`);
  if (!opts.refresh && existsSync(file)) return JSON.parse(readFileSync(file, "utf8")) as T;
  const apiKey = process.env.COINGECKO_API_KEY;
  if (!apiKey) throw new Error("COINGECKO_API_KEY is not set (run with node --env-file=<file with the key>)");
  // Analyst plan: 500 requests a minute; stay well under it.
  return fetchJsonCached<T>(url, { headers: { "x-cg-pro-api-key": apiKey }, cacheKey: key, minIntervalMs: 200, refresh: opts.refresh });
}

/** Round every float in a JSON-able value to `digits` significant decimals for stable diffs. */
export function roundDeep(value: unknown, digits = 6): unknown {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    if (Number.isInteger(value)) return value;
    return Number(value.toFixed(digits));
  }
  if (Array.isArray(value)) return value.map((v) => roundDeep(v, digits));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = roundDeep(v, digits);
    return out;
  }
  return value;
}

export function writeOut(name: string, data: unknown, digits = 6): string {
  ensureDir(OUT_DIR);
  const file = join(OUT_DIR, name);
  // Indented for readable diffs, but arrays of primitives and small flat objects stay on one line.
  const text = JSON.stringify(roundDeep(data, digits), null, 1)
    .replace(/\[\n\s*([^[\]{}]*?)\n\s*\]/g, (_m, inner: string) => `[${inner.replace(/,\n\s*/g, ", ")}]`)
    .replace(/\{\n\s*([^[\]{}]*?)\n\s*\}/g, (_m, inner: string) => `{${inner.replace(/,\n\s*/g, ", ")}}`);
  writeFileSync(file, `${text}\n`);
  console.log(`wrote ${relative(REPO_DIR, file)}`);
  return file;
}

export function readOut<T = unknown>(name: string): T {
  return JSON.parse(readFileSync(join(OUT_DIR, name), "utf8")) as T;
}

export function writeChart(name: string, svg: string): string {
  ensureDir(CHARTS_DIR);
  const file = join(CHARTS_DIR, name);
  writeFileSync(file, svg);
  console.log(`wrote ${relative(REPO_DIR, file)}`);
  return file;
}
