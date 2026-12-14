"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useState } from "react";
import { BTN_GHOST, BTN_PRIMARY } from "@/components/act/ui";
import { ScreenPanel } from "@/components/app/screen";
import { HealthScale, RiskBadge, healthLevel } from "@/components/risk";
import { TokenLogo } from "@/components/tokens/token-logo";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { ConnectButton } from "@/components/wallet/connect-button";
import { cn } from "@/lib/cn";
import { postJson, runAction, type ActionResult } from "@/lib/devnet/client";
import { explorerAddr } from "@/lib/devnet/net";
import type { DevnetBalances, DevnetBuild, DevnetStatus } from "@/lib/devnet/types";
import { fmtAmount, fmtNum, fmtUsd } from "@/lib/format";
import { CollateralPicker, MarketPicker } from "./pickers";

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const SOL_FAUCET = "https://faucet.solana.com";

/** The connected wallet (Phantom, Solflare, Backpack… set to devnet). */
export function useDevnetWallet() {
  const w = useWallet();
  return {
    address: w.publicKey?.toBase58() ?? null,
    walletName: w.wallet?.adapter.name ?? null,
    /** The wallet's own icon, as it registers itself (Wallet Standard data URI). */
    walletIcon: w.wallet?.adapter.icon ?? null,
    signTransaction: w.signTransaction,
    disconnect: w.disconnect,
  };
}

type Stage = "idle" | "building" | "signing" | "sending";
const STAGE_TEXT: Record<Stage, string> = {
  idle: "",
  building: "Preparing…",
  signing: "Approve in your wallet…",
  sending: "Confirming…",
};

/** One signed devnet action: build for the connected wallet, stop if devnet would reject it, sign, relay, confirm. */
export function useDevnetAction() {
  const { signTransaction } = useWallet();
  const [stage, setStage] = useState<Stage>("idle");
  const [result, setResult] = useState<ActionResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [built, setBuilt] = useState<DevnetBuild | null>(null);
  const run = useCallback(
    async (buildUrl: string, body: Record<string, unknown>, relay?: string) => {
      if (!signTransaction) {
        setError("This wallet cannot sign transactions.");
        return null;
      }
      setStage("building");
      setError(null);
      setResult(null);
      setBuilt(null);
      try {
        const r = await runAction(
          buildUrl,
          body,
          async (tx) => {
            setStage("signing");
            const signed = await signTransaction(tx);
            setStage("sending");
            return signed;
          },
          relay,
          setBuilt,
        );
        setResult(r);
        return r;
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        return null;
      } finally {
        setStage("idle");
      }
    },
    [signTransaction],
  );
  return { run, stage, busy: stage !== "idle", busyText: STAGE_TEXT[stage], result, error, built };
}

