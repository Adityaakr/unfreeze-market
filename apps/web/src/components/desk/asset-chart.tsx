"use client";

import { useState } from "react";
import { WeekendChart, type WeekendRange } from "@/components/cg/weekend-chart";
import { cn } from "@/lib/cn";
import type { CgChart } from "@/lib/cg/types";
import type { AssetDetail } from "@/lib/desk/types";
import { ShadowChart } from "./shadow-chart";

type Range = "freeze" | WeekendRange;

const PILLS: { id: Range; label: string; hint: string }[] = [
  { id: "freeze", label: "Freeze", hint: "Shadow price and band since the oracles froze" },
  { id: "2d", label: "2D", hint: "Solana pool, 15-minute candles" },
  { id: "5d", label: "5D", hint: "Solana pool, 15-minute candles" },
  { id: "all", label: "10D", hint: "Solana pool, 15-minute candles" },
];

/** One chart, four ranges: the freeze (shadow and band against the oracle), then 2, 5, 10 days. */
export function AssetChart({
  series,
  chart,
  oracle,
  symbol,
}: {
  series: AssetDetail["series"];
  chart: CgChart | null;
  oracle: number | null;
  symbol: string;
}) {
  const hasFreeze = series.length >= 2;
  const [range, setRange] = useState<Range>(hasFreeze ? "freeze" : "5d");
  const pills = PILLS.filter((p) => (p.id === "freeze" ? hasFreeze : chart !== null));
  return (
    <div className="flex flex-col gap-4">
      {range === "freeze" ? (
        <ShadowChart series={series} />
      ) : chart ? (
        <WeekendChart chart={chart} oracle={oracle} symbol={symbol} range={range} hideRanges />
      ) : null}
      {pills.length > 1 && (
        <div
          role="tablist"
          aria-label="Chart range"
          className="flex gap-1 self-start rounded-pill bg-surface-2 p-1"
        >
          {pills.map((p) => (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={range === p.id}
              title={p.hint}
              onClick={() => setRange(p.id)}
              className={cn(
                "t-num rounded-pill px-3.5 py-1.5 text-[12.5px] font-medium transition-[background-color,color,box-shadow] duration-150",
                range === p.id ? "bg-white text-ink shadow-card" : "text-muted hover:text-ink",
              )}
            >
              {p.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
