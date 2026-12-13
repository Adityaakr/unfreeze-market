/**
 * Stand-in for `@unfreeze/lending` in the Cloudflare build (UNFREEZE_HOST=cloudflare, see
 * next.config.ts). The Kamino and Jupiter Lend SDKs are about 9 MB of server code, three times the
 * Workers free-plan size limit, so that build leaves them out. Every export the web app imports
 * at run time is here and rejects with the same message; the callers already fall back to the
 * recorder's data or the recorded snapshot. Types still come from the real package,
 * which is what TypeScript checks callers against.
 */
export const LENDING_UNAVAILABLE =
  "Direct chain reads and fix transactions are not available on this host (Cloudflare free tier); it serves the recorder's data.";

function unavailable(): never {
  throw new Error(LENDING_UNAVAILABLE);
}

export class FixError extends Error {}

export const readOracleSnapshot = async (): Promise<never> => unavailable();
export const getKaminoWalletLoans = async (): Promise<never> => unavailable();
export const getJupiterWalletLoans = async (): Promise<never> => unavailable();
export const getSwapQuote = async (): Promise<never> => unavailable();
export const resolveNftOwner = async (): Promise<never> => unavailable();
export const buildFix = async (): Promise<never> => unavailable();
export const uiToRaw = (): never => unavailable();
