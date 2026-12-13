"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ScreenPanel } from "@/components/app/screen";
import { cn } from "@/lib/cn";
import { postJson, signAndSend } from "@/lib/devnet/client";
import { explorerAddr } from "@/lib/devnet/net";
import type { DevnetBalances, DevnetBuild, DevnetStatus } from "@/lib/devnet/types";
import { fmtNum, fmtUsd } from "@/lib/format";
import { DEMO_WALLET_NAME, resetDemoWallet } from "./demo-wallet-adapter";

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const btn =
  "inline-flex items-center justify-center gap-2 rounded-btn px-4 py-2.5 text-[14px] font-medium transition-colors duration-300 ease-template disabled:cursor-not-allowed disabled:opacity-50";
const primary = `${btn} bg-primary text-white hover:bg-black`;
const ghost = `${btn} border border-line bg-white text-ink hover:bg-off-white`;
const input =
  "t-num w-full rounded-[12px] border border-line bg-white px-3 py-2.5 text-[14px] text-ink outline-none focus:border-primary";

/** The devnet wallet: the in-browser demo wallet or any connected wallet set to devnet. */
export function useDevnetWallet() {
  const w = useWallet();
  const connectDemo = useCallback(async () => {
    if (w.wallet?.adapter.name !== DEMO_WALLET_NAME) w.select(DEMO_WALLET_NAME);
    else await w.connect();
  }, [w]);
  useEffect(() => {
    // select() then connect once the adapter is the selected one.
    if (w.wallet?.adapter.name === DEMO_WALLET_NAME && !w.publicKey && !w.connecting)
      w.connect().catch(() => undefined);
  }, [w]);
  return {
    address: w.publicKey?.toBase58() ?? null,
    isDemo: w.wallet?.adapter.name === DEMO_WALLET_NAME,
    walletName: w.wallet?.adapter.name ?? null,
    signTransaction: w.signTransaction,
    connectDemo,
    disconnect: w.disconnect,
  };
}

export function DevnetConsole({ status }: { status: DevnetStatus }) {
  const dw = useDevnetWallet();
  const [bal, setBal] = useState<DevnetBalances | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; link?: string; tone?: "error" } | null>(null);

  const [tick, setTick] = useState(0);
  const refresh = useCallback(async () => setTick((t) => t + 1), []);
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

  const fund = async () => {
    if (!dw.address) return;
    setBusy("fund");
    setMsg(null);
    try {
      const r = await postJson<{ explorer: string }>("/api/devnet/faucet", { wallet: dw.address });
      // Gap cover premiums are paid in the cover pool's own demo USDC.
      await postJson("/api/cover/faucet", { wallet: dw.address }).catch(() => undefined);
      setMsg({
        text: "Funded: replica USDC, replica stock, demo USDC for cover and devnet SOL.",
        link: r.explorer,
      });
      await refresh();
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : String(e), tone: "error" });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
      <ScreenPanel title="1. A devnet wallet" aside={<Step done={!!dw.address} />}>
        {dw.address ? (
          <div className="flex flex-col gap-4" data-testid="devnet-wallet">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[12px] text-muted">
                  {dw.isDemo ? "Demo wallet in this browser" : dw.walletName}
                </div>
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
              <div className="flex gap-2">
                <button type="button" className={ghost} onClick={() => dw.disconnect()}>
                  Disconnect
                </button>
                {dw.isDemo && (
                  <button
                    type="button"
                    className={ghost}
                    title="Forget this demo wallet and make a new one"
                    onClick={async () => {
                      await dw.disconnect();
                      resetDemoWallet();
                    }}
                  >
                    New
                  </button>
                )}
              </div>
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-[13px] md:grid-cols-3">
              <Bal label="SOL" v={shown?.sol} d={3} />
              <Bal label="Replica USDC" v={shown?.usdc} d={2} />
              {Object.entries(shown?.shares ?? {}).map(([s, v]) => (
                <Bal key={s} label={s} v={v} d={3} />
              ))}
            </dl>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                className={primary}
                onClick={fund}
                disabled={busy === "fund"}
                data-testid="devnet-fund"
              >
                {busy === "fund" ? "Funding…" : "Get demo funds"}
              </button>
              <span className="text-[12px] leading-4 text-muted">
                25,000 replica USDC, six replica stocks, 1,000 cover USDC, 0.05 SOL. No value.
              </span>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <p className="text-[14px] leading-5 text-body">
              Use a demo wallet kept in this browser (nothing to install), or connect Phantom,
              Solflare or Backpack switched to devnet.
            </p>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                className={primary}
                onClick={() => dw.connectDemo()}
                data-testid="devnet-demo-wallet"
              >
                Use a demo wallet
              </button>
              <ConnectInjected />
            </div>
          </div>
        )}
        {msg && <Msg {...msg} />}
      </ScreenPanel>

      <OpenLoan status={status} wallet={dw.address} sign={dw.signTransaction} onDone={refresh} />
    </div>
  );
}

