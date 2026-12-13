"use client";

import { motion } from "motion/react";
import { useId } from "react";
import { cn } from "@/lib/cn";
import { Icon, type IconName } from "./icon";

export interface TabItem<K extends string> {
  key: K;
  label: string;
  icon?: IconName;
  lead?: React.ReactNode;
  count?: number;
}

/** Row of tab pills with icons; the active pill slides. Scrolls sideways on small screens. */
export function TabPills<K extends string>({
  items,
  value,
  onChange,
  className,
  label = "Filter",
  testIdPrefix = "tab",
}: {
  items: TabItem<K>[];
  value: K;
  onChange: (k: K) => void;
  className?: string;
  label?: string;
  /** Prefix of each pill's data-testid, so two pill rows on one screen stay distinct. */
  testIdPrefix?: string;
}) {
  const id = useId();
  return (
    <div
      role="tablist"
      aria-label={label}
      className={cn("-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1", className)}
    >
      {items.map((t) => {
        const active = t.key === value;
        return (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={active}
            data-testid={`${testIdPrefix}-${t.key}`}
            onClick={() => onChange(t.key)}
            className={cn(
              "relative inline-flex h-10 shrink-0 items-center gap-2 rounded-[12px] px-3.5 text-[13.5px] font-medium transition-colors",
              active ? "text-primary" : "text-muted hover:bg-white/70 hover:text-ink",
            )}
          >
            {active && (
              <motion.span
                layoutId={`tab-pill-${id}`}
                className="absolute inset-0 rounded-[12px] border border-lilac-2 bg-white shadow-card"
                transition={{ type: "spring", stiffness: 480, damping: 40 }}
              />
            )}
            {t.lead ? (
              <span className="relative">{t.lead}</span>
            ) : (
              t.icon && <Icon name={t.icon} className="relative size-4" />
            )}
            <span className="relative">{t.label}</span>
            {t.count !== undefined && (
              <span
                className={cn(
                  "t-num relative text-[11.5px]",
                  active ? "text-primary/70" : "text-faint",
                )}
              >
                {t.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
