import { cn } from "@/lib/cn";
import { Reveal } from "./reveal";
import { SectionTag } from "./section-tag";

/**
 * Template section frame: 140px vertical padding (80 on phone), 30px gutters (20 on phone),
 * content capped at 1280px.
 */
export function Section({
  id,
  className,
  innerClassName,
  tinted,
  children,
  flushTop,
}: {
  id?: string;
  className?: string;
  innerClassName?: string;
  tinted?: boolean;
  flushTop?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section
      id={id}
      className={cn(
        "relative w-full overflow-clip px-5 md:px-[30px]",
        flushTop ? "pb-20 md:pb-[100px] lg:pb-[140px]" : "py-20 md:py-[100px] lg:py-[140px]",
        tinted && "bg-off-white",
        className,
      )}
    >
      <div className={cn("mx-auto w-full max-w-[1280px]", innerClassName)}>{children}</div>
    </section>
  );
}

/** Centered section header: tag, H2, lead paragraph. Matches the template "Top content" block. */
export function SectionHeader({
  tag,
  title,
  lead,
  align = "center",
  className,
}: {
  tag: string;
  title: React.ReactNode;
  lead?: React.ReactNode;
  align?: "center" | "left";
  className?: string;
}) {
  const center = align === "center";
  return (
    <Reveal
      className={cn(
        "flex flex-col gap-6",
        center ? "items-center text-center" : "items-start",
        className,
      )}
    >
      <SectionTag>{tag}</SectionTag>
      <div className={cn("flex flex-col gap-5", center && "items-center")}>
        <h2 className={cn("t-h2 text-balance", center && "max-w-[640px]")}>{title}</h2>
        {lead && <p className={cn("t-body text-pretty", center && "max-w-[500px]")}>{lead}</p>}
      </div>
    </Reveal>
  );
}
