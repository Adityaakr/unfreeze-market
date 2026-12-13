import { cn } from "@/lib/cn";
import { PricePair } from "@/components/risk/price-pair";
import { RiskBadge } from "@/components/risk/risk-badge";
import { CoinGeckoAttribution } from "@/components/risk/coingecko-attribution";
import { MockIcon, SampleLabel } from "./mock-chrome";
import { GapSpark } from "./desk-mock";

const float = "rounded-[16.74px] bg-white shadow-float";

/** Job 1: show the gap. Oracle vs shadow widget plus a floating source-mix card. */
export function GapMock() {
  return (
    <div className="relative mx-auto w-full max-w-[460px] pt-2 pb-6">
      <div className="rounded-panel border border-line bg-white p-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-[17px] font-medium text-ink">
            <MockIcon name="clock" className="text-ink" /> NVDAx · per share
          </div>
          <SampleLabel />
        </div>
        <PricePair
          className="mt-4"
          oracle={181.42}
          shadow={176.9}
          band={[175.8, 177.6]}
          grade="A"
          oracleUpdatedAt="2026-12-11T20:59:00Z"
        />
        <GapSpark className="mt-4" width={400} height={84} />
        <div className="mt-3 flex items-center justify-between border-t border-line-2 pt-3">
          <span className="t-num text-[12px] text-muted">5 live sources · band 1.0%</span>
          <CoinGeckoAttribution className="text-[11px]" />
        </div>
      </div>
      <div className={cn(float, "absolute -bottom-2 -left-3 w-[210px] p-4 md:-left-10")}>
        <div className="text-[12px] text-muted">Source mix (weight)</div>
        {[
          { k: "Equity perps", v: 62 },
          { k: "Solana pools", v: 27 },
          { k: "Other venues", v: 11 },
        ].map((r) => (
          <div key={r.k} className="mt-2">
            <div className="flex justify-between text-[12px] text-ink">
              {r.k}
              <span className="t-num">{r.v}%</span>
            </div>
            <div className="mt-1 h-1.5 rounded-full bg-off-white">
              <div className="h-full rounded-full bg-primary" style={{ width: `${r.v}%` }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Job 2: project the unfreeze. Health now vs at shadow, odds at T1 and T2. */
export function ProjectionMock() {
  return (
    <div className="relative mx-auto w-full max-w-[300px] pb-10">
      <div className="rounded-[16.19px] bg-white p-4 shadow-panel">
        <div className="flex items-center justify-between text-[14px] text-ink">
          Kamino xStocks loan
          <span className="rounded-[8px] border border-line px-2 py-0.5 text-[11px] text-muted">
            NVDAx / USDC
          </span>
        </div>
        {[
          { k: "Health now (oracle)", v: "1.31", lvl: "safe" as const },
          { k: "Health at shadow", v: "1.12", lvl: "watch" as const },
          { k: "Low band", v: "1.09", lvl: "watch" as const },
        ].map((r) => (
          <div
            key={r.k}
            className="mt-3 flex items-center justify-between border-t border-line-2 pt-3"
          >
            <span className="text-[13px] text-body">{r.k}</span>
            <span className="flex items-center gap-2">
              <span className="t-num text-[15px] font-medium text-ink">{r.v}</span>
              <RiskBadge level={r.lvl} />
            </span>
          </div>
        ))}
      </div>
      <div className={cn(float, "absolute -right-4 -bottom-2 w-[220px] p-4 md:-right-12")}>
        <div className="text-[12px] text-muted">P(liquidation)</div>
        {[
          { k: "by T1 · Sun 20:00", v: 0.07 },
          { k: "by T2 · Mon 09:30", v: 0.11 },
        ].map((r) => (
          <div key={r.k} className="mt-2.5">
            <div className="flex justify-between text-[12px] text-ink">
              <span className="t-num">{r.k}</span>
              <span className="t-num font-medium">{Math.round(r.v * 100)}%</span>
            </div>
            <div className="mt-1 h-1.5 rounded-full bg-off-white">
              <div
                className="h-full rounded-full bg-primary"
                style={{ width: `${r.v * 100 * 3}%` }}
              />
            </div>
          </div>
        ))}
        <div className="t-num mt-2 text-[10px] text-muted">n = 412 weekends · sample</div>
      </div>
    </div>
  );
}

/** Job 3: fix it. Three options with cost and resulting health. */
export function FixMock() {
  const rows = [
    { k: "Repay from wallet", amt: "1,840 USDC", cost: "network fee", h: "1.25", best: true },
    { k: "Repay with collateral", amt: "10.6 NVDAx", cost: "≈ 0.31% swap + flash", h: "1.25" },
    { k: "Add collateral", amt: "12.1 SPYx", cost: "network fee", h: "1.25" },
  ];
  return (
    <div className="mx-auto w-full max-w-[360px] rounded-panel border border-line bg-white p-4">
      <div className="flex items-center justify-between">
        <span className="text-[14px] font-medium text-ink">Restore health 1.25 at low band</span>
        <SampleLabel />
      </div>
      <div className="mt-3 flex flex-col gap-2">
        {rows.map((r) => (
          <div
            key={r.k}
            className={cn(
              "flex items-center justify-between rounded-[12px] border px-3 py-2.5",
              r.best ? "border-primary/40 bg-lilac-3" : "border-line-2",
            )}
          >
            <div>
              <div className="text-[13px] font-medium text-ink">{r.k}</div>
              <div className="text-[11px] text-muted">{r.cost}</div>
            </div>
            <div className="text-right">
              <div className="t-num text-[13px] text-ink">{r.amt}</div>
              <div className="t-num text-[11px] text-muted">→ H {r.h}</div>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-center justify-between rounded-[12px] bg-off-white px-3 py-2">
        <span className="inline-flex items-center gap-1.5 text-[12px] text-ink">
          <MockIcon name="check" className="size-4 text-primary" /> simulateTransaction passed
        </span>
        <span className="rounded-[10px] bg-primary px-3 py-1.5 text-[12px] font-medium text-white">
          Sign
        </span>
      </div>
    </div>
  );
}

/** Job 4: insure it. Payout curve with strike and width. */
export function CoverMock() {
  return (
    <div className="relative mx-auto w-full max-w-[400px] rounded-panel border border-line bg-white p-5">
      <div className="flex items-center justify-between">
        <span className="text-[14px] font-medium text-ink">Gap cover · NVDAx weekend</span>
        <span className="rounded-pill bg-lilac-3 px-2 py-0.5 text-[11px] text-primary ring-1 ring-lilac-2">
          Signed quote
        </span>
      </div>
      <svg viewBox="0 0 340 130" className="mt-3 w-full" aria-hidden>
        <defs>
          <linearGradient id="cv" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#7350FF" stopOpacity=".22" />
            <stop offset="1" stopColor="#7350FF" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[20, 30, 42, 58, 76, 92, 98, 92, 76, 58, 42, 30, 20].map((h, i) => (
          <rect key={i} x={20 + i * 23} y={118 - h} width="16" height={h} rx="3" fill="#E3DCFF" />
        ))}
        <path d="M20 26 L120 26 L190 104 L330 104" fill="none" stroke="#7350FF" strokeWidth="2.4" />
        <path d="M20 26 L120 26 L190 104 L330 104 L330 118 L20 118 Z" fill="url(#cv)" />
        <line x1="190" x2="190" y1="10" y2="118" stroke="#0c0c0c" strokeDasharray="3 3" />
        <line x1="120" x2="120" y1="10" y2="118" stroke="#818898" strokeDasharray="3 3" />
        <text x="194" y="18" fontSize="10" fill="#0c0c0c">
          strike −8%
        </text>
        <text x="74" y="18" fontSize="10" fill="#818898">
          −18%
        </text>
      </svg>
      <div className="mt-2 grid grid-cols-3 gap-2 text-center">
        {[
          { k: "Notional", v: "$5,000" },
          { k: "Premium", v: "$61.40" },
          { k: "P(payout)", v: "6.8%" },
        ].map((s) => (
          <div key={s.k} className="rounded-[10px] bg-off-white py-2">
            <div className="text-[11px] text-muted">{s.k}</div>
            <div className="t-num text-[14px] font-medium text-ink">{s.v}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Job 5: warn lenders. Market stress table. */
export function LenderMock() {
  const rows = [
    { w: "9cQe…2LmV", debt: "$184,200", h: 0.97, d: "−3.1%" },
    { w: "4tBn…aa7K", debt: "$96,050", h: 1.06, d: "+5.8%" },
    { w: "Hx2P…Q1rd", debt: "$71,900", h: 1.13, d: "+12.4%" },
    { w: "E8mk…v0Zs", debt: "$52,310", h: 1.42, d: "+31.0%" },
  ];
  return (
    <div className="w-full rounded-panel border border-line bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[14px] font-medium text-ink">
          Kamino xStocks · shortfall by scenario
        </span>
        <SampleLabel />
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2">
        {[
          { k: "Gap −5%", v: "$118k" },
          { k: "Gap −10%", v: "$402k" },
          { k: "Gap −20%", v: "$1.31M" },
        ].map((s) => (
          <div key={s.k} className="rounded-[10px] border border-line-2 p-2.5">
            <div className="t-num text-[11px] text-muted">{s.k}</div>
            <div className="t-num text-[16px] font-medium text-ink">{s.v}</div>
          </div>
        ))}
      </div>
      <table className="mt-3 w-full text-[12px]">
        <thead className="text-muted">
          <tr className="[&>th]:py-1.5 [&>th]:text-left [&>th]:font-normal">
            <th>Borrower</th>
            <th>Debt</th>
            <th>Health @ shadow</th>
            <th className="!text-right">Distance</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.w} className="border-t border-line-2 [&>td]:py-2">
              <td className="t-num text-ink">{r.w}</td>
              <td className="t-num text-ink">{r.debt}</td>
              <td>
                <span className="t-num mr-2 text-ink">{r.h.toFixed(2)}</span>
                <RiskBadge level={r.h < 1 ? "at-risk" : r.h < 1.15 ? "watch" : "safe"} />
              </td>
              <td className="t-num text-right text-body">{r.d}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
