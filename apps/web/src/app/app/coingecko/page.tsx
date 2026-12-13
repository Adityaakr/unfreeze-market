import type { Metadata } from "next";
import Link from "next/link";
import { ScreenHeader, ScreenPanel } from "@/components/app/screen";
import { SampleViewer } from "@/components/cg/sample-viewer";
import { CoinGeckoAttribution } from "@/components/risk";
import { loadUsage } from "@/lib/cg/usage";
import { fmtNum } from "@/lib/format";

export const metadata: Metadata = { title: "How we use CoinGecko" };
export const dynamic = "force-dynamic";

const GROUP_ORDER = [
  "Tokenized stocks",
  "Equity perps",
  "Solana onchain",
  "Treasury companies",
  "Coins and market",
  "Live stream",
  "Account",
] as const;

function Meter({
  label,
  value,
  max,
  note,
}: {
  label: string;
  value: number | null;
  max: number;
  note: string;
}) {
  const pct = value === null ? 0 : Math.min(100, (value / max) * 100);
  return (
    <div className="flex flex-col gap-2 rounded-card border border-line bg-white px-4 py-4">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[12px] text-muted">{label}</span>
        <span className="t-num text-[12px] text-muted">of {fmtNum(max, 0)}</span>
      </div>
      <span className="t-num text-[24px] leading-8 font-medium text-ink">
        {value === null ? "—" : fmtNum(value, 0)}
      </span>
      <div className="h-1.5 overflow-hidden rounded-pill bg-soft-2">
        <div className="h-full rounded-pill bg-primary" style={{ width: `${pct}%` }} />
      </div>
      <span className="text-[12px] text-muted">{note}</span>
    </div>
  );
}