export function DevnetConsole({ status }: { status: DevnetStatus }) {
  const dw = useDevnetWallet();
  const [bal, setBal] = useState<DevnetBalances | null>(null);
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((t) => t + 1), []);
  const [funding, setFunding] = useState(false);
  const [msg, setMsg] = useState<{ text: string; link?: string; tone?: "error" } | null>(null);

  useEffect(() => {
    if (!dw.address) return;
    let live = true;
    fetch(`/api/devnet/balances?wallet=${dw.address}`)
      .then((x) => x.json() as Promise<DevnetBalances>)
      .then((r) => live && setBal(r))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [dw.address, tick]);
  // Balances of a wallet that is no longer connected are not shown.
  const shown = bal && bal.wallet === dw.address ? bal : null;
  const noSol = shown !== null && shown.sol < 0.01;

  const fund = async () => {
    if (!dw.address) return;
    setFunding(true);
    setMsg(null);
    try {
      const r = await postJson<{ explorer: string }>("/api/devnet/faucet", { wallet: dw.address });
      // Gap cover premiums are paid in the cover pool's own demo USDC.
      await postJson("/api/cover/faucet", { wallet: dw.address }).catch(() => undefined);
      setMsg({ text: "Sent test USDC and stock to your wallet.", link: r.explorer });
      refresh();
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : String(e), tone: "error" });
    } finally {
      setFunding(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
        <ScreenPanel title="1. Wallet" aside={<Step done={!!dw.address} />}>
          {dw.address ? (
            <div className="flex flex-col gap-4" data-testid="devnet-wallet">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <WalletMark icon={dw.walletIcon} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-[14px] leading-5 font-medium text-ink">
                      {dw.walletName}
                      <Pill tone="accent" className="text-[11px]">
                        Devnet
                      </Pill>
                    </div>
                    <a
                      className="t-num text-[13px] leading-5 text-muted underline-offset-4 hover:text-ink hover:underline"
                      href={explorerAddr(dw.address)}
                      target="_blank"
                      rel="noreferrer"
                      data-testid="devnet-address"
                    >
                      {short(dw.address)}
                    </a>
                  </div>
                </div>
                <button type="button" className={BTN_GHOST} onClick={() => dw.disconnect()}>
                  Disconnect
                </button>
              </div>
              <div className="flex flex-col gap-3">
                <dl className="grid grid-cols-2 gap-2.5">
                  <Bal symbol="SOL" label="Solana" v={shown?.sol} d={3} big />
                  <Bal symbol="USDC" label="USD Coin" v={shown?.usdc} d={2} min={2} big />
                </dl>
                {Object.keys(shown?.shares ?? {}).length > 0 && (
                  <div className="flex flex-col gap-2">
                    <div className="text-[12px] text-muted">xStocks</div>
                    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {Object.entries(shown?.shares ?? {}).map(([s, v]) => (
                        <Bal key={s} symbol={s} v={v} d={3} />
                      ))}
                    </dl>
                  </div>
                )}
              </div>
              {noSol && (
                <p
                  className="rounded-card border border-line bg-surface-2 p-3 text-[13px] leading-5 text-body"
                  data-testid="devnet-no-sol"
                >
                  This wallet needs a little SOL for network fees. Get some free at{" "}
                  <a
                    className="text-primary underline-offset-4 hover:underline"
                    href={SOL_FAUCET}
                    target="_blank"
                    rel="noreferrer"
                  >
                    faucet.solana.com
                  </a>{" "}
                  (network: Devnet), then refresh.
                </p>
              )}
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  className={BTN_PRIMARY}
                  onClick={fund}
                  disabled={funding}
                  data-testid="devnet-fund"
                >
                  {funding ? "Sending…" : "Get test funds"}
                </button>
                <button type="button" className={BTN_GHOST} onClick={refresh}>
                  Refresh
                </button>
                <span className="text-[12px] leading-4 text-muted">
                  25,000 test USDC, six xStocks and 1,000 USDC for cover. Test tokens with no value.
                </span>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <p className="text-[14px] leading-5 text-body">
                Phantom, Solflare or Backpack. Unfreeze never holds funds or keys.
              </p>
              <ConnectButton
                onAddress={() => undefined}
                testId="devnet-connect"
                className="self-start"
              />
            </div>
          )}
          {msg && <Msg {...msg} />}
        </ScreenPanel>

        <OpenLoan
          status={status}
          wallet={dw.address}
          balances={shown?.shares ?? null}
          onDone={refresh}
        />
      </div>
      {dw.address && <CoverPolicies wallet={dw.address} />}
    </div>
  );
}

