import { cn } from "@/lib/cn";

/** Shown on every screen (spec: "the app states on every screen that it measures risk and is not financial advice"). */
export function Disclaimer({ className }: { className?: string }) {
  return (
    <p className={cn("text-[12px] leading-4 text-muted", className)}>
      Measures risk, not financial advice. Scores, grades and labels are computed by Unfreeze, not
      CoinGecko.
    </p>
  );
}
