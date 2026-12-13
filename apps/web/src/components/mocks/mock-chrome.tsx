import { cn } from "@/lib/cn";
import { LogoMark } from "@/components/site/logo";

/** Small icon set used inside product mocks (stroke icons, 18px). */
export function MockIcon({
  name,
  className,
}: {
  name:
    | "desk"
    | "position"
    | "fix"
    | "cover"
    | "lender"
    | "replay"
    | "bell"
    | "wallet"
    | "clock"
    | "shield"
    | "spark"
    | "chart"
    | "check"
    | "chev";
  className?: string;
}) {
  const p: Record<string, React.ReactNode> = {
    desk: <path d="M3 4h14v9H3zM7 16h6" />,
    position: <path d="M4 15V9m4 6V5m4 10v-4m4 4V7" />,
    fix: (
      <path d="M12.5 3.5a3.5 3.5 0 0 0-4.6 4.4L3.5 12.3 5.7 14.5l4.4-4.4a3.5 3.5 0 0 0 4.4-4.6l-2 2-1.6-.4-.4-1.6 2-2Z" />
    ),
    cover: <path d="M10 2.5 4 5v4.5c0 3.6 2.6 6.5 6 8 3.4-1.5 6-4.4 6-8V5l-6-2.5Z" />,
    lender: <path d="M3 8 10 3l7 5M5 8v7m4-7v7m2-7v7m4-7v7M3 16h14" />,
    replay: <path d="M4 10a6 6 0 1 0 2-4.5M4 3v3h3M10 7v3.5l2.5 1.5" />,
    bell: <path d="M6 8a4 4 0 1 1 8 0c0 4 1.5 5 1.5 5h-11S6 12 6 8Zm2.5 7.5a1.5 1.5 0 0 0 3 0" />,
    wallet: <path d="M3.5 6.5h12a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-12zM3.5 6.5 13 3.5v3M13 11h1.5" />,
    clock: <path d="M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM10 6v4l2.5 1.5" />,
    shield: (
      <path d="M10 2.5 4 5v4.5c0 3.6 2.6 6.5 6 8 3.4-1.5 6-4.4 6-8V5l-6-2.5ZM7.5 10l2 2 3-3.5" />
    ),
    spark: (
      <path d="M10 2c.4 3.9 2.6 6.1 6.5 6.5-3.9.4-6.1 2.6-6.5 6.5-.4-3.9-2.6-6.1-6.5-6.5C7.4 8.1 9.6 5.9 10 2Z" />
    ),
    chart: <path d="M3 16h14M5 13l3-4 3 2 4-6" />,
    check: <path d="m5 10.5 3 3 7-7" />,
    chev: <path d="m8 5 5 5-5 5" />,
  };
  return (
    <svg
      viewBox="0 0 20 20"
      className={cn("size-[18px] shrink-0", className)}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {p[name]}
    </svg>
  );
}

/** Product sidebar used by the hero mock (mirrors the real /app shell). */
export function MockSidebar({ active = "desk" }: { active?: string }) {
  const items = ["desk", "position", "fix", "cover", "lender", "replay"] as const;
  return (
    <div className="flex w-[70px] shrink-0 flex-col items-center gap-2 border-r border-line-2 bg-soft py-4">
      <LogoMark className="mb-4 size-8" />
      {items.map((i) => (
        <div
          key={i}
          className={cn(
            "relative grid size-11 place-items-center rounded-[12px] text-muted",
            i === active && "bg-lilac-3 text-primary ring-1 ring-lilac-2",
          )}
        >
          {i === active && (
            <span className="absolute -left-[13px] h-6 w-[3px] rounded-r bg-primary" />
          )}
          <MockIcon name={i} />
        </div>
      ))}
    </div>
  );
}

export function SampleLabel({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "rounded-pill border border-line bg-white px-2 py-0.5 text-[10px] leading-4 tracking-wide text-muted uppercase",
        className,
      )}
    >
      Illustrative
    </span>
  );
}
