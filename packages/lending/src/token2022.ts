// Token-2022 Scaled UI Amount: xStocks apply corporate actions by changing a multiplier.
// Instructions use raw amounts; wallets show raw * multiplier (= shares).
import Decimal from "decimal.js";
import { fetchJson, rpcUrl } from "./rpc.js";

export interface ScaledUiConfig {
  mint: string;
  decimals: number;
  isToken2022: boolean;
  /** The multiplier in force now (newMultiplier once its effective time has passed). */
  multiplier: string;
  /** Stored multiplier field (in force before newMultiplierEffectiveTimestamp). */
  storedMultiplier: string;
  newMultiplier: string;
  newMultiplierEffectiveTs: number;
  /** True when a different multiplier takes effect in the future: flag pending corporate actions. */
  pendingChange: boolean;
}

export const TOKEN_2022_PROGRAM_ID = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

interface ParsedMint {
  owner: string;
  data: {
    parsed: {
      info: {
        decimals: number;
        extensions?: Array<{
          extension: string;
          state?: {
            multiplier?: string;
            newMultiplier?: string;
            newMultiplierEffectiveTimestamp?: number;
          };
        }>;
      };
    };
  };
}

/** The multiplier in force at `nowSec`, from the extension's two fields. Pure. */
export function effectiveMultiplier(
  stored: string,
  next: string,
  effectiveTs: number,
  nowSec: number,
): string {
  return effectiveTs > 0 && nowSec >= effectiveTs ? next : stored;
}

export function parseScaledUiConfig(mint: string, acc: ParsedMint, nowSec: number): ScaledUiConfig {
  const info = acc.data.parsed.info;
  const ext = info.extensions?.find((e) => e.extension === "scaledUiAmountConfig")?.state;
  const stored = ext?.multiplier ?? "1";
  const next = ext?.newMultiplier ?? stored;
  const ts = ext?.newMultiplierEffectiveTimestamp ?? 0;
  const multiplier = effectiveMultiplier(stored, next, ts, nowSec);
  return {
    mint,
    decimals: info.decimals,
    isToken2022: acc.owner === TOKEN_2022_PROGRAM_ID,
    multiplier,
    storedMultiplier: stored,
    newMultiplier: next,
    newMultiplierEffectiveTs: ts,
    pendingChange: ts > nowSec && !new Decimal(next).eq(stored),
  };
}

/** Reads the Scaled UI multiplier for each mint (1 for mints without the extension). */
export async function getScaledUiConfigs(
  mints: string[],
  url = rpcUrl(),
): Promise<Map<string, ScaledUiConfig>> {
  const out = new Map<string, ScaledUiConfig>();
  const nowSec = Math.floor(Date.now() / 1000);
  for (let i = 0; i < mints.length; i += 100) {
    const batch = mints.slice(i, i + 100);
    const res = await fetchJson<{ result: { value: (ParsedMint | null)[] } }>(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "getMultipleAccounts",
        params: [batch, { encoding: "jsonParsed" }],
      }),
    });
    res.result.value.forEach((acc, j) => {
      const mint = batch[j]!;
      if (acc && "parsed" in (acc.data as object))
        out.set(mint, parseScaledUiConfig(mint, acc, nowSec));
    });
  }
  return out;
}

/** raw -> protocol amount (raw / 10^decimals). */
export function rawToAmount(raw: string | bigint, decimals: number): Decimal {
  return new Decimal(raw.toString()).div(new Decimal(10).pow(decimals));
}

/** protocol amount -> wallet UI amount (shares). */
export function amountToUi(amount: Decimal.Value, multiplier: Decimal.Value): Decimal {
  return new Decimal(amount).mul(multiplier);
}

/** UI amount (shares) -> raw integer amount for instructions, rounded down. */
export function uiToRaw(ui: Decimal.Value, decimals: number, multiplier: Decimal.Value): bigint {
  const raw = new Decimal(ui).div(multiplier).mul(new Decimal(10).pow(decimals)).floor();
  return BigInt(raw.toFixed(0));
}

/** Price per protocol unit -> price per share. */
export function pricePerShare(pricePerUnit: Decimal.Value, multiplier: Decimal.Value): Decimal {
  return new Decimal(pricePerUnit).div(multiplier);
}
