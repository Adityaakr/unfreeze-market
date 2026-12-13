"use client";

import { createContext, useContext } from "react";
import { fmtUsd } from "@/lib/format";
import { Change } from "./change";
import { useCgStream } from "./use-cg-stream";

type StreamValue = ReturnType<typeof useCgStream>;
const Ctx = createContext<StreamValue | null>(null);

/** One EventSource shared by every live element on a page. */
export function CgStreamProvider({
  assets,
  children,
}: {
  assets: string[];
  children: React.ReactNode;
}) {
  const v = useCgStream(assets, 60);
  return <Ctx.Provider value={v}>{children}</Ctx.Provider>;
}

export function useSharedStream(): StreamValue | null {
  return useContext(Ctx);
}

/** Last traded price of a mint from the live stream, falling back to the server-rendered value. */
export function LivePrice({
  mint,
  initial,
  initialChange,
  className,
}: {
  mint: string;
  initial: number | null;
  initialChange: number | null;
  className?: string;
}) {
  const s = useSharedStream();
  const p = s?.prices[mint];
  const t = s?.trades.find((x) => x.mint === mint && x.priceUsd !== null);
  const price = t && (!p || t.at > p.at) ? t.priceUsd : (p?.priceUsd ?? initial);
  return (
    <span className={className} data-testid="live-price">
      <span className="t-num">{fmtUsd(price, price !== null && price < 10 ? 4 : 2)}</span>
      <Change pct={p?.change24h ?? initialChange} className="ml-2 text-[15px]" />
    </span>
  );
}
