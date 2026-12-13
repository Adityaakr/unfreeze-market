import { ScreenPanel } from "@/components/app/screen";
import { compactUsd } from "@/lib/cg/format";
import { CoinGeckoAttribution, NumberDrawer } from "@/components/risk";
import { cn } from "@/lib/cn";
import type {
  CgAssetBundle,
  CgHolder,
  CgPerpSummary,
  CgPool,
  CgTokenFacts,
  CgTreasury,
} from "@/lib/cg/types";
import { DASH, fmtNum, fmtUsd } from "@/lib/format";
import type { Provenance } from "@/lib/provenance";
import { Change } from "./change";

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const DEX: Record<string, string> = {
  "raydium-clmm": "Raydium CLMM",
  raydium: "Raydium",
  "raydium-cp": "Raydium CP",
  orca: "Orca",
  meteora: "Meteora",
  "meteora-dlmm": "Meteora DLMM",
  "meteora-damm-v2": "Meteora DAMM",
  "pump-swap": "PumpSwap",
  byreal: "Byreal",
};
const dexName = (id: string) =>
  DEX[id] ?? id.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

function ago(sec: number | null): string {
  if (sec === null) return DASH;
  const s = Math.max(0, Math.round(Date.now() / 1000 - sec));
  if (s < 90) return `${s}s ago`;
  if (s < 5400) return `${Math.round(s / 60)}m ago`;
  if (s < 172800) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

export function Kpi({
  label,
  children,
  sub,
  provenance,
}: {
  label: string;
  children: React.ReactNode;
  sub?: React.ReactNode;
  provenance?: Provenance;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-card border border-line bg-white px-4 py-3.5">
      <span className="text-[12px] text-muted">{label}</span>
      <NumberDrawer
        provenance={provenance}
        className="t-num truncate text-left text-[20px] leading-7 font-medium text-ink"
      >
        {children}
      </NumberDrawer>
      {sub && <span className="truncate text-[12px] text-muted">{sub}</span>}
    </div>
  );
}

export function KpiRow({ d }: { d: CgAssetBundle }) {
  const r = d.rwa;
  const p = d.perps;
  const at = d.fetchedAt;
  const rwaSrc = `CoinGecko /rwas/${d.rwaId}?tokenized_market_data=true&perps_market_data=true`;
  const drvSrc = `CoinGecko /derivatives?rwa_ids=${d.rwaId}&contract_type=perpetual`;
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6" data-testid="cg-kpis">
      <Kpi
        label="Tokenized price"
        sub={<Change pct={r?.change24h} className="text-[12px]" />}
        provenance={{
          label: "Tokenized price",
          formula:
            "CoinGecko's aggregate price across every wrapper of the stock (xStocks, Ondo, bStocks…)",
          inputs: [
            { name: "Price", value: fmtUsd(r?.price) },
            { name: "24h high / low", value: `${fmtUsd(r?.high24h)} / ${fmtUsd(r?.low24h)}` },
          ],
          sources: [rwaSrc],
          asOf: r?.lastUpdated ?? at,
        }}
      >
        {fmtUsd(r?.price)}
      </Kpi>
      <Kpi
        label="Tokenized market cap"
        sub={r ? `${r.tokens.length} wrappers` : undefined}
        provenance={{
          label: "Tokenized market cap",
          formula: "Sum over wrappers, as CoinGecko reports it",
          inputs: [
            { name: "Market cap", value: compactUsd(r?.marketCap) },
            { name: "24h volume", value: compactUsd(r?.volume24h) },
          ],
          sources: [rwaSrc],
          asOf: r?.lastUpdated ?? at,
        }}
      >
        {compactUsd(r?.marketCap)}
      </Kpi>
      <Kpi
        label="Perp open interest"
        sub={p ? `${p.venues} venues` : undefined}
        provenance={{
          label: "Perp open interest",
          formula: "Σ open interest over perpetual venues",
          inputs: [
            { name: "Venues", value: String(p?.venues ?? DASH) },
            { name: "24h volume", value: compactUsd(p?.volume24h) },
          ],
          sources: [drvSrc],
          asOf: at,
        }}
      >
        {compactUsd(p?.openInterest)}
      </Kpi>
      <Kpi
        label="Funding (OI-weighted)"
        sub="per interval"
        provenance={{
          label: "Funding rate",
          formula:
            "Σ(funding_i × OI_i) / Σ OI_i over perpetual venues (our aggregate of CoinGecko fields)",
          inputs: (p?.rows ?? [])
            .slice(0, 5)
            .map((x) => ({
              name: x.venue,
              value: x.fundingRate === null ? DASH : `${x.fundingRate.toFixed(4)}%`,
            })),
          sources: [drvSrc],
          asOf: at,
        }}
      >
        {p?.fundingRate === null || p?.fundingRate === undefined
          ? DASH
          : `${p.fundingRate.toFixed(4)}%`}
      </Kpi>
      <Kpi
        label="Basis (OI-weighted)"
        sub="perp vs index"
        provenance={{
          label: "Basis",
          formula:
            "Σ(basis_i × OI_i) / Σ OI_i; basis is CoinGecko's perp-vs-index spread in percent",
          inputs: (p?.rows ?? [])
            .slice(0, 5)
            .map((x) => ({
              name: x.venue,
              value: x.basis === null ? DASH : `${x.basis.toFixed(3)}%`,
            })),
          sources: [drvSrc],
          asOf: at,
        }}
      >
        {p?.basis === null || p?.basis === undefined
          ? DASH
          : `${p.basis > 0 ? "+" : ""}${p.basis.toFixed(3)}%`}
      </Kpi>
      <Kpi
        label="Solana holders"
        sub={
          d.facts?.top10Share !== null && d.facts?.top10Share !== undefined
            ? `top 10 hold ${d.facts.top10Share.toFixed(1)}%`
            : undefined
        }
        provenance={{
          label: "Holders",
          formula: "Holder count of the collateral mint",
          inputs: [{ name: "Holders", value: fmtNum(d.facts?.holders, 0) }],
          sources: [`CoinGecko /onchain/networks/solana/tokens/${d.mint}/info`],
          asOf: at,
        }}
      >
        {fmtNum(d.facts?.holders, 0)}
      </Kpi>
    </div>
  );
}

