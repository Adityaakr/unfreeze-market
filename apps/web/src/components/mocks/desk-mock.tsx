import { cn } from "@/lib/cn";
import { fmtPct, fmtUsd } from "@/lib/format";
import { CoinGeckoAttribution } from "@/components/risk/coingecko-attribution";
import { MockIcon, MockSidebar, SampleLabel } from "./mock-chrome";
import { SAMPLE_ASSETS } from "./sample";

/**
 * Hero product mock: the Desk screen at 1080px design width, in the template's dashboard frame.
 * Static, illustrative values (labelled "Illustrative").
 */
export function DeskMock() {
  const stats = [
    { label: "Unfreeze (T1)", value: "Sun 20:00 ET", sub: "feed resumes", icon: "clock" as const },
    {
      label: "Assets on frozen oracle",
      value: "6 / 6",
      sub: "Kamino · Jupiter Lend",
      icon: "desk" as const,
    },
    { label: "Median gap", value: "−0.87%", sub: "shadow vs oracle", icon: "chart" as const },
    {
      label: "Debt at risk at shadow",
      value: "$412,600",
      sub: "health < 1, low band",
      icon: "shield" as const,
    },
  ];
  return (
    <div className="flex h-[640px] w-[1080px] overflow-hidden rounded-[22px] bg-white text-left">
      <MockSidebar active="desk" />
      <div className="flex min-w-0 flex-1 flex-col px-7 pt-5">
        <div className="flex items-center justify-between border-b border-line-2 pb-4">
          <div className="flex items-center gap-2 text-[13px] text-muted">
            Unfreeze <span>/</span> <span className="text-ink">Desk</span>
            <SampleLabel className="ml-2" />
          </div>
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-2 rounded-pill bg-lilac-3 px-3 py-1 text-[12px] text-primary ring-1 ring-lilac-2">
              <span className="size-1.5 rounded-full bg-primary" /> Oracle frozen since Fri 20:00 ET
            </span>
            <span className="grid size-9 place-items-center rounded-full border border-line text-ink">
              <MockIcon name="bell" />
            </span>
            <span className="inline-flex items-center gap-2 rounded-[12px] border border-line px-3 py-1.5 text-[12px] text-ink">
              <MockIcon name="wallet" className="size-4" />
              <span className="t-num">7xKX…9fQa</span>
            </span>
          </div>
        </div>

        <div className="flex items-center justify-between py-4">
          <div className="text-[20px] font-bold text-ink">Desk</div>
          <div className="flex gap-2">
            <span className="rounded-[10px] border border-line px-3.5 py-2 text-[13px] font-medium text-ink">
              Paste address
            </span>
            <span className="rounded-[10px] bg-primary px-3.5 py-2 text-[13px] font-medium text-white">
              Connect wallet
            </span>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-3">
          {stats.map((s) => (
            <div key={s.label} className="rounded-[14px] border border-line p-3.5">
              <div className="flex items-center justify-between text-[12px] text-muted">
                {s.label}
                <span className="grid size-7 place-items-center rounded-[8px] bg-lilac-3 text-primary">
                  <MockIcon name={s.icon} className="size-4" />
                </span>
              </div>
              <div className="t-num mt-2 text-[20px] leading-7 font-medium text-ink">{s.value}</div>
              <div className="mt-1 text-[11px] text-muted">{s.sub}</div>
            </div>
          ))}
        </div>

        <div className="mt-3 grid min-h-0 flex-1 grid-cols-[1fr_250px] gap-3">
          <div className="min-w-0 rounded-[14px] border border-line">
            <div className="flex items-center justify-between border-b border-line-2 px-4 py-2.5">
              <div className="flex items-center gap-2 text-[13px] text-ink">
                <MockIcon name="desk" className="size-4 text-muted" /> Collateral assets
              </div>
              <CoinGeckoAttribution className="text-[10px]" />
            </div>
            <table className="w-full text-[12px]">
              <thead className="text-muted">
                <tr className="[&>th]:px-4 [&>th]:py-2 [&>th]:text-left [&>th]:font-normal">
                  <th>Asset</th>
                  <th className="!text-right">Oracle</th>
                  <th className="!text-right">Shadow</th>
                  <th className="!text-right">Gap</th>
                  <th>Grade</th>
                  <th>Sources</th>
                </tr>
              </thead>
              <tbody>
                {SAMPLE_ASSETS.map((a) => {
                  const gap = a.shadow / a.oracle - 1;
                  const grey = a.grade === "C";
                  return (
                    <tr key={a.sym} className="border-t border-line-2 [&>td]:px-4 [&>td]:py-[7px]">
                      <td>
                        <div className="font-medium text-ink">{a.sym}</div>
                        <div className="text-[10px] text-muted">{a.name}</div>
                      </td>
                      <td className="t-num text-right text-ink">{fmtUsd(a.oracle)}</td>
                      <td className={cn("t-num text-right", grey ? "text-grey-value" : "text-ink")}>
                        {fmtUsd(a.shadow)}
                        <div className="text-[10px] text-muted">
                          {a.band[0].toFixed(1)}–{a.band[1].toFixed(1)}
                        </div>
                      </td>
                      <td
                        className={cn(
                          "t-num text-right font-medium",
                          grey ? "text-grey-value" : "text-primary",
                        )}
                      >
                        {fmtPct(gap)}
                      </td>
                      <td>
                        <span
                          className={cn(
                            "t-num rounded-[6px] px-1.5 py-0.5 text-[11px] ring-1 ring-inset",
                            grey
                              ? "text-grey-value ring-line"
                              : "bg-lilac-3 text-primary ring-lilac-2",
                          )}
                        >
                          {a.grade}
                        </span>
                      </td>
                      <td className="text-[11px] text-body">{a.src}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-col gap-3">
            <div className="rounded-[14px] border border-line p-3">
              <div className="mb-2 flex items-center gap-2 text-[13px] text-ink">
                <MockIcon name="clock" className="size-4 text-muted" /> Checkpoints
              </div>
              {[
                { t: "T1 · Sun 20:00 ET", d: "Overnight session, feed resumes" },
                { t: "T2 · Mon 09:30 ET", d: "Regular session opens" },
              ].map((c) => (
                <div
                  key={c.t}
                  className="mb-2 rounded-[10px] border border-line-2 bg-soft p-2.5 last:mb-0"
                >
                  <div className="t-num text-[12px] font-medium text-ink">{c.t}</div>
                  <div className="text-[11px] text-muted">{c.d}</div>
                </div>
              ))}
            </div>
            <div className="rounded-[14px] border border-line p-3">
              <div className="text-[12px] text-muted">NVDAx gap, last 48h</div>
              <GapSpark className="mt-2" />
              <div className="mt-1 flex justify-between text-[10px] text-muted">
                <span>Fri 20:00</span>
                <span>now</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Flat oracle line against a moving shadow line. */
export function GapSpark({
  className,
  width = 226,
  height = 70,
}: {
  className?: string;
  width?: number;
  height?: number;
}) {
  // Shadow drifts below the frozen oracle line over the weekend (y grows downward).
  const pts = [16, 17, 16, 19, 18, 21, 20, 24, 23, 26, 25, 29, 28, 31, 30, 34, 33, 36];
  const step = width / (pts.length - 1);
  const d = pts.map((y, i) => `${i ? "L" : "M"}${(i * step).toFixed(1)},${y + 18}`).join(" ");
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className={cn("w-full", className)} aria-hidden>
      <defs>
        <linearGradient id="gs-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#7350FF" stopOpacity=".18" />
          <stop offset="1" stopColor="#7350FF" stopOpacity="0" />
        </linearGradient>
      </defs>
      <line
        x1="0"
        x2={width}
        y1="34"
        y2="34"
        stroke="#818898"
        strokeDasharray="3 3"
        strokeWidth="1.2"
      />
      <path d={`${d} L${width},${height} L0,${height} Z`} fill="url(#gs-fill)" />
      <path d={d} fill="none" stroke="#7350FF" strokeWidth="2" strokeLinejoin="round" />
      <text x="2" y="30" fontSize="9" fill="#818898">
        oracle
      </text>
      <text x={width - 34} y={height - 4} fontSize="9" fill="#7350FF">
        shadow
      </text>
    </svg>
  );
}
