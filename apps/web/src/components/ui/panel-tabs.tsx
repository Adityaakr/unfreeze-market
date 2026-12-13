"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";

/** Small segmented tabs over server-rendered panes; inactive panes stay in the DOM, hidden. */
export function PanelTabs({
  label,
  items,
  className,
}: {
  label: string;
  items: { key: string; label: string; count?: number; content: React.ReactNode }[];
  className?: string;
}) {
  const [on, setOn] = useState(items[0]?.key ?? "");
  return (
    <div className={cn("flex flex-col gap-4", className)}>
      <div role="tablist" aria-label={label} className="flex gap-1 rounded-[12px] bg-surface-2 p-1">
        {items.map((it) => (
          <button
            key={it.key}
            type="button"
            role="tab"
            aria-selected={on === it.key}
            onClick={() => setOn(it.key)}
            className={cn(
              "flex-1 rounded-[9px] px-3 py-1.5 text-[13px] font-medium transition-[background-color,color,box-shadow] duration-150",
              on === it.key ? "bg-white text-ink shadow-card" : "text-muted hover:text-ink",
            )}
          >
            {it.label}
            {it.count !== undefined && (
              <span className="t-num ml-1.5 text-[11px] text-muted">{it.count}</span>
            )}
          </button>
        ))}
      </div>
      {items.map((it) => (
        <div key={it.key} role="tabpanel" hidden={on !== it.key}>
          {it.content}
        </div>
      ))}
    </div>
  );
}
