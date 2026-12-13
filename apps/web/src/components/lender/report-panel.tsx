"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";
import type { LenderData } from "@/lib/lender/types";
import { SectionHead } from "@/components/app/screen";
import { AppButton } from "@/components/ui/app-button";
import { Icon } from "@/components/ui/icon";

type Result = { ok: boolean; text: string } | null;

/** Weekend report: CSV / JSON export, a printable page and a one-off webhook POST of the same numbers. */
export function ReportPanel({ data }: { data: LenderData }) {
  const q = `market=${encodeURIComponent(data.market.key)}&mode=${data.mode}`;
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<Result>(null);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setRes(null);
    try {
      const r = await fetch("/api/lender/webhook", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url, market: data.market.key, mode: data.mode }),
      });
      const j = (await r.json()) as { ok?: boolean; status?: number; ms?: number; error?: string };
      setRes(
        j.error
          ? { ok: false, text: j.error }
          : { ok: !!j.ok, text: `Endpoint answered ${j.status} in ${j.ms} ms.` },
      );
    } catch (err) {
      setRes({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section data-testid="lender-report">
      <SectionHead
        title="Weekend report"
        description="The same numbers for a curator or a risk team: totals, top risks, scenarios, stale-price borrowing and suggested temporary limits."
      />
      <div className="grid gap-3 lg:grid-cols-[1fr_1.2fr]">
        <div className="app-card flex flex-col gap-4 p-5">
          <div className="flex items-center gap-3">
            <span className="grid size-9 place-items-center rounded-[11px] border border-line bg-surface-2 text-ink">
              <Icon name="docs" className="size-[18px]" />
            </span>
            <div>
              <div className="text-[15px] font-semibold text-ink">Export</div>
              <div className="text-[12px] text-muted">
                Every ranked loan in the CSV; JSON for machines
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <a
              data-testid="export-csv"
              href={`/api/lender/report?${q}&format=csv&download=1`}
              className="inline-flex h-9 items-center gap-1.5 rounded-[11px] bg-paper px-3.5 text-[13px] font-medium text-night"
            >
              <Icon name="docs" className="size-4" /> CSV
            </a>
            <a
              data-testid="export-json"
              href={`/api/lender/report?${q}&format=json&download=1`}
              className="inline-flex h-9 items-center gap-1.5 rounded-[11px] border border-line px-3.5 text-[13px] font-medium text-ink hover:bg-surface-2"
            >
              <Icon name="command" className="size-4" /> JSON
            </a>
            <AppButton
              size="sm"
              variant="outline"
              icon="arrowUpRight"
              href={`/app/lender/report?${q}`}
            >
              Printable page
            </AppButton>
          </div>
        </div>
        <form
          onSubmit={send}
          className="app-card flex flex-col gap-3 p-5"
          data-testid="webhook-form"
        >
          <div className="flex items-center gap-3">
            <span className="grid size-9 place-items-center rounded-[11px] border border-line bg-surface-2 text-ink">
              <Icon name="bell" className="size-[18px]" />
            </span>
            <div>
              <div className="text-[15px] font-semibold text-ink">Post to a webhook</div>
              <div className="text-[12px] text-muted">
                One POST of the report JSON to a public https endpoint. Nothing is stored.
              </div>
            </div>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <label className="sr-only" htmlFor="webhook-url">
              Webhook URL
            </label>
            <input
              id="webhook-url"
              type="url"
              required
              inputMode="url"
              placeholder="https://hooks.example.com/risk"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              className="h-10 min-w-0 flex-1 rounded-[12px] border border-line bg-surface-2 px-3.5 text-[13.5px] text-ink placeholder:text-faint focus:border-primary focus:outline-none"
            />
            <AppButton
              size="sm"
              variant="primary"
              type="submit"
              disabled={busy || !url}
              className="h-10"
            >
              {busy ? "Sending…" : "Send report"}
            </AppButton>
          </div>
          {res && (
            <p
              role="status"
              data-testid="webhook-result"
              className={cn("text-[13px]", res.ok ? "text-body" : "text-muted")}
            >
              {res.ok ? "Sent. " : "Not sent: "}
              {res.text}
            </p>
          )}
        </form>
      </div>
    </section>
  );
}
