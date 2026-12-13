"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";

interface Sample {
  request: string;
  fetchedAt: string;
  sample: unknown;
}

/** Fetches a sanitised live response of one endpoint from /api/cg/usage?sample=<id> on demand. */
export function SampleViewer({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<{ loading: boolean; data?: Sample; error?: string }>({
    loading: false,
  });

  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (!next || state.data || state.loading) return;
    setState({ loading: true });
    try {
      const r = await fetch(`/api/cg/usage?sample=${encodeURIComponent(id)}`);
      if (!r.ok) throw new Error(`${r.status}`);
      setState({ loading: false, data: (await r.json()) as Sample });
    } catch (e) {
      setState({ loading: false, error: e instanceof Error ? e.message : "failed" });
    }
  };

  return (
    <div>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        data-testid={`sample-${id}`}
        className={cn(
          "rounded-pill border px-3 py-1 text-[12px] font-medium transition-colors",
          open ? "border-ink bg-ink text-white" : "border-line-2 text-ink hover:border-ink",
        )}
      >
        {open ? "Hide sample" : "Live sample"}
      </button>
      {open && (
        <div className="mt-3 overflow-hidden rounded-[12px] border border-line-2 bg-soft">
          {state.loading && <p className="px-4 py-3 text-[12px] text-muted">Calling CoinGecko…</p>}
          {state.error && (
            <p className="px-4 py-3 text-[12px] text-muted">No sample right now ({state.error}).</p>
          )}
          {state.data && (
            <>
              <div className="flex flex-wrap justify-between gap-2 border-b border-line-2 px-4 py-2 text-[11px] text-muted">
                <span className="t-num break-all">GET {state.data.request}</span>
                <span className="t-num">
                  {state.data.fetchedAt.replace("T", " ").slice(0, 19)} UTC · arrays cut to 2
                </span>
              </div>
              <pre className="t-num max-h-[340px] overflow-auto px-4 py-3 text-[11px] leading-[1.55] text-body">
                {JSON.stringify(state.data.sample, null, 2)}
              </pre>
            </>
          )}
        </div>
      )}
    </div>
  );
}
