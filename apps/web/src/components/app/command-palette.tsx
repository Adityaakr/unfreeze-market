"use client";

import { AnimatePresence, motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/cn";
import { ASSET_LIST } from "@/lib/logos";
import { DEMO_WALLETS } from "@/lib/desk/wallets";
import { shortAddr } from "@/lib/desk/text";
import { Icon } from "@/components/ui/icon";
import { AssetLogo } from "@/components/tokens/token-logo";

import { APP_SCREENS, SCREEN_ICON } from "./app-nav";

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

interface Item {
  id: string;
  group: "Wallet" | "Screens" | "Assets" | "Real wallets";
  label: string;
  hint: string;
  href: string;
  lead: React.ReactNode;
  keywords: string;
}

const BASE_ITEMS: Item[] = [
  ...APP_SCREENS.map((s) => ({
    id: s.href,
    group: "Screens" as const,
    label: s.label,
    hint: s.blurb,
    href: s.href,
    lead: <Icon name={SCREEN_ICON[s.href]} className="size-[18px] text-muted" />,
    keywords: `${s.label} ${s.blurb}`.toLowerCase(),
  })),
  ...ASSET_LIST.map((a) => ({
    id: `asset:${a.asset}`,
    group: "Assets" as const,
    label: a.asset,
    hint: a.name,
    href: `/app/desk/${a.asset}`,
    lead: <AssetLogo asset={a.asset} size={22} />,
    keywords: `${a.asset} ${a.asset}x ${a.name}`.toLowerCase(),
  })),
  ...DEMO_WALLETS.map((w) => ({
    id: `wallet:${w.owner}`,
    group: "Real wallets" as const,
    label: shortAddr(w.owner),
    hint: w.label,
    href: `/app/position?wallet=${w.owner}`,
    lead: <Icon name="wallet" className="size-[18px] text-muted" />,
    keywords: `${w.owner} ${w.label}`.toLowerCase(),
  })),
];

/** Opens with ⌘K / Ctrl+K or "/". Search screens, assets and wallets; paste any address. */
export function useCommandPalette() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      } else if (
        e.key === "/" &&
        !/input|textarea|select/i.test((e.target as HTMLElement)?.tagName ?? "")
      ) {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return { open, setOpen };
}

const noop = () => () => {};

/** Rendered into document.body: the top bar's backdrop-filter would trap a fixed overlay. */
export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const mounted = useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
  return mounted
    ? createPortal(
        <div className="theme-app contents">
          <Palette open={open} onClose={onClose} />
        </div>,
        document.body,
      )
    : null;
}

function Palette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  const items = useMemo(() => {
    const t = q.trim();
    const lower = t.toLowerCase();
    const out: Item[] = [];
    if (BASE58.test(t))
      out.push({
        id: `open:${t}`,
        group: "Wallet",
        label: `Open ${shortAddr(t)}`,
        hint: "Project this wallet's loans at the unfreeze",
        href: `/app/position?wallet=${t}`,
        lead: <Icon name="wallet" className="size-[18px] text-primary" />,
        keywords: "",
      });
    const words = lower.split(/\s+/).filter(Boolean);
    out.push(...BASE_ITEMS.filter((i) => words.every((w) => i.keywords.includes(w))));
    return out;
  }, [q]);

  const close = useCallback(() => {
    setQ("");
    setSel(0);
    onClose();
  }, [onClose]);

  const go = useCallback(
    (i: Item | undefined) => {
      if (!i) return;
      close();
      router.push(i.href);
    },
    [close, router],
  );

  useEffect(() => {
    if (open) requestAnimationFrame(() => input.current?.focus());
  }, [open]);

  const groups = useMemo(() => {
    const g = new Map<string, { item: Item; index: number }[]>();
    items.forEach((item, index) =>
      g.set(item.group, [...(g.get(item.group) ?? []), { item, index }]),
    );
    return [...g];
  }, [items]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[60] flex items-start justify-center bg-[#02050c]/70 px-4 pt-[12vh] backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={close}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Search"
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 500, damping: 40 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[600px] overflow-hidden rounded-[20px] border border-line bg-surface shadow-float"
          >
            <div className="flex items-center gap-3 border-b border-line px-4">
              <Icon name="search" className="size-[18px] text-muted" />
              <input
                ref={input}
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setSel(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") close();
                  else if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setSel((s) => Math.min(items.length - 1, s + 1));
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setSel((s) => Math.max(0, s - 1));
                  } else if (e.key === "Enter") go(items[sel]);
                }}
                placeholder="Search assets, screens, or paste a wallet…"
                spellCheck={false}
                autoComplete="off"
                data-testid="command-input"
                className="h-14 min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-muted"
              />
              <kbd className="t-num rounded-[6px] border border-line px-1.5 py-0.5 text-[11px] text-muted">
                esc
              </kbd>
            </div>
            <div className="max-h-[52vh] overflow-y-auto p-2">
              {items.length === 0 && (
                <p className="px-3 py-6 text-center text-[13px] text-muted">
                  No match. Paste a full Solana address to open any wallet.
                </p>
              )}
              {groups.map(([group, rows]) => (
                <div key={group} className="pb-1">
                  <div className="t-eyebrow px-3 pt-2 pb-1.5">{group}</div>
                  {rows.map(({ item, index }) => (
                    <button
                      key={item.id}
                      type="button"
                      onMouseEnter={() => setSel(index)}
                      onClick={() => go(item)}
                      className={cn(
                        "flex w-full items-center gap-3 rounded-[12px] px-3 py-2.5 text-left transition-colors",
                        index === sel ? "bg-surface-2" : "hover:bg-surface-2",
                      )}
                    >
                      {item.lead}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[14px] font-medium text-ink">
                          {item.label}
                        </span>
                      </span>
                      <span className="truncate text-[12px] text-muted">{item.hint}</span>
                      {index === sel && <Icon name="chev" className="size-4 text-muted" />}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
