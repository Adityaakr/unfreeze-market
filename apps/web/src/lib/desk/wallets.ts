import type { DemoWallet } from "./types";

/** Real wallets with stock-backed loans (docs/lending.md, read 12 Dec 2026). Recorded for demo mode. */
export const DEMO_WALLETS: DemoWallet[] = [
  {
    owner: "54JMujhRfdfFq7ixFu6S4LTcThihaxoz6yPzWF8MgJ4Y",
    label: "TSLAx · Jupiter Lend",
    protocol: "jupiter",
  },
  {
    owner: "UnsfpGYSj9aBBtvE4Bvn7XHMmv8C258rJr28pKuuSYR",
    label: "NVDAx · Kamino",
    protocol: "kamino",
  },
  {
    owner: "B8LANB4geri96wXVDuAiKjafDt8hu4SVFa7MvZRqTBwh",
    label: "CRCLx + MSTRx · Kamino",
    protocol: "kamino",
  },
  {
    owner: "7cD9AW95DgVURohuTy2jZFGVC4pGafSyeR8hieZvTQTc",
    label: "SPYx · Kamino",
    protocol: "kamino",
  },
  {
    owner: "WgMeuVeLfH8q4F6U7SMm3Bfd1ZuZ3aimZxyGwhYG9zG",
    label: "QQQx · Jupiter Lend",
    protocol: "jupiter",
  },
  {
    owner: "Dia6tPTDKpoGhdXUdVcTwf9SCNkGc7MnuDNfShPaq7Da",
    label: "MSTRx · Kamino, near 1.0",
    protocol: "kamino",
  },
];