function ConnectInjected() {
  const { wallets, select } = useWallet();
  const injected = wallets.filter(
    (w) =>
      w.adapter.name !== DEMO_WALLET_NAME &&
      (w.readyState === "Installed" || w.readyState === "Loadable"),
  );
  if (!injected.length) return null;
  return (
    <>
      {injected.slice(0, 3).map((w) => (
        <button
          key={w.adapter.name}
          type="button"
          className={ghost}
          onClick={() => select(w.adapter.name)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={w.adapter.icon} alt="" className="size-5 rounded-[5px]" />
          {w.adapter.name}
        </button>
      ))}
    </>
  );
}

function OpenLoan({
  status,
  wallet,
  sign,
  onDone,
}: {
  status: DevnetStatus;
  wallet: string | null;
  sign: ReturnType<typeof useDevnetWallet>["signTransaction"];
  onDone: () => Promise<void>;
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
  // A built transaction belongs to the inputs it was built from; changing any input drops it.
  const inputsKey = `${marketKey}|${feed?.symbol}|${shares}|${target}|${wallet}`;
  const [built, setBuilt] = useState<{ key: string; b: DevnetBuild } | null>(null);
  const build = built?.key === inputsKey ? built.b : null;
  const setBuild = (b: DevnetBuild | null) => setBuilt(b ? { key: inputsKey, b } : null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; link?: string; tone?: "error" } | null>(null);
  const [opened, setOpened] = useState(false);

  const doBuild = async () => {
    if (!wallet || !market || !feed) return;
    setBusy("build");
    setMsg(null);
    try {
      setBuild(
        await postJson<DevnetBuild>("/api/devnet/open", {
          wallet,
          market: market.key,
          symbol: feed.symbol,
          shares: Number(shares),
          borrowUsd: Math.floor(borrow * 100) / 100,
        }),
      );
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : String(e), tone: "error" });
    } finally {
      setBusy(null);
    }
  };
  const doSign = async () => {
    if (!build?.txBase64 || !sign) return;
    setBusy("sign");
    setMsg(null);
    try {
      const r = await signAndSend(build.txBase64, sign);
      setMsg({ text: "Loan opened on devnet.", link: r.explorer });
      setOpened(true);
      setBuild(null);
      await onDone();
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : String(e), tone: "error" });
    } finally {
      setBusy(null);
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
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-[12px] bg-off-white p-4 text-[13px] md:grid-cols-4">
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
            className={build?.ok ? ghost : primary}
            onClick={doBuild}
            disabled={!wallet || busy !== null || !(Number(shares) > 0)}
            data-testid="devnet-build-open"
          >
            {busy === "build" ? "Building…" : "Build and simulate"}
          </button>
          {build?.ok && (
            <button
              type="button"
              className={primary}
              onClick={doSign}
              disabled={busy !== null || !build.simulation?.ok || !sign}
              data-testid="devnet-sign-open"
            >
              {busy === "sign" ? "Signing…" : "Sign and send"}
            </button>
          )}
          {!wallet && (
            <span className="text-[12px] text-muted">Connect a devnet wallet first.</span>
          )}
        </div>
        {build && <BuildResult b={build} />}
        {msg && <Msg {...msg} />}
        {opened && wallet && (
          <Link
            href={`/app/position?net=devnet&wallet=${wallet}`}
            className={cn(primary, "self-start")}
            data-testid="devnet-open-position"
          >
            3. See it on Position →
          </Link>
        )}
      </div>
    </ScreenPanel>
  );
}

export function BuildResult({ b }: { b: DevnetBuild }) {
  return (
    <div
      className="flex flex-col gap-2 rounded-[12px] border border-line p-4 text-[13px]"
      data-testid="devnet-build"
    >
      {b.summary && <div className="text-ink">{b.summary}</div>}
      {b.after && (
        <div className="t-num text-body">
          After: health {b.after.health !== null ? fmtNum(b.after.health, 3) : "no debt"} · debt{" "}
          {fmtNum(b.after.debtUsd, 2)} USDC · collateral {fmtNum(b.after.collateralShares, 4)}{" "}
          shares
        </div>
      )}
      {b.simulation && (
        <div className={b.simulation.ok ? "text-ink" : "text-ink"} data-testid="devnet-sim">
          <span className="font-medium">
            {b.simulation.ok ? "Simulation passed" : "Simulation failed"}
          </span>
          {!b.simulation.ok && `: ${b.simulation.message}`}
          {b.simulation.unitsConsumed !== null && (
            <span className="t-num text-muted">
              {" "}
              · {b.simulation.unitsConsumed.toLocaleString("en-US")} CU
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export function Msg({ text, link, tone }: { text: string; link?: string; tone?: "error" }) {
  return (
    <p
      className={cn("text-[13px] leading-5", tone === "error" ? "text-ink" : "text-body")}
      role={tone === "error" ? "alert" : "status"}
      data-testid="devnet-msg"
    >
      {tone === "error" && <span className="font-medium">Could not do that: </span>}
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
  return useMemo(
    () => (
      <span
        className={cn(
          "rounded-pill px-2.5 py-1 text-[11px] font-medium",
          done ? "bg-ink text-white" : "bg-off-white text-muted",
        )}
      >
        {done ? "Done" : "To do"}
      </span>
    ),
    [done],
  );
}
