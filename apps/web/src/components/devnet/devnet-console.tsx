"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { BTN_GHOST, BTN_PRIMARY } from "@/components/act/ui";
import { ScreenPanel } from "@/components/app/screen";
import { ConnectButton } from "@/components/wallet/connect-button";
import { cn } from "@/lib/cn";
import { postJson, runAction, type ActionResult } from "@/lib/devnet/client";
import { explorerAddr } from "@/lib/devnet/net";
import type { DevnetBalances, DevnetBuild, DevnetStatus } from "@/lib/devnet/types";
import { fmtNum, fmtUsd } from "@/lib/format";

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const input =
  "t-num w-full rounded-btn border border-line bg-surface-2 px-3 py-2.5 text-[14px] text-ink outline-none focus:border-primary";
const SOL_FAUCET = "https://faucet.solana.com";

/** The connected wallet (Phantom, Solflare, Backpack… set to devnet). */
export function useDevnetWallet() {
  const w = useWallet();
  return {
    address: w.publicKey?.toBase58() ?? null,
    walletName: w.wallet?.adapter.name ?? null,
    signTransaction: w.signTransaction,
    disconnect: w.disconnect,
  };
}

type Stage = "idle" | "building" | "signing" | "sending";
const STAGE_TEXT: Record<Stage, string> = {
  idle: "",
  building: "Preparing…",
  signing: "Approve in your wallet…",
  sending: "Sending to devnet…",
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
      setMsg({ text: "Sent replica USDC, replica stock and cover USDC.", link: r.explorer });
      refresh();
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : String(e), tone: "error" });
    } finally {
      setFunding(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
        <ScreenPanel title="1. Your devnet wallet" aside={<Step done={!!dw.address} />}>
          {dw.address ? (
            <div className="flex flex-col gap-4" data-testid="devnet-wallet">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-[12px] text-muted">{dw.walletName} · devnet</div>
                  <a
                    className="t-num text-[15px] text-ink underline-offset-4 hover:underline"
                    href={explorerAddr(dw.address)}
                    target="_blank"
                    rel="noreferrer"
                    data-testid="devnet-address"
                  >
                    {short(dw.address)}
                  </a>
                </div>
                <button type="button" className={BTN_GHOST} onClick={() => dw.disconnect()}>
                  Disconnect
                </button>
              </div>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-[13px] md:grid-cols-3">
                <Bal label="SOL" v={shown?.sol} d={3} />
                <Bal label="Replica USDC" v={shown?.usdc} d={2} />
                {Object.entries(shown?.shares ?? {}).map(([s, v]) => (
                  <Bal key={s} label={s} v={v} d={3} />
                ))}
              </dl>
              {noSol && (
                <p
                  className="rounded-card border border-line bg-surface-2 p-3 text-[13px] leading-5 text-body"
                  data-testid="devnet-no-sol"
                >
                  This wallet has no devnet SOL for transaction fees. Get some at{" "}
                  <a
                    className="text-primary underline-offset-4 hover:underline"
                    href={SOL_FAUCET}
                    target="_blank"
                    rel="noreferrer"
                  >
                    faucet.solana.com
                  </a>{" "}
                  (choose Devnet), then refresh.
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
                  {funding ? "Sending…" : "Get replica tokens"}
                </button>
                <button type="button" className={BTN_GHOST} onClick={refresh}>
                  Refresh
                </button>
                <span className="text-[12px] leading-4 text-muted">
                  25,000 replica USDC, six replica xStocks and 1,000 cover USDC. Devnet only, no
                  value.
                </span>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <p className="text-[14px] leading-5 text-body">
                Connect Phantom, Solflare or Backpack with its network set to{" "}
                <b className="font-medium text-ink">Devnet</b>. Every action here is a transaction
                your wallet signs, on the devnet replica market.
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

        <OpenLoan status={status} wallet={dw.address} onDone={refresh} />
      </div>
      {dw.address && <CoverPolicies wallet={dw.address} />}
    </div>
  );
}

function OpenLoan({
  status,
  wallet,
  onDone,
}: {
  status: DevnetStatus;
  wallet: string | null;
  onDone: () => void;
}) {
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
    }
  };

  return (
    <ScreenPanel title="2. Open a replica loan" aside={<Step done={opened} />}>
      <div className="flex flex-col gap-4" data-testid="devnet-open">
        <div className="grid gap-3 md:grid-cols-2">
          <label className="flex flex-col gap-1 text-[12px] text-muted">
            Market
            <select
              className={input}
              value={marketKey}
              onChange={(e) => setMarketKey(e.target.value)}
              data-testid="devnet-market"
            >
              {status.markets.map((m) => (
                <option key={m.key} value={m.key}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[12px] text-muted">
            Collateral
            <select
              className={input}
              value={feed?.symbol ?? ""}
              onChange={(e) => setSymbol(e.target.value)}
              data-testid="devnet-symbol"
            >
              {market?.feeds.map((f) => (
                <option key={f.symbol} value={f.symbol}>
                  {f.symbol} · {f.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[12px] text-muted">
            Shares to deposit
            <input
              className={input}
              inputMode="decimal"
              value={shares}
              onChange={(e) => setShares(e.target.value.replace(/[^0-9.]/g, ""))}
              data-testid="devnet-shares"
            />
          </label>
          <label className="flex flex-col gap-1 text-[12px] text-muted">
            Target health at the oracle: <span className="t-num text-ink">{target.toFixed(2)}</span>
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
        </div>
        {feed && (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-card bg-surface-2 p-4 text-[13px] md:grid-cols-4">
            <Kv
              k="Replica oracle"
              v={fmtUsd(feed.pricePerShare, 2)}
              sub={feed.open ? "publishing" : "frozen"}
            />
            <Kv k="Collateral" v={fmtUsd(value, 0)} />
            <Kv
              k="Borrow"
              v={`${fmtNum(borrow, 2)} USDC`}
              sub={`max LTV ${Math.round(feed.ltv * 100)}%`}
            />
            <Kv
              k="Health"
              v={health ? fmtNum(health, 3) : "—"}
              sub={`liq. threshold ${Math.round(feed.liquidationThreshold * 100)}%`}
            />
          </dl>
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
          {!wallet && (
            <span className="text-[12px] text-muted">Connect a devnet wallet first.</span>
          )}
        </div>
        <ActionOutcome act={act} done="Loan opened on devnet." />
        {opened && wallet && (
          <Link
            href={`/app/position?net=devnet&wallet=${wallet}`}
            className={cn(BTN_PRIMARY, "self-start")}
            data-testid="devnet-open-position"
          >
            3. See it on Position →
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
        <p className="text-[13px] text-body">
          No policies yet. Cover pays if the stock reopens below your strike after the weekend; buy
          it on the Cover screen with this wallet.
        </p>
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
                  : p.seriesStatus === "settled"
                    ? `pays ${fmtUsd(p.payoutUsd, 2)}`
                    : (p.seriesStatus ?? "open")}
              </span>
              {!p.claimed && p.seriesStatus === "settled" && (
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
        title={dw.address ? undefined : "Connect a devnet wallet first"}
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

function Bal({ label, v, d }: { label: string; v: number | undefined; d: number }) {
  return (
    <div className="flex flex-col">
      <dt className="text-[11px] text-muted">{label}</dt>
      <dd className="t-num text-ink">{v === undefined ? "—" : fmtNum(v, d)}</dd>
    </div>
  );
}

function Kv({ k, v, sub }: { k: string; v: string; sub?: string }) {
  return (
    <div className="flex flex-col">
      <dt className="text-[11px] text-muted">{k}</dt>
      <dd className="t-num text-[15px] text-ink">{v}</dd>
      {sub && <dd className="text-[11px] text-muted">{sub}</dd>}
    </div>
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
