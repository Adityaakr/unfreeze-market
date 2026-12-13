"use client";

import Image from "next/image";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { assetLogo, tokenLogo, PROTOCOL_NAME, type LogoEntry } from "@/lib/logos";

/** Round logo from CoinGecko (served through next/image, cached server-side); monogram fallback. */
function Round({
  entry,
  text,
  size,
  className,
  square,
}: {
  entry: LogoEntry | null;
  text: string;
  size: number;
  className?: string;
  square?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const radius = square ? "rounded-[28%]" : "rounded-full";
  if (!entry?.image || failed) {
    return (
      <span
        aria-hidden
        style={{ width: size, height: size, fontSize: Math.max(8, size * 0.36) }}
        className={cn(
          "inline-grid shrink-0 place-items-center bg-surface-3 font-semibold text-ink ring-1 ring-line",
          radius,
          className,
        )}
      >
        {text
          .replace(/[^A-Za-z0-9]/g, "")
          .slice(0, size >= 28 ? 3 : 2)
          .toUpperCase()}
      </span>
    );
  }
  return (
    <Image
      src={entry.image}
      alt=""
      width={size}
      height={size}
      onError={() => setFailed(true)}
      className={cn("shrink-0 bg-surface-3 object-cover ring-1 ring-white/10", radius, className)}
      style={{ width: size, height: size }}
    />
  );
}

/** Token as a lending market names it: TSLAx, USDC, cbBTC. */
export function TokenLogo({
  symbol,
  size = 28,
  className,
}: {
  symbol: string;
  size?: number;
  className?: string;
}) {
  return <Round entry={tokenLogo(symbol)} text={symbol} size={size} className={className} />;
}

/** Stock or ETF ticker: NVDA, SPY. */
export function AssetLogo({
  asset,
  size = 32,
  className,
}: {
  asset: string;
  size?: number;
  className?: string;
}) {
  return <Round entry={assetLogo(asset)} text={asset} size={size} className={className} />;
}

/**
 * Kamino / Jupiter Lend: the official marks in public/logos (docs/design-system.md, Integration
 * logos), on a white tile because both are drawn for light backgrounds.
 */
export function ProtocolLogo({
  protocol,
  size = 18,
  className,
}: {
  protocol: "kamino" | "jupiter";
  size?: number;
  className?: string;
}) {
  return (
    <span
      title={PROTOCOL_NAME[protocol]}
      style={{ width: size, height: size, padding: Math.max(2, size * 0.16) }}
      className={cn("inline-grid shrink-0 place-items-center rounded-[28%] bg-paper", className)}
    >
      <Image
        src={`/logos/${protocol}.svg`}
        alt=""
        width={size}
        height={size}
        className="size-full object-contain"
      />
    </span>
  );
}

/** Overlapping logos (loan assets, protocols): each ringed in the surface colour. */
export function LogoStack({
  symbols,
  size = 22,
  max = 4,
  className,
}: {
  symbols: string[];
  size?: number;
  max?: number;
  className?: string;
}) {
  const shown = symbols.slice(0, max);
  return (
    <span className={cn("inline-flex items-center", className)}>
      {shown.map((s, i) => (
        <span
          key={`${s}:${i}`}
          className="rounded-full ring-2 ring-surface"
          style={{ marginLeft: i === 0 ? 0 : -size * 0.3, zIndex: shown.length - i }}
          title={s}
        >
          <TokenLogo symbol={s} size={size} />
        </span>
      ))}
      {symbols.length > max && (
        <span className="t-num ml-1.5 text-[11px] text-muted">+{symbols.length - max}</span>
      )}
    </span>
  );
}
