import type { Metadata } from "next";
import { SolanaWalletProvider } from "@/components/wallet/wallet-provider";
import Link from "next/link";
import { REPLICA_DEPLOYMENT, REPLICA_NOTE } from "@unfreeze/replica-client";
import { ScreenHeader, ScreenPanel } from "@/components/app/screen";
import { Checkpoints, Notice } from "@/components/desk/bits";
import { DevnetConsole, LiquidateButton } from "@/components/devnet/devnet-console";
import { NumberDrawer } from "@/components/risk";
import { explorerAddr } from "@/lib/devnet/net";
import { devnetStatus } from "@/lib/devnet/server";
import type { DevnetMarketView, DevnetStatus } from "@/lib/devnet/types";
import { fmtNum, fmtPct, fmtTimeUtc, fmtUsd } from "@/lib/format";

export const metadata: Metadata = { title: "Devnet live" };
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const KEEPER_STATUS =
  process.env.NEXT_PUBLIC_REPLICA_KEEPER_URL ?? "https://replica-keeper-production.up.railway.app";

export default async function Page() {
  let status: DevnetStatus | null = null;
  let error: string | null = null;
  try {
    status = await devnetStatus();
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  return (
    <>
      <ScreenHeader
        title="Devnet live"
        lead="The whole product on a devnet replica of Kamino xStocks and Jupiter Lend, with your own wallet set to devnet: every action is a transaction you sign. While the real market's oracle publishes, the replica oracle posts CoinGecko's live price of the real xStock every minute; when the real oracle freezes for the weekend, the replica freezes at the same price and unfreezes at the same moment."
      />
      {error || !status ? (
        <ScreenPanel title="Devnet unavailable">
          <p className="text-[14px] text-body" data-testid="devnet-error">
            Could not read the replica market on devnet: {error}
          </p>
        </ScreenPanel>
      ) : (
        <SolanaWalletProvider>
          <div className="flex flex-col gap-6" data-testid="devnet-page">
            <Checkpoints clock={status.clock} mode="live" />
            <DevnetConsole status={status} />
            {status.markets.map((m) => (
              <MarketPanel key={m.key} m={m} />
            ))}
            <ScreenPanel
              title="Replicas of real loans"
              aside={
                <span className="text-[12px] text-muted">
                  copied from the recorder&apos;s latest mainnet snapshot
                </span>
              }
            >
              <div className="overflow-x-auto">
                <table
                  className="w-full min-w-[720px] text-left text-[13px]"
                  data-testid="devnet-replicas"
                >
                  <thead className="text-[11px] text-muted">
                    <tr className="border-b border-line">
                      <th className="py-2 pr-3 font-normal">Loan</th>
                      <th className="py-2 pr-3 font-normal">Copies</th>
                      <th className="py-2 pr-3 text-right font-normal">Debt</th>
                      <th className="py-2 pr-3 text-right font-normal">Health now</th>
                      <th className="py-2 pr-3 text-right font-normal">Real loan&apos;s health</th>
                      <th className="py-2 font-normal" />
                    </tr>
                  </thead>
                  <tbody>
                    {status.positions.map((p) => (
                      <tr key={p.obligation} className="border-b border-line-2 last:border-0">
                        <td className="py-2.5 pr-3 text-ink">
                          {p.symbol}{" "}
                          <span className="text-muted">
                            · {p.marketName.replace(" (devnet replica)", "")}
                          </span>
                        </td>
                        <td className="t-num py-2.5 pr-3 text-muted" title={p.mirrors.account}>
                          {p.mirrors.protocol} {short(p.mirrors.account)}
                          {p.mirrors.scale < 1 && (
                            <>
                              {" "}
                              · ×{fmtNum(p.mirrors.scale, 4)} of {fmtUsd(p.mirrors.debtUsd, 0)}
                            </>
                          )}
                        </td>
                        <td className="t-num py-2.5 pr-3 text-right text-ink">
                          {fmtUsd(p.debtUsd, 2)}
                        </td>
                        <td className="t-num py-2.5 pr-3 text-right text-ink">
                          {p.health !== null ? fmtNum(p.health, 3) : "liquidated"}
                        </td>
                        <td className="t-num py-2.5 pr-3 text-right text-muted">
                          {fmtNum(p.healthAtSeed, 3)}
                        </td>
                        <td className="py-2.5 text-right">
                          {p.health !== null && p.health < 1 ? (
                            <LiquidateButton obligation={p.obligation} />
                          ) : (
                            <Link
                              className="text-primary underline-offset-4 hover:underline"
                              href={`/app/position?net=devnet&wallet=${p.owner}`}
                            >
                              Open
                            </Link>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </ScreenPanel>
            <Notice>{REPLICA_NOTE}</Notice>
            <p className="text-[12px] leading-5 text-muted">
              Program{" "}
              <a
                className="t-num underline-offset-4 hover:underline"
                href={explorerAddr(REPLICA_DEPLOYMENT.programId)}
                target="_blank"
                rel="noreferrer"
              >
                replica_lending {short(REPLICA_DEPLOYMENT.programId)}
              </a>{" "}
              · keeper{" "}
              <a
                className="t-num underline-offset-4 hover:underline"
                href={explorerAddr(status.keeper)}
                target="_blank"
                rel="noreferrer"
              >
                {short(status.keeper)}
              </a>{" "}
              (
              <a
                className="underline-offset-4 hover:underline"
                href={KEEPER_STATUS}
                target="_blank"
                rel="noreferrer"
              >
                last pass
              </a>
              ) · read {fmtTimeUtc(status.readAt)}
            </p>
          </div>
        </SolanaWalletProvider>
      )}
    </>
  );
}

function MarketPanel({ m }: { m: DevnetMarketView }) {
  return (
    <ScreenPanel
      title={m.name}
      aside={
        <span className="t-num text-[12px] text-muted">
          copies {m.mirrors} · close factor {fmtPct(m.closeFactor, 0, false)} · debt{" "}
          {fmtUsd(m.totalDebtUsd, 0)}
          {m.liquidityUsd !== null && <> · liquidity {fmtUsd(m.liquidityUsd, 0)}</>}
        </span>
      }
    >
      <div className="overflow-x-auto">
        <table
          className="w-full min-w-[760px] text-left text-[13px]"
          data-testid={`devnet-feeds-${m.key}`}
        >
          <thead className="text-[11px] text-muted">
            <tr className="border-b border-line">
              <th className="py-2 pr-3 font-normal">Stock</th>
              <th className="py-2 pr-3 text-right font-normal">Replica oracle</th>
              <th className="py-2 pr-3 text-right font-normal">Shadow</th>
              <th className="py-2 pr-3 text-right font-normal">Gap</th>
              <th className="py-2 pr-3 font-normal">Oracle</th>
              <th className="py-2 pr-3 text-right font-normal">LTV / liq.</th>
            </tr>
          </thead>
          <tbody>
            {m.feeds.map((f) => (
              <tr key={f.symbol} className="border-b border-line-2 last:border-0">
                <td className="py-2.5 pr-3 text-ink">
                  {f.symbol} <span className="text-muted">{f.name}</span>
                </td>
                <td className="t-num py-2.5 pr-3 text-right text-ink">
                  <NumberDrawer
                    provenance={{
                      label: `${f.symbol} replica oracle`,
                      formula: "per share = posted price per protocol unit / Scaled UI multiplier",
                      inputs: [
                        { name: "Multiplier", value: String(f.multiplier) },
                        { name: "Last change", value: fmtTimeUtc(f.lastChange) },
                        { name: "Last post", value: fmtTimeUtc(f.lastPost) },
                      ],
                      sources: [
                        `replica_lending PriceFeed ${f.feed}`,
                        f.open
                          ? "CoinGecko on-chain price of the real xStock (per share × multiplier), posted by the keeper"
                          : `held at the frozen price of mainnet ${m.protocol === "kamino" ? "Kamino reserve" : "Jupiter Lend vault"} ${f.mainnetReserve}`,
                        `freeze schedule: mainnet ${m.protocol === "kamino" ? "Kamino reserve" : "Jupiter Lend vault"} ${f.mainnetReserve}`,
                      ],
                      asOf: f.lastPost,
                    }}
                  >
                    {fmtUsd(f.pricePerShare, 2)}
                  </NumberDrawer>
                </td>
                <td className="t-num py-2.5 pr-3 text-right text-ink">{fmtUsd(f.shadow, 2)}</td>
                <td className="t-num py-2.5 pr-3 text-right text-ink">{fmtPct(f.gap, 2)}</td>
                <td className="py-2.5 pr-3 text-body">
                  {f.open ? "Live · CoinGecko price" : `Frozen since ${fmtTimeUtc(f.lastChange)}`}
                </td>
                <td className="t-num py-2.5 pr-3 text-right text-muted">
                  {fmtPct(f.ltv, 0, false)} / {fmtPct(f.liquidationThreshold, 0, false)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </ScreenPanel>
  );
}
