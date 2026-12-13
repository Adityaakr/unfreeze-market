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
