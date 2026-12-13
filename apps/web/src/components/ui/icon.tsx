import { cn } from "@/lib/cn";

/** App icon set: 20px grid, 1.5 stroke, round caps. Decorative unless `label` is given. */
const PATHS = {
  desk: "M3.5 4.5h13v9h-13zM7.5 16.5h5M10 13.5v3",
  position: "M4 16V10m4 6V5m4 11v-4m4 4V8",
  fix: "M12.5 3.5a3.5 3.5 0 0 0-4.6 4.4L3.5 12.3l2.2 2.2 4.4-4.4a3.5 3.5 0 0 0 4.4-4.6l-2 2-1.6-.4-.4-1.6 2-2Z",
  cover: "M10 2.5 4 5v4.5c0 3.6 2.6 6.5 6 8 3.4-1.5 6-4.4 6-8V5l-6-2.5ZM7.5 10l2 2 3-3.5",
  lender: "M3 8 10 3.5 17 8M5 8v7m3.3-7v7m3.4-7v7M15 8v7M3 16.5h14",
  replay: "M4 10a6 6 0 1 0 1.8-4.3M4 3.5v3h3M10 7v3.5l2.5 1.5",
  search: "M9 15.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM14 14l3.5 3.5",
  bell: "M6 8a4 4 0 1 1 8 0c0 4 1.5 5 1.5 5h-11S6 12 6 8Zm2.5 7.5a1.5 1.5 0 0 0 3 0",
  docs: "M5 2.5h7l3.5 3.5v11.5H5zM12 2.5V6h3.5M7.5 10h5M7.5 13h5",
  home: "M3.5 9 10 3.5 16.5 9v7.5h-4.5v-5h-4v5H3.5z",
  wallet: "M3.5 6.5h12a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-12zM3.5 6.5 13 3.5v3M13 11h1.5",
  clock: "M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM10 6v4l2.5 1.5",
  chev: "m8 5 5 5-5 5",
  chevDown: "m5 8 5 5 5-5",
  arrowUpRight: "M6 14 14 6M7.5 6H14v6.5",
  x: "m5 5 10 10M15 5 5 15",
  grid: "M3.5 3.5h5v5h-5zM11.5 3.5h5v5h-5zM3.5 11.5h5v5h-5zM11.5 11.5h5v5h-5z",
  stock: "M3 15.5 7.5 11l3 3 6.5-7M12.5 7H17v4.5",
  etf: "M10 3a7 7 0 1 0 7 7h-7zM12 2.8A7 7 0 0 1 17.2 8H12z",
  treasury: "M10 2.5 17 6v1.5H3V6zM4.5 9.5v5m3.7-5v5m3.6-5v5m3.7-5v5M3 16.5h14",
  layers: "m10 3 7 4-7 4-7-4zM3 10.5l7 4 7-4M3 14l7 4 7-4",
  snow: "M10 2v16M3.1 6l13.8 8M3.1 14l13.8-8M8 3.5l2 1.5 2-1.5M8 16.5l2-1.5 2 1.5",
  spark:
    "M10 2c.4 3.9 2.6 6.1 6.5 6.5-3.9.4-6.1 2.6-6.5 6.5-.4-3.9-2.6-6.1-6.5-6.5C7.4 8.1 9.6 5.9 10 2Z",
  check: "m5 10.5 3 3 7-7",
  info: "M10 17.5a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15ZM10 9v4.5M10 6.5v.01",
  chart: "M3 16h14M5 13l3-4 3 2 4-6",
  filter: "M3 5h14M6 10h8M8.5 15h3",
  github:
    "M7.5 16.5c-3.5 1-3.5-1.5-5-2m10 4v-2.8a2.4 2.4 0 0 0-.7-1.9c2.3-.3 4.7-1.1 4.7-5.1a4 4 0 0 0-1.1-2.7 3.7 3.7 0 0 0-.1-2.7s-.9-.3-2.9 1.1a10 10 0 0 0-5.2 0C5.2 3 4.3 3.3 4.3 3.3a3.7 3.7 0 0 0-.1 2.7A4 4 0 0 0 3.1 8.7c0 4 2.4 4.8 4.7 5.1a2.4 2.4 0 0 0-.7 1.9v2.8",
  command:
    "M7 7h6v6H7zM7 7V5.5A1.5 1.5 0 1 0 5.5 7zM13 7V5.5A1.5 1.5 0 1 1 14.5 7zM7 13v1.5A1.5 1.5 0 1 1 5.5 13zM13 13v1.5a1.5 1.5 0 1 0 1.5-1.5z",
  drop: "M10 2.5s5 5.6 5 9a5 5 0 0 1-10 0c0-3.4 5-9 5-9Z",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({
  name,
  className,
  label,
  strokeWidth = 1.5,
}: {
  name: IconName;
  className?: string;
  label?: string;
  strokeWidth?: number;
}) {
  return (
    <svg
      viewBox="0 0 20 20"
      className={cn("size-[18px] shrink-0", className)}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