function OpenLoan({
  status,
  wallet,
  balances,
  onDone,
}: {
  status: DevnetStatus;
  wallet: string | null;
  balances: Record<string, number> | null;
  onDone: () => void;
}) {
  const ids = useId();
  const [marketKey, setMarketKey] = useState(status.markets[0]?.key ?? "");
  const market = status.markets.find((m) => m.key === marketKey) ?? status.markets[0];
  const [symbol, setSymbol] = useState("TSLAx");
  const feed = market?.feeds.find((f) => f.symbol === symbol) ?? market?.feeds[0];
  const [shares, setShares] = useState("10");
  const [target, setTarget] = useState(1.2);
  const value = feed ? Number(shares || 0) * feed.pricePerShare : 0;
  // Borrow that gives the target health at the replica oracle, capped at max LTV.
  const maxBorrow = feed ? value * feed.ltv : 0;
  const borrow = feed ? Math.min(maxBorrow, (value * feed.liquidationThreshold) / target) : 0;
  const health = borrow > 0 && feed ? (value * feed.liquidationThreshold) / borrow : null;
  const minHealth = feed ? feed.liquidationThreshold / feed.ltv : 1;
  const act = useDevnetAction();
  const [opened, setOpened] = useState(false);
  const router = useRouter();

  const open = async () => {
    if (!wallet || !market || !feed) return;
    const r = await act.run("/api/devnet/open", {
      wallet,
      market: market.key,
      symbol: feed.symbol,
      shares: Number(shares),
      borrowUsd: Math.floor(borrow * 100) / 100,
    });
    if (r) {
      setOpened(true);
      onDone();
      router.refresh();
    }
  };

  return (
    <ScreenPanel title="2. Open a loan" aside={<Step done={opened} />}>
      <div className="flex flex-col gap-4" data-testid="devnet-open">
        <div className="flex flex-col gap-2">
          <span id={`${ids}-market`} className="text-[12px] text-muted">
            Market
          </span>
          <MarketPicker
            markets={status.markets}
            value={market?.key ?? ""}
            onChange={setMarketKey}
            labelId={`${ids}-market`}
          />
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2">
          <div className="flex flex-col gap-2">
            <span id={`${ids}-collateral`} className="text-[12px] text-muted">
              Collateral
            </span>
            {market && (
              <CollateralPicker
                feeds={market.feeds}
                value={feed?.symbol ?? ""}
                onChange={setSymbol}
                balances={wallet ? balances : null}
                labelId={`${ids}-collateral`}
              />
            )}
          </div>
          <label className="flex flex-col gap-2 text-[12px] text-muted">
            Shares to deposit
            <span className="flex items-center gap-2 rounded-[16px] border border-line bg-surface p-3 transition-[border-color,box-shadow] duration-200 ease-out focus-within:border-primary/60 focus-within:shadow-[0_0_0_3px_var(--color-lilac-2)]">
              <input
                className="t-num min-w-0 flex-1 bg-transparent text-[20px] leading-9 text-ink outline-none"
                inputMode="decimal"
                value={shares}
                onChange={(e) => setShares(e.target.value.replace(/[^0-9.]/g, ""))}
                data-testid="devnet-shares"
              />
              {feed && (
                <span className="flex shrink-0 items-center gap-1.5 rounded-pill bg-surface-2 py-1 pr-2.5 pl-1 text-[13px] font-medium text-ink">
                  <TokenLogo symbol={feed.symbol} size={22} />
                  {feed.symbol}
                </span>
              )}
            </span>
          </label>
        </div>
        <label className="flex flex-col gap-2 text-[12px] text-muted">
          <span className="flex items-baseline justify-between">
            Target health at the oracle
            <span className="t-num text-[14px] text-ink">{target.toFixed(2)}</span>
          </span>
          <input
            type="range"
            min={Math.ceil(minHealth * 100) / 100}
            max={3}
            step={0.01}
            value={Math.max(target, Math.ceil(minHealth * 100) / 100)}
            onChange={(e) => setTarget(Number(e.target.value))}
            className="accent-[var(--color-primary)]"
          />
        </label>
        {feed && (
          <div className="flex flex-col gap-px overflow-hidden rounded-[18px] border border-line bg-line">
            <dl className="grid grid-cols-2 gap-px">
              <div className="flex flex-col gap-1 bg-surface-2 p-4">
                <dt className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted">
                  Oracle price
                  {feed.open ? (
                    <Pill className="px-2 py-0 text-[11px]">publishing</Pill>
                  ) : (
                    <Pill tone="ice" className="px-2 py-0 text-[11px]">
                      <Icon name="snow" className="size-3" />
                      frozen
                    </Pill>
                  )}
                </dt>
                <dd className="t-num text-[16px] leading-6 text-ink">
                  {fmtUsd(feed.pricePerShare, 2)}
                </dd>
                <dd className="text-[11px] text-muted">per share</dd>
              </div>
              <div className="flex flex-col gap-1 bg-surface-2 p-4">
                <dt className="text-[12px] text-muted">Collateral</dt>
                <dd className="t-num text-[16px] leading-6 text-ink">{fmtUsd(value, 0)}</dd>
                <dd className="text-[11px] text-muted">
                  <span className="t-num">{fmtAmount(Number(shares || 0), 4)}</span> {feed.symbol}{" "}
                  at the oracle
                </dd>
              </div>
            </dl>
            <dl className="grid grid-cols-[minmax(0,1fr)] gap-px md:grid-cols-2">
              <div className="flex flex-col gap-1 bg-surface p-4">
                <dt className="text-[12px] text-muted">You borrow</dt>
                <dd className="flex items-center gap-2">
                  <TokenLogo symbol="USDC" size={26} />
                  <span className="t-num text-[24px] leading-8 font-medium text-ink">
                    {fmtNum(borrow, 2)}
                  </span>
                  <span className="text-[14px] text-muted">USDC</span>
                </dd>
                <dd className="text-[11px] text-muted">max LTV {Math.round(feed.ltv * 100)}%</dd>
              </div>
              <div className="flex flex-col gap-1 bg-surface p-4">
                <dt className="text-[12px] text-muted">Health</dt>
                <dd className="flex items-center gap-2">
                  <span className="t-num text-[24px] leading-8 font-medium text-ink">
                    {health ? fmtNum(health, 3) : "—"}
                  </span>
                  {healthLevel(health) && <RiskBadge level={healthLevel(health)!} />}
                </dd>
                <dd className="mt-1">
                  <HealthScale health={health} />
                </dd>
                <dd className="text-[11px] text-muted">
                  liq. threshold {Math.round(feed.liquidationThreshold * 100)}%
                </dd>
              </div>
            </dl>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className={BTN_PRIMARY}
            onClick={open}
            disabled={!wallet || act.busy || !(Number(shares) > 0)}
            data-testid="devnet-open-loan"
          >
            {act.busy ? act.busyText : "Deposit and borrow"}
          </button>
          {!wallet && <span className="text-[12px] text-muted">Connect your wallet first.</span>}
        </div>
        <ActionOutcome act={act} done="Loan opened. It is listed under Your loans." />
        {opened && wallet && (
          <Link
            href={`/app/portfolio?wallet=${wallet}#loans`}
            onClick={() => router.refresh()}
            className={cn(BTN_PRIMARY, "self-start")}
            data-testid="devnet-open-position"
          >
            3. See it in your loans →
          </Link>
        )}
      </div>
    </ScreenPanel>
  );
}

interface PolicyRow {
  address: string;
  stock: string;
  notionalUsd: number;
  maxPayoutUsd: number;
  claimed: boolean;
  payoutUsd: number;
  seriesStatus: string | null;
  explorer: string;
}

/** The wallet's gap-cover policies, with Claim once the series has settled. */
function CoverPolicies({ wallet }: { wallet: string }) {
  const [rows, setRows] = useState<PolicyRow[] | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    fetch(`/api/cover/policies?buyer=${wallet}`)
      .then((r) => r.json() as Promise<{ policies?: PolicyRow[] }>)
      .then((j) => live && setRows(j.policies ?? []))
      .catch(() => live && setRows([]));
    return () => {
      live = false;
    };
  }, [wallet, tick]);
  return (
    <ScreenPanel
      title="Your gap cover"
      aside={
        <Link
          href="/app/cover"
          className="text-[13px] text-primary underline-offset-4 hover:underline"
        >
          Buy cover →
        </Link>
      }
    >
      {rows === null ? (
        <p className="text-[13px] text-muted">Reading policies…</p>
      ) : rows.length === 0 ? (
        <p className="text-[13px] text-body">No policies yet. Buy one on Cover.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line" data-testid="devnet-policies">
          {rows.map((p) => (
            <li
              key={p.address}
              className="flex flex-wrap items-center justify-between gap-3 py-3 text-[13px]"
            >
              <span className="text-ink">
                {p.stock} · {fmtUsd(p.notionalUsd, 0)} covered · max {fmtUsd(p.maxPayoutUsd, 2)}
              </span>
              <span className="text-muted">
                {p.claimed
                  ? `claimed ${fmtUsd(p.payoutUsd, 2)}`
                  : p.seriesStatus === "settled" || p.seriesStatus === "void"
                    ? p.payoutUsd > 0
                      ? `pays ${fmtUsd(p.payoutUsd, 2)}`
                      : "settled, no payout"
                    : (p.seriesStatus ?? "open")}
              </span>
              {/* The program refuses a claim of nothing (NothingToClaim), so no button for it. */}
              {!p.claimed &&
                (p.seriesStatus === "settled" || p.seriesStatus === "void") &&
                p.payoutUsd > 0 && (
                  <ClaimButton
                    wallet={wallet}
                    policy={p.address}
                    onDone={() => setTick((t) => t + 1)}
                  />
                )}
            </li>
          ))}
        </ul>
      )}
    </ScreenPanel>
  );
}

