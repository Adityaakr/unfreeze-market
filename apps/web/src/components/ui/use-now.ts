"use client";

import { useMemo, useSyncExternalStore } from "react";

/**
 * Current time, quantised to `intervalMs` and refreshed on that cadence.
 * Returns null during SSR so server and client markup match.
 */
export function useNow(intervalMs = 30_000): Date | null {
  const ms = useSyncExternalStore(
    (notify) => {
      const id = setInterval(notify, Math.min(intervalMs, 5_000));
      return () => clearInterval(id);
    },
    () => Math.floor(Date.now() / intervalMs) * intervalMs,
    () => null,
  );
  return useMemo(() => (ms === null ? null : new Date(ms)), [ms]);
}
