import type { Metadata } from "next";
import { ScreenHeader, ScreenPanel, ScreenPlaceholder } from "@/components/app/screen";
import { PricePair, RiskBadge } from "@/components/risk";

export const metadata: Metadata = { title: "Desk" };

export default function Page() {
  return (
    <>
      <ScreenHeader
        title="Desk"
        lead="Every collateral asset on a frozen oracle: the frozen price, the live shadow price, the gap and the time left."
      />
      <div className="flex flex-col gap-6">
        <ScreenPanel
          title="Row layout"
          aside={
            <RiskBadge level="safe" muted>
              No data yet
            </RiskBadge>
          }
        >
          <PricePair oracle={null} shadow={null} band={null} grade={null} oracleUpdatedAt={null} />
        </ScreenPanel>
        <ScreenPlaceholder
          items={[
            "One row per asset: oracle, last update, shadow with band, gap, grade",
            "Source mix per asset (pools, venues, perps, treasury)",
            "Countdown to T1 Sun 20:00 ET and T2 Mon 09:30 ET",
            "Market filter: Kamino, Jupiter Lend",
            "NumberDrawer on every figure",
            "Lag mode for feeds that keep publishing",
          ]}
        />
      </div>
    </>
  );
}
