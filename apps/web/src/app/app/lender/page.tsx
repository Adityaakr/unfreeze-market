import type { Metadata } from "next";
import { ScreenHeader, ScreenPlaceholder } from "@/components/app/screen";

export const metadata: Metadata = { title: "Lender" };

export default function Page() {
  return (
    <>
      <ScreenHeader
        title="Lender"
        lead="Debt at risk across a market at the shadow price, and shortfall under gap scenarios."
      />
      <ScreenPlaceholder
        items={[
          "Market picker (Kamino xStocks, Opening Bell, Jupiter Lend)",
          "Debt at risk at shadow",
          "Shortfall at -5%, -10% and -20% gaps",
          "Positions ranked by distance to liquidation",
          "Borrowing drawn at stale prices during the freeze",
          "Alert subscription",
        ]}
      />
    </>
  );
}
