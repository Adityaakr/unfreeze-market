/**
 * Every number on screen can open a drawer explaining where it came from (spec design rule).
 * Screens build one of these per displayed value and pass it to <NumberDrawer>.
 */
export type Provenance = {
  /** Short name of the quantity, e.g. "Shadow price". */
  label: string;
  /** Human-readable formula, e.g. "S = weighted median of q_i / m_i". */
  formula: string;
  /** Named inputs with their displayed values. */
  inputs: Array<{ name: string; value: string; note?: string }>;
  /** Source endpoints or programs, e.g. "CoinGecko /rwas/{id}/tickers". */
  sources: string[];
  /** ISO timestamp of the newest input. */
  asOf?: string | null;
  /** Optional caveat (low sample, model value, grade C...). */
  note?: string;
};