function ClaimButton({
  wallet,
  policy,
  onDone,
}: {
  wallet: string;
  policy: string;
  onDone: () => void;
}) {
  const act = useDevnetAction();
  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        className={BTN_PRIMARY}
        disabled={act.busy}
        onClick={async () => {
          if (await act.run("/api/devnet/claim", { wallet, policy }, "/api/cover/submit")) onDone();
        }}
      >
        {act.busy ? act.busyText : "Claim"}
      </button>
      <ActionOutcome act={act} done="Claimed to your wallet." />
    </div>
  );
}

/** Liquidate a replica loan below health 1 from the connected wallet. */
export function LiquidateButton({ obligation }: { obligation: string }) {
  const dw = useDevnetWallet();
  const act = useDevnetAction();
  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        className={BTN_PRIMARY}
        disabled={!dw.address || act.busy}
        title={dw.address ? undefined : "Connect your wallet first"}
        onClick={() =>
          dw.address && act.run("/api/devnet/liquidate", { wallet: dw.address, obligation })
        }
        data-testid="devnet-liquidate"
      >
        {act.busy ? act.busyText : "Liquidate"}
      </button>
      <ActionOutcome act={act} done="Liquidated." />
    </div>
  );
}

/** What a signed action did: the transaction link, or why it stopped. */
export function ActionOutcome({
  act,
  done,
}: {
  act: ReturnType<typeof useDevnetAction>;
  done: string;
}) {
  if (act.error) return <Msg text={act.error} tone="error" />;
  if (!act.result) return null;
  const a = act.result.build.after;
  return (
    <div className="flex flex-col gap-1">
      <Msg
        text={act.result.build.summary ? `${done} ${act.result.build.summary}.` : done}
        link={act.result.explorer}
      />
      {a && (
        <div className="t-num text-[12px] text-muted">
          Now: health {a.health !== null ? fmtNum(a.health, 3) : "no debt"} · debt{" "}
          {fmtNum(a.debtUsd, 2)} USDC · collateral {fmtNum(a.collateralShares, 4)} shares
        </div>
      )}
    </div>
  );
}

