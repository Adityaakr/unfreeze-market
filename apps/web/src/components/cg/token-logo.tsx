import { cn } from "@/lib/cn";

/**
 * Round token or protocol logo from CoinGecko's image CDN, with a monogram fallback when CoinGecko
 * has no image. Plain <img>: the CDN already serves sized PNGs.
 */
export function TokenLogo({
  src,
  symbol,
  size = 28,
  className,
}: {
  src: string | null | undefined;
  symbol: string;
  size?: number;
  className?: string;
}) {
  const style = { width: size, height: size };
  if (!src) {
    return (
      <span
        style={style}
        aria-hidden
        className={cn(
          "inline-flex shrink-0 items-center justify-center rounded-full bg-surface-3 font-semibold text-ink ring-1 ring-line",
          className,
        )}
      >
        <span style={{ fontSize: Math.max(9, size * 0.36) }}>
          {symbol.replace(/x$/, "").slice(0, 2).toUpperCase()}
        </span>
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      style={style}
      className={cn(
        "shrink-0 rounded-full bg-surface-3 object-cover ring-1 ring-white/10",
        className,
      )}
    />
  );
}

/** Overlapping logos (e.g. collateral over its loan asset). */
export function LogoStack({
  items,
  size = 22,
}: {
  items: { src: string | null | undefined; symbol: string }[];
  size?: number;
}) {
  return (
    <span className="inline-flex items-center">
      {items.map((it, i) => (
        <span
          key={`${it.symbol}-${i}`}
          style={{ marginLeft: i === 0 ? 0 : -size * 0.3 }}
          className="rounded-full ring-2 ring-surface"
        >
          <TokenLogo src={it.src} symbol={it.symbol} size={size} />
        </span>
      ))}
    </span>
  );
}
