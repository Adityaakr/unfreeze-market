import type { DataMode } from "./types";

export const MODE_COOKIE = "uf_mode";

/** `?mode=` wins, then the uf_mode cookie, then live. */
export function resolveMode(
  param: string | string[] | null | undefined,
  cookie?: string | null,
): DataMode {
  const p = Array.isArray(param) ? param[0] : param;
  if (p === "demo" || p === "live") return p;
  if (cookie === "demo" || cookie === "live") return cookie;
  return "live";
}

/**
 * Cache-Control for a JSON view in the given mode. Only an explicit `?mode=` makes a response
 * shareable (a CDN key has no cookies); live data is fresh for 30 s, matching the in-process cache.
 */
export function modeCacheControl(param: string | null): string {
  if (param !== "live" && param !== "demo") return "private, no-store";
  return param === "demo"
    ? "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400"
    : "public, max-age=15, s-maxage=30, stale-while-revalidate=60";
}