export function PerpsPanel({ perps }: { perps: CgPerpSummary | null }) {
  return (
    <ScreenPanel title="Equity perps · funding and basis" aside={<CoinGeckoAttribution />}>
      {!perps || perps.rows.length === 0 ? (
        <p className="text-[13px] text-muted">No perpetual venues listed for this stock.</p>
      ) : (
        <div className="-mx-5 overflow-x-auto md:-mx-6">
          <table className="w-full min-w-[620px] text-[13px]" data-testid="perps-table">
            <thead className="text-[12px] text-muted">
              <tr className="[&>th]:px-5 [&>th]:py-2 [&>th]:text-left [&>th]:font-normal md:[&>th]:px-6">
                <th>Venue</th>
                <th className="!text-right">Price</th>
                <th className="!text-right">Basis</th>
                <th className="!text-right">Funding</th>
                <th className="!text-right">Open interest</th>
                <th className="!text-right">Last trade</th>
              </tr>
            </thead>
            <tbody>
              {perps.rows.map((r) => (
                <tr
                  key={`${r.venue}:${r.symbol}`}
                  className="border-t border-line-2 [&>td]:px-5 [&>td]:py-2 md:[&>td]:px-6"
                >
                  <td className="max-w-[200px]">
                    <div className="truncate font-medium text-ink">
                      {r.venue.replace(/ \((Futures|Derivatives)\)$/, "")}
                    </div>
                    <div className="t-num truncate text-[11px] text-muted">{r.symbol}</div>
                  </td>
                  <td className="t-num text-right text-ink">{fmtUsd(r.price)}</td>
                  <td className="t-num text-right">
                    {r.basis === null ? DASH : `${r.basis.toFixed(3)}%`}
                  </td>
                  <td
                    className={cn(
                      "t-num text-right",
                      (r.fundingRate ?? 0) > 0
                        ? "text-emerald-400"
                        : (r.fundingRate ?? 0) < 0
                          ? "text-orange-400"
                          : "",
                    )}
                  >
                    {r.fundingRate === null ? DASH : `${r.fundingRate.toFixed(4)}%`}
                  </td>
                  <td className="t-num text-right">{compactUsd(r.openInterest)}</td>
                  <td className="t-num text-right whitespace-nowrap text-muted">{ago(r.lastTradedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {perps && perps.venues > perps.rows.length && (
        <p className="mt-3 text-[12px] text-muted">
          Top {perps.rows.length} of {perps.venues} venues by open interest. Weighted funding and
          basis are our aggregate of CoinGecko fields.
        </p>
      )}
    </ScreenPanel>
  );
}

export function PoolsPanel({
  pools,
  symbol,
  mint,
}: {
  pools: CgPool[] | null;
  symbol: string;
  mint: string;
}) {
  return (
    <ScreenPanel title={`Solana pools · ${symbol}`} aside={<CoinGeckoAttribution />}>
      {!pools || pools.length === 0 ? (
        <p className="text-[13px] text-muted">No Solana pools found.</p>
      ) : (
        <div className="-mx-5 overflow-x-auto md:-mx-6">
          <table className="w-full min-w-[560px] text-[13px]" data-testid="pools-table">
            <thead className="text-[12px] text-muted">
              <tr className="[&>th]:px-5 [&>th]:py-2 [&>th]:text-left [&>th]:font-normal md:[&>th]:px-6">
                <th>Pool</th>
                <th className="!text-right">Price</th>
                <th className="!text-right">Reserve</th>
                <th className="!text-right">24h volume</th>
                <th className="!text-right">24h</th>
              </tr>
            </thead>
            <tbody>
              {pools.map((p) => (
                <tr
                  key={p.address}
                  className="border-t border-line-2 [&>td]:px-5 [&>td]:py-2 md:[&>td]:px-6"
                >
                  <td className="max-w-[220px]">
                    <a
                      href={`https://www.geckoterminal.com/solana/pools/${p.address}`}
                      target="_blank"
                      rel="noreferrer"
                      className="block truncate font-medium text-ink hover:text-primary"
                    >
                      {p.name}
                    </a>
                    <div className="truncate text-[11px] text-muted">
                      {dexName(p.dex)}
                      {p.baseMint !== mint && " · stock is the quote"}
                    </div>
                  </td>
                  <td className="t-num text-right text-ink">
                    {p.baseMint === mint ? fmtUsd(p.priceUsd) : DASH}
                  </td>
                  <td className="t-num text-right">{compactUsd(p.reserveUsd)}</td>
                  <td className="t-num text-right">{compactUsd(p.volume24h)}</td>
                  <td className="text-right">
                    {p.baseMint === mint ? (
                      <Change pct={p.change24h} />
                    ) : (
                      <span className="text-muted">{DASH}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </ScreenPanel>
  );
}

export function IssuersPanel({ d }: { d: CgAssetBundle }) {
  const tokens = d.rwa?.tokens ?? [];
  return (
    <ScreenPanel title="Every wrapper of this stock" aside={<CoinGeckoAttribution />}>
      {tokens.length === 0 ? (
        <p className="text-[13px] text-muted">CoinGecko lists no wrappers for this stock.</p>
      ) : (
        <div className="-mx-5 overflow-x-auto md:-mx-6">
          <table className="w-full min-w-[600px] text-[13px]" data-testid="issuers-table">
            <thead className="text-[12px] text-muted">
              <tr className="[&>th]:px-5 [&>th]:py-2 [&>th]:text-left [&>th]:font-normal md:[&>th]:px-6">
                <th>Token</th>
                <th>Issuer</th>
                <th>Chains</th>
                <th>Solana mint</th>
                <th className="!text-right">Perp OI</th>
              </tr>
            </thead>
            <tbody>
              {tokens.slice(0, 12).map((t) => (
                <tr
                  key={t.coinId}
                  className={cn(
                    "border-t border-line-2 [&>td]:px-5 [&>td]:py-2 md:[&>td]:px-6",
                    t.collateral && "bg-lilac-3",
                  )}
                >
                  <td>
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-ink">{t.symbol}</span>
                      {t.collateral && (
                        <span className="rounded-pill border border-primary/25 px-2 py-0.5 text-[10px] font-medium text-primary">
                          Loan collateral
                        </span>
                      )}
                    </div>
                    <div className="truncate text-[11px] text-muted">{t.name}</div>
                  </td>
                  <td className="text-body">{t.issuer ?? DASH}</td>
                  <td className="text-[12px] text-muted">{t.chains.length}</td>
                  <td className="t-num text-[12px]">
                    {t.solanaMint ? (
                      <a
                        href={`https://solscan.io/token/${t.solanaMint}`}
                        target="_blank"
                        rel="noreferrer"
                        className="hover:text-primary"
                      >
                        {short(t.solanaMint)}
                      </a>
                    ) : (
                      DASH
                    )}
                  </td>
                  <td className="t-num text-right">{compactUsd(t.perpsOpenInterest)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </ScreenPanel>
  );
}

export function FactsPanel({
  facts,
  holders,
  mint,
}: {
  facts: CgTokenFacts | null;
  holders: CgHolder[] | null;
  mint: string;
}) {
  const authority = (v: string | null) => (v === null ? DASH : v === "no" ? "Revoked" : "Active");
  return (
    <ScreenPanel title="Token facts" aside={<CoinGeckoAttribution />}>
      {!facts ? (
        <p className="text-[13px] text-muted">{DASH}</p>
      ) : (
        <div className="flex flex-col gap-5" data-testid="token-facts">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-[13px] md:grid-cols-3">
            <Fact label="GT score">
              {facts.gtScore === null ? DASH : `${facts.gtScore.toFixed(0)} / 100`}
            </Fact>
            <Fact label="Holders">{fmtNum(facts.holders, 0)}</Fact>
            <Fact label="Decimals">{facts.decimals ?? DASH}</Fact>
            <Fact label="Mint authority">{authority(facts.mintAuthority)}</Fact>
            <Fact label="Freeze authority">{authority(facts.freezeAuthority)}</Fact>
            <Fact label="Mint">
              <a
                href={`https://solscan.io/token/${mint}`}
                target="_blank"
                rel="noreferrer"
                className="t-num hover:text-primary"
              >
                {short(mint)}
              </a>
            </Fact>
          </dl>
          {facts.distribution.length > 0 && (
            <div>
              <div className="mb-2 text-[12px] text-muted">Holder distribution</div>
              <div className="flex h-2.5 overflow-hidden rounded-pill bg-soft-2">
                {facts.distribution.map((x, i) => (
                  <div
                    key={x.label}
                    title={`${x.label}: ${x.pct.toFixed(1)}%`}
                    style={{ width: `${x.pct}%`, opacity: 1 - i * 0.22 }}
                    className="h-full bg-primary"
                  />
                ))}
              </div>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted">
                {facts.distribution.map((x) => (
                  <span key={x.label}>
                    {x.label} <span className="t-num text-ink">{x.pct.toFixed(1)}%</span>
                  </span>
                ))}
              </div>
            </div>
          )}
          {holders && holders.length > 0 && (
            <div>
              <div className="mb-1 text-[12px] text-muted">Largest holders</div>
              <ul
                className="flex flex-col divide-y divide-line-2 text-[13px]"
                data-testid="top-holders"
              >
                {holders.slice(0, 6).map((h) => (
                  <li key={h.address} className="flex items-center justify-between gap-3 py-1.5">
                    <a
                      href={`https://solscan.io/account/${h.address}`}
                      target="_blank"
                      rel="noreferrer"
                      className="t-num truncate text-body hover:text-primary"
                    >
                      #{h.rank} {h.label ?? short(h.address)}
                    </a>
                    <span className="flex shrink-0 items-center gap-3">
                      <span className="t-num text-muted">{compactUsd(h.valueUsd)}</span>
                      <span className="t-num w-14 text-right text-ink">
                        {h.pct === null ? DASH : `${h.pct.toFixed(1)}%`}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {facts.description && (
            <p className="line-clamp-3 text-[12px] leading-5 text-muted">{facts.description}</p>
          )}
        </div>
      )}
    </ScreenPanel>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[12px] text-muted">{label}</dt>
      <dd className="truncate text-ink">{children}</dd>
    </div>
  );
}

export function TreasuryPanel({ t, shadow }: { t: CgTreasury; shadow?: number | null }) {
  const coin =
    t.coin === "bitcoin"
      ? "BTC"
      : t.coin === "solana"
        ? "SOL"
        : t.coin === "ethereum"
          ? "ETH"
          : t.coin;
  const src = `CoinGecko /public_treasury/${t.entity} + /simple/price?ids=${t.coin}`;
  return (
    <ScreenPanel title={`Treasury · ${t.name}`} aside={<CoinGeckoAttribution />}>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="treasury">
        <Kpi
          label={`${coin} held`}
          provenance={{
            label: `${coin} held`,
            formula: "Holdings reported for the entity",
            inputs: [{ name: "Amount", value: fmtNum(t.amount, 0) }],
            sources: [src],
          }}
        >
          {fmtNum(t.amount, 0)}
        </Kpi>
        <Kpi
          label={`${coin} per share`}
          provenance={{
            label: "Amount per share",
            formula: "Holdings / shares outstanding (CoinGecko amount_per_share)",
            inputs: [
              { name: "Per share", value: t.perShare === null ? DASH : t.perShare.toPrecision(4) },
            ],
            sources: [src],
          }}
        >
          {t.perShare === null ? DASH : t.perShare.toPrecision(4)}
        </Kpi>
        <Kpi
          label="Asset value / share"
          sub={t.coinPrice ? `${coin} ${fmtUsd(t.coinPrice, 0)}` : undefined}
          provenance={{
            label: "Asset value per share",
            formula: "Treasury value / shares (CoinGecko total_asset_value_per_share_usd)",
            inputs: [
              { name: "Value per share", value: fmtUsd(t.navPerShare) },
              { name: "Coin price", value: fmtUsd(t.coinPrice) },
            ],
            sources: [src],
          }}
        >
          {fmtUsd(t.navPerShare)}
        </Kpi>
        <Kpi
          label="mNAV"
          sub={
            shadow && t.navPerShare
              ? `shadow / NAV ${(shadow / t.navPerShare).toFixed(2)}×`
              : undefined
          }
          provenance={{
            label: "mNAV",
            formula: "Market cap / treasury value (CoinGecko m_nav)",
            inputs: [{ name: "mNAV", value: t.mNav === null ? DASH : t.mNav.toFixed(2) }],
            sources: [src],
          }}
        >
          {t.mNav === null ? DASH : `${t.mNav.toFixed(2)}×`}
        </Kpi>
      </div>
      <p className="mt-3 text-[12px] leading-5 text-muted">
        Over a weekend the stock is shut but {coin} trades. The treasury model moves the shadow
        price with the coin leg: holdings per share × live {coin} price × mNAV.
      </p>
    </ScreenPanel>
  );
}

export function NewsPanel({ news }: { news: CgAssetBundle["news"] }) {
  if (!news || news.length === 0) return null;
  return (
    <ScreenPanel title="News and guides" aside={<CoinGeckoAttribution />}>
      <ul className="flex flex-col divide-y divide-line-2" data-testid="news">
        {news.map((n) => (
          <li key={n.url} className="py-2.5 first:pt-0 last:pb-0">
            <a
              href={n.url}
              target="_blank"
              rel="noreferrer"
              className="group flex flex-col gap-0.5"
            >
              <span className="text-[13px] leading-5 text-ink group-hover:text-primary">
                {n.title}
              </span>
              <span className="text-[11px] text-muted">
                {n.source ?? "CoinGecko"} ·{" "}
                {new Date(n.postedAt).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                })}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </ScreenPanel>
  );
}
