/** Shorten a base58 address for display: first and last four characters. */
export function shortAddr(a: string) {
  return a.length > 12 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a;
}
