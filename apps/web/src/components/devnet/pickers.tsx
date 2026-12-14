"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "@/components/ui/icon";
import { ProtocolLogo, TokenLogo } from "@/components/tokens/token-logo";
import { cn } from "@/lib/cn";
import type { DevnetFeedView, DevnetMarketView } from "@/lib/devnet/types";
import { fmtAmount } from "@/lib/format";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink/70";

/**
 * Market as two cards in a radio group: the protocol's own mark, its name and one line on what it
 * lists. Arrow keys move the choice, as in a native radio group.
 */
export function MarketPicker({
  markets,
  value,
  onChange,
  labelId,
}: {
  markets: DevnetMarketView[];
  value: string;
  onChange: (key: string) => void;
  labelId: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const index = Math.max(
    0,
    markets.findIndex((m) => m.key === value),
  );
  const move = (to: number) => {
    const n = (to + markets.length) % markets.length;
    const m = markets[n];
    if (!m) return;
    onChange(m.key);
    refs.current[n]?.focus();
  };
  return (
    <div
      role="radiogroup"
      aria-labelledby={labelId}
      className="grid grid-cols-2 gap-2.5"
      data-testid="devnet-market"
    >
      {markets.map((m, i) => {
        const on = i === index;
        return (
          <button
            key={m.key}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(m.key)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight" || e.key === "ArrowDown") {
                e.preventDefault();
                move(i + 1);
              } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
                e.preventDefault();
                move(i - 1);
              }
            }}
            data-testid={`devnet-market-${m.key}`}
            className={cn(
              "relative flex min-w-0 flex-col items-start gap-2.5 rounded-[16px] border p-3 text-left sm:flex-row sm:items-center sm:gap-3 transition-[border-color,background-color,box-shadow] duration-200 ease-out",
              FOCUS,
              on
                ? "border-primary/60 bg-lilac-3 shadow-[0_0_0_3px_var(--color-lilac-2)]"
                : "border-line bg-surface hover:border-lilac hover:bg-surface-2",
            )}
          >
            <ProtocolLogo
              protocol={m.protocol}
              size={36}
              className="shadow-[0_1px_2px_rgb(0_0_0/0.08)] ring-1 ring-line"
            />
            <span className="flex min-w-0 flex-col sm:pr-4">
              <span className="text-[14px] leading-5 font-medium text-ink">{m.name}</span>
              <span className="text-[12px] leading-4 text-muted">
                {m.feeds.length} xStocks · borrow USDC
              </span>
            </span>
            <span
              aria-hidden
              className={cn(
                "absolute top-2 right-2 grid size-4 place-items-center rounded-full transition-opacity duration-200",
                on ? "bg-primary text-white opacity-100" : "opacity-0",
              )}
            >
              <Icon name="check" className="size-3" />
            </span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Collateral as a listbox: each xStock with its logo, ticker, name and what the wallet holds.
 * Keyboard: Enter, Space or the arrows open it; arrows, Home and End move; Enter or Space picks;
 * Escape or Tab closes; a letter jumps to the next ticker that starts with it.
 */
export function CollateralPicker({
  feeds,
  value,
  onChange,
  balances,
  labelId,
}: {
  feeds: DevnetFeedView[];
  value: string;
  onChange: (symbol: string) => void;
  /** Shares in the connected wallet by symbol; null when no wallet or not read yet. */
  balances: Record<string, number> | null;
  labelId: string;
}) {
  const id = useId();
  const listId = `${id}-list`;
  const [open, setOpen] = useState(false);
  const selected = Math.max(
    0,
    feeds.findIndex((f) => f.symbol === value),
  );
  const [active, setActive] = useState(selected);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const current = feeds[selected];

  useEffect(() => {
    if (!open) return;
    list.current?.focus();
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  useEffect(() => {
    if (open)
      list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  const show = (at = selected) => {
    setActive(at);
    setOpen(true);
  };
  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) trigger.current?.focus();
  };
  const pick = (i: number) => {
    const f = feeds[i];
    if (f) onChange(f.symbol);
    close();
  };
  const held = (symbol: string) => (balances ? (balances[symbol] ?? 0) : null);

  const onListKey = (e: React.KeyboardEvent) => {
    const last = feeds.length - 1;
    if (e.key === "ArrowDown") setActive((a) => Math.min(last, a + 1));
    else if (e.key === "ArrowUp") setActive((a) => Math.max(0, a - 1));
    else if (e.key === "Home") setActive(0);
    else if (e.key === "End") setActive(last);
    else if (e.key === "Enter" || e.key === " ") pick(active);
    else if (e.key === "Escape") close();
    else if (e.key === "Tab") {
      setOpen(false);
      return;
    } else if (/^[a-z]$/i.test(e.key)) {
      const k = e.key.toUpperCase();
      const order = feeds.map((_, i) => (active + 1 + i) % feeds.length);
      const hit = order.find((i) => feeds[i]?.symbol.toUpperCase().startsWith(k));
      if (hit !== undefined) setActive(hit);
    } else return;
    e.preventDefault();
  };

  return (
    <div ref={root} className="relative">
      <button
        ref={trigger}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-labelledby={`${labelId} ${id}-value`}
        onClick={() => (open ? close() : show())}
        onKeyDown={(e) => {
          if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
            e.preventDefault();
            show();
          }
        }}
        data-testid="devnet-symbol"
        data-value={current?.symbol ?? ""}
        className={cn(
          "flex w-full items-center gap-3 rounded-[16px] border bg-surface p-3 text-left transition-[border-color,box-shadow] duration-200 ease-out",
          FOCUS,
          open
            ? "border-primary/60 shadow-[0_0_0_3px_var(--color-lilac-2)]"
            : "border-line hover:border-lilac",
        )}
      >
        {current && <TokenLogo symbol={current.symbol} size={36} />}
        <span id={`${id}-value`} className="flex min-w-0 flex-1 flex-col">
          <span className="text-[14px] leading-5 font-medium text-ink">
            {current?.symbol ?? "Choose a stock"}
          </span>
          <span className="truncate text-[12px] leading-4 text-muted">{current?.name}</span>
        </span>
        {current && held(current.symbol) !== null && (
          <span className="flex shrink-0 flex-col items-end">
            <span className="t-num text-[13px] leading-5 text-ink">
              {fmtAmount(held(current.symbol), 3)}
            </span>
            <span className="text-[11px] leading-4 text-muted">in wallet</span>
          </span>
        )}
        <Icon
          name="chev"
          className={cn(
            "size-4 shrink-0 text-muted transition-transform duration-200",
            open ? "-rotate-90" : "rotate-90",
          )}
        />
      </button>

      {open && (
        <ul
          ref={list}
          id={listId}
          role="listbox"
          tabIndex={-1}
          aria-labelledby={labelId}
          aria-activedescendant={`${id}-opt-${active}`}
          onKeyDown={onListKey}
          className="absolute inset-x-0 top-[calc(100%+6px)] z-30 max-h-[320px] overflow-y-auto overscroll-contain rounded-[16px] border border-line bg-surface p-1.5 shadow-[0_12px_32px_-8px_rgb(12_12_12/0.18)] outline-none"
          data-testid="devnet-symbol-list"
        >
          {feeds.map((f, i) => {
            const on = i === selected;
            const h = held(f.symbol);
            return (
              <li
                key={f.symbol}
                id={`${id}-opt-${i}`}
                data-index={i}
                role="option"
                aria-selected={on}
                onPointerMove={() => setActive(i)}
                onClick={() => pick(i)}
                data-testid={`devnet-symbol-${f.symbol}`}
                className={cn(
                  "flex cursor-pointer items-center gap-3 rounded-[12px] px-2.5 py-2",
                  i === active ? "bg-surface-2" : "",
                )}
              >
                <TokenLogo symbol={f.symbol} size={32} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-[14px] leading-5 font-medium text-ink">{f.symbol}</span>
                  <span className="truncate text-[12px] leading-4 text-muted">{f.name}</span>
                </span>
                {h !== null && (
                  <span className="flex shrink-0 flex-col items-end">
                    <span
                      className={cn(
                        "t-num text-[13px] leading-5",
                        h > 0 ? "text-ink" : "text-faint",
                      )}
                    >
                      {fmtAmount(h, 3)}
                    </span>
                    <span className="text-[11px] leading-4 text-muted">in wallet</span>
                  </span>
                )}
                <span
                  aria-hidden
                  className={cn("w-4 shrink-0 text-primary", on ? "" : "invisible")}
                >
                  <Icon name="check" className="size-4" />
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
