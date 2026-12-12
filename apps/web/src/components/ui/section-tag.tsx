import { cn } from "@/lib/cn";

/** Template "Section Tag": glass pill, 12px radius, hairline shadow, four-point sparkle. */
export function SectionTag({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2 rounded-tag bg-glass px-[18px] py-[9px] text-[16px] leading-[22px] text-ink shadow-tag backdrop-blur-sm",
        className,
      )}
    >
      <Sparkle />
      {children}
    </span>
  );
}

export function Sparkle({ className }: { className?: string }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 20 20"
      aria-hidden
      className={cn("shrink-0", className)}
    >
      <path
        d="M10 1.5c.5 4.6 3.4 7.6 8.5 8.5-5.1.9-8 3.9-8.5 8.5-.5-4.6-3.4-7.6-8.5-8.5 5.1-.9 8-3.9 8.5-8.5Z"
        fill="currentColor"
      />
    </svg>
  );
}
