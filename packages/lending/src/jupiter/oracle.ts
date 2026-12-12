// Jupiter Lend stock vaults price through Chainlink Data Streams reports that Jupiter's oracle
// program stores on chain (owner jupnw4B6Eqs7ft6rxpzYLJZYSnrpRgPcr589n5Kv4oc). The layout below was
// derived empirically (Dec 2026) and is validated against the vault API price on every read.

export interface StreamReport {
  /** Price scaled by 1e18 (same number as the vault API oraclePrice scaled by 1e15). */
  price: bigint;
  /** Unix seconds of the report observation (refreshes every minute even when frozen). */
  observationTs: number;
  /** Chainlink RWA market status: 5 = market closed (weekend/holiday). */
  marketStatus: number;
  /** Unix seconds when the price last changed. */
  lastPriceChangeTs: number;
}

const OFF_PRICE = 150;
const OFF_OBSERVATION = 166;
const OFF_STATUS = 199;
const OFF_LAST_UPDATE = 203;
export const STREAM_ACCOUNT_MIN_LEN = 211;

function u64(b: Uint8Array, o: number): bigint {
  return new DataView(b.buffer, b.byteOffset + o, 8).getBigUint64(0, true);
}

export function decodeStreamReport(data: Uint8Array): StreamReport | null {
  if (data.length < STREAM_ACCOUNT_MIN_LEN) return null;
  const lo = u64(data, OFF_PRICE);
  const hi = u64(data, OFF_PRICE + 8);
  const status = new DataView(data.buffer, data.byteOffset + OFF_STATUS, 4).getUint32(0, true);
  return {
    price: (hi << 64n) | lo,
    observationTs: Number(u64(data, OFF_OBSERVATION)),
    marketStatus: status,
    lastPriceChangeTs: Number(u64(data, OFF_LAST_UPDATE)),
  };
}

/** True when the decoded report price agrees with the API's vault oracle price within 0.5%. */
export function reportMatchesApi(report: StreamReport, apiOraclePrice: string): boolean {
  const api = BigInt(apiOraclePrice) * 1000n; // 1e15 -> 1e18
  if (api === 0n) return false;
  const diff = report.price > api ? report.price - api : api - report.price;
  return diff * 200n <= api;
}
