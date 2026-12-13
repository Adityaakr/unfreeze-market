import { RateLimiter } from "./ratelimit";

export const COINGECKO_PRO_BASE = "https://pro-api.coingecko.com/api/v3";

export type QueryValue =
  string | number | boolean | undefined | null | readonly (string | number)[];
export type Query = Record<string, QueryValue>;

export interface CoinGeckoClientOptions {
  apiKey: string;
  baseUrl?: string;
  /** Requests per minute budget. Analyst plan: 500. Default 450 leaves headroom. */
  ratePerMinute?: number;
  /** Retries after the first attempt for 429, 5xx and network errors. */
  maxRetries?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  /** Called after every finished request (success or final failure). */
  onRequest?: (event: RequestEvent) => void;
}

export interface RequestEvent {
  path: string;
  status: number | null;
  attempts: number;
  ms: number;
  error?: string;
}

export class CoinGeckoError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly path: string,
    readonly body?: string,
  ) {
    super(message);
    this.name = "CoinGeckoError";
  }
}

export interface CallStats {
  total: number;
  failed: number;
  retries: number;
  byPath: Record<string, number>;
}

function assertServer(): void {
  if (typeof (globalThis as { window?: unknown }).window !== "undefined") {
    throw new Error("@unfreeze/coingecko is server-only: the API key must never reach the browser");
  }
}

export function buildQuery(query: Query | undefined): string {
  if (!query) return "";
  const parts: string[] = [];
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null) continue;
    const s = Array.isArray(v) ? v.join(",") : String(v);
    parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(s)}`);
  }
  return parts.length ? `?${parts.join("&")}` : "";
}

/** Normalises a path to a stable label for call accounting (ids and addresses become `:id`). */
export function pathLabel(path: string): string {
  return path
    .split("?")[0]!
    .split("/")
    .map((seg, i, all) => {
      const prev = all[i - 1];
      if (!seg) return seg;
      if (prev === "rwas" && seg !== "list" && seg !== "issuers" && seg !== "markets") return ":id";
      if (prev === "coins" && seg !== "markets" && seg !== "categories" && seg !== "list")
        return ":id";
      if (prev === "public_treasury" || prev === "tokens" || prev === "pools" || prev === "multi") {
        return seg === "multi" ? seg : ":id";
      }
      return seg;
    })
    .join("/");
}

export class CoinGeckoHttp {
  readonly stats: CallStats = { total: 0, failed: 0, retries: 0, byPath: {} };
  private readonly limiter: RateLimiter;
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly maxRetries: number;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly onRequest?: (event: RequestEvent) => void;

  constructor(opts: CoinGeckoClientOptions) {
    assertServer();
    if (!opts.apiKey) throw new Error("COINGECKO_API_KEY is required");
    this.apiKey = opts.apiKey;
    this.baseUrl = (opts.baseUrl ?? COINGECKO_PRO_BASE).replace(/\/$/, "");
    this.maxRetries = opts.maxRetries ?? 3;
    this.timeoutMs = opts.timeoutMs ?? 20_000;
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.onRequest = opts.onRequest;
    this.limiter = new RateLimiter(opts.ratePerMinute ?? 450, 60_000, Date.now, this.sleep);
  }

  /** Requests started in the last minute. */
  inWindow(): number {
    return this.limiter.inWindow();
  }

  async get<T>(path: string, query?: Query): Promise<T> {
    const url = `${this.baseUrl}${path}${buildQuery(query)}`;
    const label = pathLabel(path);
    const started = Date.now();
    let attempt = 0;
    let lastErr: CoinGeckoError | undefined;
    while (attempt <= this.maxRetries) {
      if (attempt > 0) this.stats.retries++;
      attempt++;
      await this.limiter.acquire();
      this.stats.total++;
      this.stats.byPath[label] = (this.stats.byPath[label] ?? 0) + 1;
      let status: number | null = null;
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
        let res: Response;
        try {
          res = await this.fetchImpl(url, {
            headers: { "x-cg-pro-api-key": this.apiKey, accept: "application/json" },
            signal: ctrl.signal,
          });
        } finally {
          clearTimeout(timer);
        }
        status = res.status;
        if (res.ok) {
          const body = (await res.json()) as T;
          this.onRequest?.({ path: label, status, attempts: attempt, ms: Date.now() - started });
          return body;
        }
        const text = await res.text().catch(() => "");
        lastErr = new CoinGeckoError(
          `CoinGecko ${status} on ${label}`,
          status,
          label,
          text.slice(0, 500),
        );
        const retryable = status === 429 || status >= 500;
        if (!retryable) break;
        const retryAfter = Number(res.headers.get("retry-after"));
        const backoff =
          Number.isFinite(retryAfter) && retryAfter > 0
            ? retryAfter * 1000
            : Math.min(30_000, 500 * 2 ** (attempt - 1));
        if (attempt <= this.maxRetries) await this.sleep(backoff);
      } catch (e) {
        if (e instanceof CoinGeckoError) throw e;
        const msg = e instanceof Error ? e.message : String(e);
        lastErr = new CoinGeckoError(`CoinGecko network error on ${label}: ${msg}`, status, label);
        if (attempt <= this.maxRetries)
          await this.sleep(Math.min(30_000, 500 * 2 ** (attempt - 1)));
      }
    }
    this.stats.failed++;
    const err = lastErr ?? new CoinGeckoError(`CoinGecko request failed on ${label}`, null, label);
    this.onRequest?.({
      path: label,
      status: err.status,
      attempts: attempt,
      ms: Date.now() - started,
      error: err.message,
    });
    throw err;
  }
}