export function Msg({ text, link, tone }: { text: string; link?: string; tone?: "error" }) {
  return (
    <p
      className="text-[13px] leading-5 text-body"
      role={tone === "error" ? "alert" : "status"}
      data-testid="devnet-msg"
    >
      {tone === "error" && <span className="font-medium text-ink">Could not do that: </span>}
      {text}{" "}
      {link && (
        <a
          href={link}
          target="_blank"
          rel="noreferrer"
          className="text-primary underline-offset-4 hover:underline"
          data-testid="devnet-tx"
        >
          View transaction
        </a>
      )}
    </p>
  );
}

/** One balance: the token's logo, its symbol and the amount, without trailing zeros. */
function Bal({
  symbol,
  label,
  v,
  d,
  min = 0,
  big,
}: {
  symbol: string;
  label?: string;
  v: number | undefined;
  d: number;
  min?: number;
  big?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex min-w-0 items-center gap-2.5 rounded-[14px] border border-line",
        big ? "bg-surface-2 p-3" : "bg-surface px-2.5 py-2",
      )}
    >
      <TokenLogo symbol={symbol} size={big ? 32 : 26} />
      <div className="flex min-w-0 flex-col">
        <dt className="truncate text-[11px] leading-4 text-muted">
          {symbol}
          {label && <span className="hidden sm:inline"> · {label}</span>}
        </dt>
        <dd
          className={cn(
            "t-num truncate text-ink",
            big ? "text-[17px] leading-6 font-medium" : "text-[14px] leading-5",
          )}
        >
          {v === undefined ? "—" : fmtAmount(v, d, min)}
        </dd>
      </div>
    </div>
  );
}

/** The connected wallet's own icon (it registers one), or a plain wallet glyph. */
function WalletMark({ icon }: { icon: string | null }) {
  return (
    <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-[12px] bg-surface-2 ring-1 ring-line">
      {icon ? (
        // eslint-disable-next-line @next/next/no-img-element -- a data URI from the wallet itself
        <img src={icon} alt="" className="size-full object-cover" />
      ) : (
        <Icon name="wallet" className="size-5 text-muted" />
      )}
    </span>
  );
}

function Step({ done }: { done: boolean }) {
  return (
    <span
      className={cn(
        "rounded-pill px-2.5 py-1 text-[11px] font-medium",
        done ? "bg-ink text-surface" : "bg-surface-2 text-muted",
      )}
    >
      {done ? "Done" : "To do"}
    </span>
  );
}
