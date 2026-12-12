// Jupiter Swap API quotes and instructions, with the fix guards from the spec:
// slippage capped at 50 bps, refuse >2% price impact or a quote >1.5% from the shadow price,
// re-quote when a quote is older than 20 seconds.
import Decimal from "decimal.js";
import { JUPITER_API, JUPITER_LITE_API } from "../config.js";
import { fetchJson } from "../rpc.js";

export const SLIPPAGE_CAP_BPS = 50;
export const MAX_PRICE_IMPACT = 0.02;
export const MAX_SHADOW_DEVIATION = 0.015;
export const QUOTE_MAX_AGE_MS = 20_000;

export interface RawIx {
  programId: string;
  accounts: Array<{ pubkey: string; isSigner: boolean; isWritable: boolean }>;
  data: string;
}

export interface JupBuildResponse {
  inputMint: string;
  outputMint: string;
  inAmount: string;
  outAmount: string;
  otherAmountThreshold: string;
  swapMode: string;
  slippageBps: number;
  priceImpactPct: string;
  routePlan: Array<{
    percent: number;
    swapInfo: { label: string; ammKey: string; inAmount: string; outAmount: string };
  }>;
  computeBudgetInstructions: RawIx[];
  setupInstructions: RawIx[];
  swapInstruction: RawIx;
  cleanupInstruction: RawIx | null;
  otherInstructions: RawIx[];
  addressesByLookupTableAddress: Record<string, string[]>;
}

export interface SwapQuote {
  inputMint: string;
  outputMint: string;
  inAmountRaw: string;
  outAmountRaw: string;
  minOutAmountRaw: string;
  slippageBps: number;
  /** Fraction (0.01 = 1%). */
  priceImpact: number;
  route: string;
  quotedAt: number;
  build: JupBuildResponse;
}

export interface QuoteRequest {
  inputMint: string;
  outputMint: string;
  /** Raw input amount (ExactIn). */
  amountRaw: string | bigint;
  /** Wallet that will sign; Jupiter builds token accounts for it. */
  taker: string;
  slippageBps?: number;
  /** Cap on accounts the route may use (the lending flow needs the rest). */
  maxAccounts?: number;
}

function headers(): HeadersInit {
  const key = process.env.JUPITER_API_KEY;
  return key ? { "x-api-key": key } : {};
}

/** Quote at size and swap instructions in one call (GET /swap/v2/build). */
export async function getSwapQuote(req: QuoteRequest): Promise<SwapQuote> {
  const slippage = Math.min(req.slippageBps ?? SLIPPAGE_CAP_BPS, SLIPPAGE_CAP_BPS);
  const q = new URLSearchParams({
    inputMint: req.inputMint,
    outputMint: req.outputMint,
    amount: req.amountRaw.toString(),
    slippageBps: String(slippage),
    taker: req.taker,
  });
  if (req.maxAccounts) q.set("maxAccounts", String(req.maxAccounts));
  const base = process.env.JUPITER_API_KEY ? JUPITER_API : JUPITER_LITE_API;
  const build = await fetchJson<JupBuildResponse & { error?: string }>(
    `${base}/swap/v2/build?${q}`,
    { headers: headers() },
  );
  if (!build.outAmount || build.error) {
    throw new Error(`No swap route: ${build.error ?? "Jupiter returned no route"}`);
  }
  return {
    inputMint: build.inputMint,
    outputMint: build.outputMint,
    inAmountRaw: build.inAmount,
    outAmountRaw: build.outAmount,
    minOutAmountRaw: build.otherAmountThreshold,
    slippageBps: build.slippageBps,
    priceImpact: Number(build.priceImpactPct || 0),
    route: build.routePlan.map((r) => `${r.swapInfo.label} ${r.percent}%`).join(", "),
    quotedAt: Date.now(),
    build,
  };
}

export interface GuardResult {
  name: "slippage" | "price-impact" | "shadow-deviation" | "quote-age";
  ok: boolean;
  detail: string;
}

export interface QuoteGuardInput {
  quote: SwapQuote;
  inputDecimals: number;
  outputDecimals: number;
  /** Shadow price of the stock being sold, per share, in units of the output token (USD). */
  shadowPricePerShare?: Decimal.Value;
  /** Scaled UI multiplier of the stock being sold (per-share = per-unit / multiplier). */
  inputMultiplier?: Decimal.Value;
  now?: number;
}

/** Executed price per protocol unit of input, in output units. Pure. */
export function quotePrice(
  quote: Pick<SwapQuote, "inAmountRaw" | "outAmountRaw">,
  inputDecimals: number,
  outputDecimals: number,
): Decimal {
  const inAmt = new Decimal(quote.inAmountRaw).div(new Decimal(10).pow(inputDecimals));
  const outAmt = new Decimal(quote.outAmountRaw).div(new Decimal(10).pow(outputDecimals));
  return inAmt.gt(0) ? outAmt.div(inAmt) : new Decimal(0);
}

/** Applies the spec's swap guards. Pure. */
export function checkQuote(g: QuoteGuardInput): GuardResult[] {
  const now = g.now ?? Date.now();
  const out: GuardResult[] = [];
  out.push({
    name: "slippage",
    ok: g.quote.slippageBps <= SLIPPAGE_CAP_BPS,
    detail: `slippage ${g.quote.slippageBps} bps (cap ${SLIPPAGE_CAP_BPS})`,
  });
  out.push({
    name: "price-impact",
    ok: g.quote.priceImpact <= MAX_PRICE_IMPACT,
    detail: `price impact ${(g.quote.priceImpact * 100).toFixed(2)}% (max ${MAX_PRICE_IMPACT * 100}%)`,
  });
  if (g.shadowPricePerShare !== undefined) {
    const perShare = quotePrice(g.quote, g.inputDecimals, g.outputDecimals).div(
      g.inputMultiplier ?? 1,
    );
    const dev = perShare.div(g.shadowPricePerShare).sub(1).abs();
    out.push({
      name: "shadow-deviation",
      ok: dev.lte(MAX_SHADOW_DEVIATION),
      detail: `quote ${perShare.toFixed(4)}/share vs shadow ${new Decimal(g.shadowPricePerShare).toFixed(4)} (${dev.mul(100).toFixed(2)}%, max ${MAX_SHADOW_DEVIATION * 100}%)`,
    });
  }
  const age = now - g.quote.quotedAt;
  out.push({
    name: "quote-age",
    ok: age <= QUOTE_MAX_AGE_MS,
    detail: `quote age ${(age / 1000).toFixed(1)} s (max 20 s)`,
  });
  return out;
}

/** Plain-English reason when a guard fails, or null when all pass. */
export function guardFailure(results: GuardResult[]): string | null {
  const bad = results.find((r) => !r.ok);
  if (!bad) return null;
  switch (bad.name) {
    case "price-impact":
      return `The swap would move the market too much (${bad.detail}). Try a smaller amount or another fix.`;
    case "shadow-deviation":
      return `The swap price is too far from the live shadow price (${bad.detail}). Selling now would lock in a bad price.`;
    case "quote-age":
      return "The quote expired. Re-quote and try again.";
    case "slippage":
      return `Slippage is above the ${SLIPPAGE_CAP_BPS} bps cap.`;
  }
}

/** Re-quotes when the given quote is older than 20 s. */
export async function freshQuote(
  quote: SwapQuote,
  req: QuoteRequest,
  now = Date.now(),
): Promise<SwapQuote> {
  return now - quote.quotedAt > QUOTE_MAX_AGE_MS ? getSwapQuote(req) : quote;
}
