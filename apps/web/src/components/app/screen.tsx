import { cn } from "@/lib/cn";

/** Title row every screen starts with. `actions` sits right on md+. */
export function ScreenHeader({
  title,
  lead,
  actions,
}: {
  title: string;
  lead?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-8 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div className="flex flex-col gap-2">
        <h1 className="text-[30px] leading-9 font-medium tracking-[-0.03em] text-ink md:text-[36px] md:leading-11">
          {title}
        </h1>
        {lead && <p className="t-body max-w-[640px] text-pretty">{lead}</p>}
      </div>
      {actions && <div className="flex shrink-0 gap-3">{actions}</div>}
    </div>
  );
}

/** White panel used for every block on a screen. */
export function ScreenPanel({
  title,
  aside,
  className,
  children,
}: {
  title?: string;
  aside?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={cn("rounded-card border border-line bg-white p-5 md:p-6", className)}>
      {(title || aside) && (
        <div className="mb-4 flex items-center justify-between gap-3">
          {title && <h2 className="text-[16px] font-medium text-ink">{title}</h2>}
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}

/** Placeholder body until the screen's worker lands. Says what will be here, never fakes data. */
export function ScreenPlaceholder({ items }: { items: string[] }) {
  return (
    <ScreenPanel title="Coming in this screen">
      <ul className="grid gap-3 md:grid-cols-2">
        {items.map((it) => (
          <li
            key={it}
            className="rounded-[12px] border border-dashed border-line-2 px-4 py-3 text-[14px] text-body"
          >
            {it}
          </li>
        ))}
      </ul>
    </ScreenPanel>
  );
}
