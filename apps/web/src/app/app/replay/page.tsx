import type { Metadata } from "next";
import { ScreenHeader, ScreenPlaceholder } from "@/components/app/screen";

export const metadata: Metadata = { title: "Replay" };

export default function Page() {
  return (
    <>
      <ScreenHeader
        title="Replay"
        lead="A past weekend on a timeline: oracle against shadow, each loan at both, and what the unfreeze did."
      />
      <ScreenPlaceholder
        items={[
          "Weekend picker (Nov 7–8, Nov 14–15, Nov 21–23)",
          "Oracle vs shadow line with checkpoints",
          "Loan health at both prices over time",
          "What happened at T1 and T2",
          "Projection vs outcome scorecard",
          "Sources for every point",
        ]}
      />
    </>
  );
}