export default async function Page() {
  const u = await loadUsage();
  const groups = GROUP_ORDER.map((g) => ({
    g,
    rows: u.catalog.filter((e) => e.group === g),
  })).filter((x) => x.rows.length);
  const webCount = u.catalog.filter((e) => e.callers.includes("web")).length;
  return (
    <>
      <ScreenHeader
        title="CoinGecko"
        headline="How Unfreeze uses the CoinGecko API"
        art="replay"
        lead={`Every market price in Unfreeze comes from the CoinGecko API: ${u.catalog.length} endpoints and the WebSocket stream, all called from our servers. The shadow price cannot exist without the perps, the RWA venues, the Solana pools and the treasury data below.`}
        actions={<CoinGeckoAttribution />}
      />
      <div className="flex flex-col gap-6">
        <div
          className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4"
          data-testid="cg-budget"
        >
          <Meter
            label="Credits used this month"
            value={u.key?.usedThisMonth ?? null}
            max={u.key?.monthlyCredits ?? u.budget.monthlyCredits}
            note={
              u.key
                ? `${fmtNum(u.key.remainingThisMonth, 0)} left on the ${u.key.plan === "Other" ? "Analyst" : u.key.plan} key`
                : "Key usage unavailable"
            }
          />
          <Meter
            label="Rate budget per minute"
            value={u.budget.recorderPerMinute + u.budget.webPerMinute}
            max={u.budget.planPerMinute}
            note={`Recorder ${u.budget.recorderPerMinute}, web ${u.budget.webPerMinute}, ${u.budget.headroomPerMinute} kept free`}
          />
          <Meter
            label="Web calls in the last minute"
            value={u.server.callsLastMinute}
            max={u.budget.webPerMinute}
            note={`This server instance; ${fmtNum(u.server.cache.hits, 0)} cache hits, ${fmtNum(u.server.cache.misses, 0)} misses`}
          />
          <Meter
            label="Live stream messages"
            value={u.stream.messages}
            max={Math.max(100, u.stream.messages)}
            note={
              u.stream.live
                ? `WebSocket live: ${u.stream.pools} pools, ${u.stream.tokens} tokens`
                : "WebSocket idle until a page asks for live data"
            }
          />
        </div>

        <ScreenPanel title="How the key stays safe and the budget holds">
          <ul className="grid gap-3 text-[13px] leading-5 text-body md:grid-cols-2">
            <li>
              The key lives in server environment variables only. Browsers call our routes (
              <code className="t-num text-[12px]">/api/cg/*</code>); live data reaches them as
              server-sent events bridged from CoinGecko&apos;s WebSocket.
            </li>
            <li>
              Every web read goes through one cache with request de-duplication and
              stale-while-revalidate, so a page opened by a hundred people costs one call per
              endpoint per TTL. Route responses also carry CDN cache headers.
            </li>
            <li>
              The minute recorder (Railway, 24/7) and the web app share the plan&apos;s 500 requests
              a minute under separate limiters; the recorder slows to every 5 minutes outside the
              weekend freeze.
            </li>
            <li>
              A missing or failed field renders a dash, never a zero or a guess. Scores, grades,
              weighted funding and the shadow price are computed by Unfreeze, not CoinGecko fields.
            </li>
          </ul>
        </ScreenPanel>

        {groups.map(({ g, rows }) => (
          <ScreenPanel key={g} title={g} aside={<CoinGeckoAttribution />}>
            <ul className="flex flex-col divide-y divide-line-2" data-testid="cg-catalog">
              {rows.map((e) => (
                <li key={e.id} className="flex flex-col gap-2 py-4 first:pt-0 last:pb-0">
                  <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
                    <div className="min-w-0 flex-1">
                      <a
                        href={e.docs}
                        target="_blank"
                        rel="noreferrer"
                        className="t-num block text-[13px] break-all text-ink hover:text-primary"
                      >
                        {e.path}
                      </a>
                      <p className="mt-1 text-[13px] leading-5 text-body">{e.powers}</p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-1.5 md:max-w-[300px] md:justify-end">
                      {e.screens.map((s) => (
                        <span
                          key={s}
                          className="rounded-pill bg-soft-2 px-2 py-0.5 text-[11px] text-ink"
                        >
                          {s}
                        </span>
                      ))}
                      <span className="rounded-pill border border-line-2 px-2 py-0.5 text-[11px] text-muted">
                        {e.plan}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[12px] text-muted">
                    <span>Called by {e.callers.join(" and ")}</span>
                    {e.ttlSec > 0 && (
                      <span>
                        Web cache {e.ttlSec >= 60 ? `${e.ttlSec / 60} min` : `${e.ttlSec} s`}
                      </span>
                    )}
                    {e.cadence && <span>Recorder: {e.cadence}</span>}
                    {e.sample && <SampleViewer id={e.id} />}
                  </div>
                </li>
              ))}
            </ul>
          </ScreenPanel>
        ))}

        <ScreenPanel title="This server, live">
          <p className="mb-3 text-[12px] text-muted">
            {webCount} endpoints are called by the web app. Calls since this instance started at{" "}
            {u.server.startedAt.replace("T", " ").slice(0, 16)} UTC:
          </p>
          {u.server.byPath.length === 0 ? (
            <p className="text-[13px] text-muted">
              No calls yet on this instance. Open an asset page and come back.
            </p>
          ) : (
            <div className="-mx-5 overflow-x-auto md:-mx-6">
              <table className="w-full min-w-[480px] text-[13px]" data-testid="cg-calls">
                <thead className="text-[12px] text-muted">
                  <tr className="[&>th]:px-5 [&>th]:py-2 [&>th]:text-left [&>th]:font-normal md:[&>th]:px-6">
                    <th>Endpoint</th>
                    <th className="!text-right">Calls</th>
                    <th className="!text-right">Errors</th>
                    <th className="!text-right">Avg ms</th>
                  </tr>
                </thead>
                <tbody>
                  {u.server.byPath.map((r) => (
                    <tr
                      key={r.path}
                      className="border-t border-line-2 [&>td]:px-5 [&>td]:py-2 md:[&>td]:px-6"
                    >
                      <td className="t-num text-[12px] break-all">{r.path}</td>
                      <td className="t-num text-right">{r.calls}</td>
                      <td className="t-num text-right">{r.errors}</td>
                      <td className="t-num text-right">{r.avgMs}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-4 text-[12px] text-muted">
            Try it:{" "}
            <Link href="/app/asset/TSLAx" className="text-ink underline-offset-2 hover:underline">
              TSLAx
            </Link>
            ,{" "}
            <Link href="/app/asset/MSTRx" className="text-ink underline-offset-2 hover:underline">
              MSTRx (treasury model)
            </Link>
            ,{" "}
            <Link href="/app/asset/NVDAx" className="text-ink underline-offset-2 hover:underline">
              NVDAx
            </Link>
            .
          </p>
        </ScreenPanel>
      </div>
    </>
  );
}
