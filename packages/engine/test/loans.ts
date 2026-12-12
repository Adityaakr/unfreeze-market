import type { Loan } from "../src";

/** 10 NVDAx at a frozen 128 with a 0.7 threshold, 800 USDC debt: H = 10 x 128 x 0.7 / 800 = 1.12. */
export const nvdaLoan = (over: Partial<Loan> = {}): Loan => ({
  id: "loan-1",
  owner: "wallet-1",
  market: "kamino-xstocks",
  collateral: [
    {
      asset: "NVDAx",
      amount: "10",
      oraclePrice: "128",
      liquidationThreshold: "0.7",
      maxLtv: "0.6",
      isStock: true,
    },
  ],
  debt: [{ asset: "USDC", amount: "800", price: "1" }],
  ...over,
});
