import type { Metadata } from "next";
import { ScreenHeader, ScreenPlaceholder } from "@/components/app/screen";

export const metadata: Metadata = { title: "Fix" };

export default function Page() {
  return (
    <>
      <ScreenHeader
        title="Fix"
        lead="Three repairs to a target health, each simulated before the sign button appears."
      />
      <ScreenPlaceholder
        items={[
          "Target health slider (default 1.25 at low band)",
          "Repay from wallet, repay with collateral, add collateral",
          "Amount, cost and resulting health for each option",
          "simulateTransaction result and logs",
          "Transaction preview, then wallet signature",
          "Re-read from chain after confirmation",
        ]}
      />
    </>
  );
}
