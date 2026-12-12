import type { Metadata } from "next";
import { ScreenHeader, ScreenPlaceholder } from "@/components/app/screen";

export const metadata: Metadata = { title: "Position" };

export default function Page() {
  return (
    <>
      <ScreenHeader
        title="Position"
        lead="One loan projected to the unfreeze: health now and at the shadow price, and the odds at each checkpoint."
      />
      <ScreenPlaceholder
        items={[
          "Wallet input (paste or connect), Kamino and Jupiter Lend positions",
          "Collateral and debt with PricePair per asset",
          "Health now vs health at shadow, with RiskBadge",
          "Liquidation price on a ladder against the band",
          "P(liquidation) by T1 Sun 20:00 ET and T2 Mon 09:30 ET",
          "Act or wait: expected loss vs cheapest fix",
        ]}
      />
    </>
  );
}
