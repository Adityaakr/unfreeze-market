// One snapshot of every stock market's oracle across both protocols.
import { KAMINO_STOCK_MARKETS } from "./config.js";
import { getJupiterOracleReadings } from "./jupiter/reader.js";
import { getKaminoOracleReadings } from "./kamino/reader.js";
import type { OracleReading } from "./types.js";

export async function readOracleSnapshot(): Promise<OracleReading[]> {
  const out: OracleReading[] = [];
  for (const m of KAMINO_STOCK_MARKETS) out.push(...(await getKaminoOracleReadings(m.address)));
  out.push(...(await getJupiterOracleReadings()));
  return out;
}
