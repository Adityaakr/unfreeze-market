/** Which chain the app works on: mainnet (read-only, real loans) or devnet (live replica, signed transactions). */
export type Net = "mainnet" | "devnet";
export const NET_COOKIE = "uf_net";

/** `?net=` wins, then the uf_net cookie, then mainnet. */
export function resolveNet(
  param: string | string[] | null | undefined,
  cookie?: string | null,
): Net {
  const p = Array.isArray(param) ? param[0] : param;
  if (p === "devnet" || p === "mainnet") return p;
  if (cookie === "devnet" || cookie === "mainnet") return cookie;
  return "mainnet";
}

export const explorerTx = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
export const explorerAddr = (a: string) =>
  `https://explorer.solana.com/address/${a}?cluster=devnet`;
