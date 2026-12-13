import type { CalledShot } from "@/lib/calledshot/load";

/**
 * Slot for the Track record section (worker uf-trackrecord). The page renders it between the
 * chart and the loans with everything it loaded: `data.forecast` (the locked file and its times),
 * `data.recon` (first prints and scores from `/api/forecast/reconcile`), `data.preview` before the
 * lock. The committed reconciliation for each weekend is `research/out/called-shot-<date>.json`
 * (`node research/scripts/forecast.ts reconcile`). Renders nothing until filled in.
 */
export function TrackRecord({ data }: { data: CalledShot }) {
  void data;
  return null;
}
