import type { Metadata } from "next";
import { ScreenHeader, ScreenPlaceholder } from "@/components/app/screen";

export const metadata: Metadata = { title: "Cover" };

export default function Page() {
  return (
    <>
      <ScreenHeader
        title="Cover"
        lead="Weekend gap cover: strike, width and premium from real Friday-close to Monday-open moves."
      />
      <ScreenPlaceholder
        items={[
          "Strike, width and notional inputs",
          "Premium with its NumberDrawer formula",
          "Payout curve",
          "Historical gap distribution with the strike marked",
          "Buy on devnet via the gap-cover program",
          "Settler trust note (devnet)",
        ]}
      />
    </>
  );
}
