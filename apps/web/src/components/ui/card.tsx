import { cn } from "@/lib/cn";

/** Template card: 16px radius, 1px warm border. `tone` picks white or tinted fill. */
export function Card({
  className,
  tone = "white",
  children,
  ...rest
}: React.HTMLAttributes<HTMLDivElement> & { tone?: "white" | "tint" | "soft" }) {
  return (
    <div
      className={cn(
        "rounded-card border border-line",
        tone === "white" && "bg-white",
        tone === "tint" && "bg-off-white",
        tone === "soft" && "bg-soft",
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  );
}

/** Inner product panel (the white floating widgets in template mocks): 24px radius. */
export function Panel({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("rounded-panel border border-line bg-white shadow-panel", className)}
      {...rest}
    >
      {children}
    </div>
  );
}
