"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { AppButton } from "@/components/ui/app-button";
import { fmtNum, fmtPct, fmtTimeUtc, fmtUsd } from "@/lib/format";
import { appearSpring } from "@/lib/motion";
import { shortAddr } from "@/lib/desk/text";
import {
  COVER_STOCKS,
  type CoverPolicyView,
  type CoverStock,
  type CoverView,
} from "@/lib/cover/types";
import { CoinGeckoAttribution, NumberDrawer, PricePair } from "@/components/risk";
import { GradeChip } from "@/components/desk/bits";
import { ConnectButton } from "@/components/wallet/connect-button";
import { SolanaWalletProvider } from "@/components/wallet/wallet-provider";
import { Choice, Range, Spinner, Stat, Steps, shortSig } from "@/components/act/ui";
import { GapHistogram, PayoutCurve } from "./charts";

export interface CoverLoanContext {
  wallet: string;
  loanId: string;
  label: string;
  stock: CoverStock;
  /** Drop from the reference (oracle) to the liquidation price, as a fraction. */
  distance: number | null;
  valueUsd: number | null;
}

export function CoverScreen(props: { initial: CoverView; context: CoverLoanContext | null }) {
  return (
    <SolanaWalletProvider>
      <CoverInner {...props} />
    </SolanaWalletProvider>
  );
}

function etLabel(iso: string) {
  return new Date(iso).toLocaleString("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
}

function CoverInner({
  initial,
  context,
}: {
  initial: CoverView;
  context: CoverLoanContext | null;
}) {
  const reduce = useReducedMotion();
  const [view, setView] = useState(initial);
  const [stock, setStock] = useState<CoverStock>(initial.terms.stock);
  const [strike, setStrike] = useState(initial.terms.strikeBps);
  const [width, setWidth] = useState(initial.terms.widthBps);
  const [notional, setNotional] = useState(initial.terms.notional);
  const [notionalText, setNotionalText] = useState(String(initial.terms.notional));
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const seq = useRef(0);

  const t = view.terms;
  useEffect(() => {
    if (
      stock === t.stock &&
      strike === t.strikeBps &&
      width === t.widthBps &&
      notional === t.notional
    )
      return;
    const id = ++seq.current;
    const h = setTimeout(async () => {
      setLoading(true);
      try {
        const r = await fetch(
          `/api/cover?stock=${stock}&strike=${strike}&width=${width}&notional=${notional}&mode=${view.mode}`,
        );
        const j = await r.json();
        if (id !== seq.current) return;
        if (!r.ok) throw new Error(j.error ?? "Could not price cover");
        setView(j as CoverView);
        setErr(null);
      } catch (e) {
        if (id === seq.current) setErr(e instanceof Error ? e.message : String(e));
      } finally {
        if (id === seq.current) setLoading(false);
      }
    }, 300);
    return () => clearTimeout(h);
  }, [stock, strike, width, notional, t.stock, t.strikeBps, t.widthBps, t.notional, view.mode]);

  const p = view.pricing;
  const K = view.terms.strikeBps / 10_000;
  const Wd = view.terms.widthBps / 10_000;

  return (
    <div className="flex flex-col gap-6" data-testid="cover-view">
      {view.notice && <Note>{view.notice}</Note>}
      {context && (
        <Note>
          Sized for the loan <b className="font-medium text-ink">{context.label}</b>: strike at its
          distance to liquidation
          {context.distance !== null
            ? ` (${fmtPct(context.distance, 1, false)} below the reference close)`
            : ""}
          , notional at its {context.stock} collateral value
          {context.valueUsd !== null ? ` (${fmtUsd(context.valueUsd, 0)})` : ""}.
        </Note>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <section
          className="flex min-w-0 flex-col gap-5 app-card p-5 md:p-6"
          data-testid="cover-terms"
        >
          <div>
            <h2 className="text-[18px] font-medium text-ink">Terms</h2>
            <p className="mt-1 text-[13px] leading-5 text-body">
              Pays N × min(max(d − K, 0), W) where d is the drop from Friday&apos;s reference close
              to the oracle&apos;s first price after the Monday 09:30 ET open.
            </p>
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Stock">
            {COVER_STOCKS.map((s) => (
              <Choice
                key={s}
                active={stock === s}
                onClick={() => setStock(s)}
                testId={`cover-stock-${s}`}
              >
                {s}
              </Choice>
            ))}
          </div>
          <Range
            label="Strike K: drop you can absorb"
            value={strike}
            min={0}
            max={3000}
            step={25}
            onChange={setStrike}
            format={(v) => `${(v / 100).toFixed(2)}%`}
            testId="cover-strike"
            hint={
              context?.distance != null
                ? `Loan's distance to liquidation: ${fmtPct(context.distance, 2, false)}`
                : "Default: the loan's distance to liquidation"
            }
          />
          <Range
            label="Width W: range covered past the strike"
            value={width}
            min={100}
            max={3000}
            step={50}
            onChange={setWidth}
            format={(v) => `${(v / 100).toFixed(2)}%`}
            testId="cover-width"
          />
          <label className="flex flex-col gap-2">
            <span className="flex items-baseline justify-between">
              <span className="text-[13px] font-medium text-ink">Notional N</span>
              <span className="text-[11px] text-muted">USDC</span>
            </span>
            <input
              inputMode="numeric"
              data-testid="cover-notional"
              value={notionalText}
              onChange={(e) => {
                setNotionalText(e.target.value);
                const n = Math.round(Number(e.target.value.replace(/[,\s]/g, "")));
                if (Number.isFinite(n) && n >= 10 && n <= 5_000_000) setNotional(n);
              }}
              className="t-num rounded-[13px] border border-line bg-surface-2 px-4 py-3 text-[16px] text-ink outline-none focus:border-primary focus:bg-surface-2"
            />
            <div className="flex flex-wrap gap-2">
              {[1_000, 10_000, 50_000, 250_000].map((v) => (
                <Choice
                  key={v}
                  active={notional === v}
                  onClick={() => {
                    setNotional(v);
                    setNotionalText(String(v));
                  }}
                >
                  {fmtUsd(v, 0)}
                </Choice>
              ))}
              {context?.valueUsd ? (
                <Choice
                  active={notional === Math.round(context.valueUsd)}
                  onClick={() => {
                    setNotional(Math.round(context.valueUsd!));
                    setNotionalText(String(Math.round(context.valueUsd!)));
                  }}
                >
                  Loan&apos;s {context.stock}
                </Choice>
              ) : null}
            </div>
          </label>
          {view.series && (
            <div
              className="rounded-[16px] bg-surface-2/60 p-4 text-[13px]"
              data-testid="cover-series"
            >
              <div className="mb-2 flex items-center justify-between">
                <span className="text-muted">Series on sale</span>
                <span className="rounded-pill bg-lilac-3 px-2 py-0.5 text-[11px] font-medium text-primary-2 ring-1 ring-lilac-2">
                  {view.series.status === "frozen"
                    ? "Frozen: reference close set"
                    : "Open: before the freeze"}
                </span>
              </div>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-1">
                <dt className="text-muted">Freeze</dt>
                <dd className="t-num text-right text-ink">{etLabel(view.series.freeze)} ET</dd>
                <dt className="text-muted">Settlement</dt>
                <dd className="t-num text-right text-ink">{etLabel(view.series.settle)} ET</dd>
                <dt className="text-muted">Reference close</dt>
                <dd className="t-num text-right text-ink">{fmtUsd(view.series.referenceClose)}</dd>
                <dt className="text-muted">Pool room on {view.terms.stock}</dt>
                <dd className="t-num text-right text-ink">
                  {fmtUsd(view.pool?.maxNewPayoutUsd ?? null, 0)} max payout
                </dd>
              </dl>
              {view.series.explorer && (
                <a
                  href={view.series.explorer}
                  target="_blank"
                  rel="noreferrer"
                  className="t-num mt-2 inline-block text-[12px] text-primary underline-offset-4 hover:underline"
                >
                  Series {shortAddr(view.series.address)} on devnet ↗
                </a>
              )}
            </div>
          )}
        </section>

        <section
          className="flex min-w-0 flex-col gap-4 app-card p-5 md:p-6"
          data-testid="cover-quote"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[18px] font-medium text-ink">Quote</h2>
            {loading && (
              <span className="inline-flex items-center gap-1.5 text-[12px] text-muted">
                <Spinner className="size-3 text-primary" /> pricing
              </span>
            )}
          </div>
          {err && <p className="text-[13px] text-body">{err}</p>}
          {p ? (
            <motion.div
              key={`${view.terms.stock}`}
              initial={reduce ? false : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={appearSpring}
              className={cn("flex flex-col gap-4", loading && "opacity-60")}
            >
              <div className="rounded-[16px] bg-lilac-3 p-5 ring-1 ring-lilac-2">
                <div className="text-[12px] text-muted">Premium, paid once in USDC</div>
                <NumberDrawer
                  provenance={p.prov.premium}
                  className="t-num text-[38px] leading-11 font-medium tracking-[-0.02em] text-ink"
                >
                  <span data-testid="cover-premium">{fmtUsd(p.premiumUsd)}</span>
                </NumberDrawer>
                <div className="t-num text-[12px] text-muted">
                  {fmtPct(p.premiumUsd / view.terms.notional, 3, false)} of notional · λ{" "}
                  {p.lambda.toFixed(3)} · pool use {fmtPct(p.utilisation, 2, false)}
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <Stat label="P(any payout)">
                  <NumberDrawer
                    provenance={p.prov.prob}
                    className="t-num text-[18px] font-medium text-ink"
                  >
                    <span data-testid="cover-prob">{fmtPct(p.probAnyPayout, 2, false)}</span>
                  </NumberDrawer>
                </Stat>
                <Stat label="Expected payout">
                  <NumberDrawer
                    provenance={p.prov.expected}
                    className="t-num text-[18px] font-medium text-ink"
                  >
                    {fmtUsd(p.expectedPayoutUsd)}
                  </NumberDrawer>
                </Stat>
                <Stat label="Max payout">
                  <NumberDrawer
                    provenance={p.prov.max}
                    className="t-num text-[18px] font-medium text-ink"
                  >
                    {fmtUsd(p.maxPayoutUsd, 0)}
                  </NumberDrawer>
                </Stat>
              </div>
              <p className="text-[12px] leading-4 text-muted" data-testid="cover-method">
                {p.method === "conditional" ? "Weekend pricing. " : "Pre-freeze pricing. "}
                {p.methodText}.
              </p>
              {view.shadow && (
                <div className="flex flex-col gap-2 rounded-[16px] border border-line p-3">
                  <div className="flex items-center gap-2 text-[12px] text-muted">
                    {view.terms.stock} reference close vs live shadow price{" "}
                    <GradeChip grade={view.shadow.grade} />
                  </div>
                  <PricePair
                    oracle={view.shadow.reference}
                    shadow={view.shadow.price}
                    band={[view.shadow.bandLow, view.shadow.bandHigh]}
                    grade={view.shadow.grade}
                    size="sm"
                  />
                  <CoinGeckoAttribution />
                </div>
              )}
              <PayoutCurve
                curve={view.curve}
                strike={K}
                width={Wd}
                notional={view.terms.notional}
              />
            </motion.div>
          ) : (
            <p className="text-[14px] text-body">No price for these terms.</p>
          )}
          {view.refusal && (
            <div
              className="rounded-[16px] border border-line bg-surface-2/60 px-4 py-3 text-[13px] text-ink"
              data-testid="cover-refusal"
            >
              {view.refusal}
            </div>
          )}
        </section>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <section className="min-w-0 app-card p-5 md:p-6">
          <div className="mb-3 flex flex-col gap-1 md:flex-row md:items-baseline md:justify-between">
            <h2 className="text-[18px] font-medium text-ink">
              {view.terms.stock} weekend gaps on record
            </h2>
            <span className="t-num text-[12px] text-muted">
              {view.histogram.n} weekends · {view.histogram.first} to {view.histogram.last} · σ{" "}
              {fmtPct(view.histogram.sigma, 2, false)}
            </span>
          </div>
          <GapHistogram bins={view.histogram.bins} strike={K} n={view.histogram.n} />
          <p className="mt-2 text-[11px] text-muted">
            Friday close to Monday open, dividend-adjusted (Yahoo Finance daily bars,
            research/out/gaps.json).
          </p>
        </section>
        <section className="min-w-0 app-card p-5 md:p-6" data-testid="cover-largest">
          <h2 className="mb-3 text-[18px] font-medium text-ink">Three largest drops</h2>
          <ol className="flex flex-col gap-2">
            {view.largest.map((g, i) => {
              const d = -g.pct;
              const pays = Math.min(Math.max(d - K, 0), Wd) * view.terms.notional;
              return (
                <li
                  key={g.close}
                  className="flex items-center justify-between gap-3 rounded-[16px] bg-surface-2/60 px-4 py-3"
                >
                  <div className="flex items-center gap-3">
                    <span className="t-num grid size-6 place-items-center rounded-full bg-lilac-3 text-[11px] font-medium text-primary-2 ring-1 ring-lilac-2">
                      {i + 1}
                    </span>
                    <div>
                      <div className="t-num text-[15px] font-medium text-ink">
                        {fmtPct(g.pct, 2)}
                      </div>
                      <div className="t-num text-[11px] text-muted">
                        Fri {g.close} → {g.open}
                      </div>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[11px] text-muted">this cover would pay</div>
                    <div className="t-num text-[14px] text-ink">{fmtUsd(pays, 0)}</div>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      </div>

      <BuyPanel view={view} />

      <section
        className="rounded-[16px] border border-line bg-surface p-5 text-[13px] leading-5 text-body"
        data-testid="cover-trust"
      >
        <div className="mb-1 text-[12px] font-medium tracking-wide text-muted uppercase">
          Stated trust
        </div>
        {view.trustNote} The program enforces full collateral (every policy&apos;s maximum payout is
        reserved), signed quotes bound to your wallet with a 90-second expiry, and per-stock caps.
        Program{" "}
        <a
          href={`https://explorer.solana.com/address/${view.programId}?cluster=devnet`}
          target="_blank"
          rel="noreferrer"
          className="t-num text-primary underline-offset-4 hover:underline"
        >
          {shortAddr(view.programId)}
        </a>{" "}
        on devnet; demo USDC has no value.
      </section>
    </div>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="rounded-[16px] border border-lilac-2 bg-lilac-3 px-4 py-3 text-[13px] leading-5 text-body"
      role="status"
    >
      {children}
    </div>
  );
}

type BuyPhase = "idle" | "quoting" | "signing" | "sending" | "done";

function b64ToBytes(s: string) {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}
function bytesToB64(b: Uint8Array) {
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s);
}

function BuyPanel({ view }: { view: CoverView }) {
  const { publicKey, signTransaction } = useWallet();
  const wallet = publicKey?.toBase58() ?? null;
  const [phase, setPhase] = useState<BuyPhase>("idle");
  const [msg, setMsg] = useState<string | null>(null);
  const [acct, setAcct] = useState<{
    policies: CoverPolicyView[];
    usdc: number;
    sol: number;
  } | null>(null);
  const [funding, setFunding] = useState(false);
  const [bought, setBought] = useState<{
    signature: string;
    explorer: string;
    policy: CoverPolicyView | null;
  } | null>(null);
  const demo = view.mode === "demo";

  const refresh = useCallback(async () => {
    if (!wallet) return null;
    const r = await fetch(`/api/cover/policies?buyer=${wallet}`);
    const j = await r.json();
    if (r.ok) setAcct(j);
    return r.ok ? (j as { policies: CoverPolicyView[] }) : null;
  }, [wallet]);

  useEffect(() => {
    if (!wallet || demo) return;
    const id = setTimeout(() => void refresh(), 0);
    return () => clearTimeout(id);
  }, [wallet, demo, refresh]);

  const fund = async () => {
    if (!wallet) return;
    setFunding(true);
    setMsg(null);
    try {
      const r = await fetch("/api/cover/faucet", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wallet }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      setMsg(
        `Sent ${j.usdc ? `${j.usdc} demo USDC` : ""}${j.usdc && j.sol ? " and " : ""}${j.sol ? `${j.sol} devnet SOL` : ""} to ${shortAddr(wallet)}.`,
      );
      await refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setFunding(false);
    }
  };

  const buy = async () => {
    if (!wallet || !signTransaction) return;
    setMsg(null);
    setBought(null);
    setPhase("quoting");
    try {
      const r = await fetch("/api/cover/quote", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          stock: view.terms.stock,
          strike: view.terms.strikeBps,
          width: view.terms.widthBps,
          notional: view.terms.notional,
          buyer: wallet,
        }),
      });
      const q = await r.json();
      if (!r.ok) throw new Error(q.error);
      if (q.needsFunds) {
        setPhase("idle");
        setMsg(
          `This wallet holds ${fmtNum(q.balances.usdc, 2)} demo USDC and ${fmtNum(q.balances.sol, 4)} devnet SOL; the premium is ${fmtUsd(q.premiumUsd)}. Get demo funds first.`,
        );
        return;
      }
      setPhase("signing");
      const { VersionedTransaction } = await import("@solana/web3.js");
      const tx = VersionedTransaction.deserialize(b64ToBytes(q.txBase64));
      const signed = await signTransaction(tx);
      setPhase("sending");
      const s = await fetch("/api/cover/submit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tx: bytesToB64(signed.serialize()) }),
      });
      const sj = await s.json();
      if (!s.ok) throw new Error(sj.error);
      const after = await refresh();
      const policy =
        after?.policies.find(
          (x) => x.series === q.quote.series && Math.abs(x.premiumUsd - q.premiumUsd) < 1e-6,
        ) ??
        after?.policies[0] ??
        null;
      setBought({ signature: sj.signature, explorer: sj.explorer, policy });
      setPhase("done");
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      setMsg(
        /reject|declin|cancel/i.test(m)
          ? "You declined the signature in the wallet. Nothing was sent."
          : m,
      );
      setPhase("idle");
    }
  };

  const step =
    phase === "quoting"
      ? 0
      : phase === "signing"
        ? 1
        : phase === "sending"
          ? 2
          : phase === "done"
            ? 4
            : 0;
  const canBuy = !demo && !!view.series && !view.refusal && !!view.pricing;

  return (
    <section className="app-card p-5 md:p-6" data-testid="cover-buy">
      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h2 className="text-[18px] font-medium text-ink">Buy cover on devnet</h2>
          <p className="mt-1 text-[13px] leading-5 text-body">
            The server signs this exact quote; your wallet signs a devnet transaction that checks
            the signature, takes the premium in demo USDC and creates the policy. Set your wallet to
            devnet first.
          </p>
        </div>
        {phase !== "idle" && (
          <Steps steps={["Quote", "Sign", "Settle on devnet", "Policy"]} current={step} />
        )}
      </div>

      {demo ? (
        <p className="text-[14px] text-body" data-testid="cover-demo-note">
          Demo mode prices from the recorded snapshot. Switch to{" "}
          <b className="font-medium text-ink">Live</b> to buy a policy on devnet with demo USDC.
        </p>
      ) : !wallet ? (
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <p className="text-[14px] text-body">
            Connect a wallet to get demo USDC and buy this cover.
          </p>
          <ConnectButton onAddress={() => undefined} />
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="t-num text-[13px] text-body">
              {shortAddr(wallet)} ·{" "}
              {acct
                ? `${fmtNum(acct.usdc, 2)} demo USDC · ${fmtNum(acct.sol, 4)} SOL (devnet)`
                : "reading devnet balances…"}
            </div>
            <div className="flex flex-wrap gap-3">
              <AppButton
                type="button"
                onClick={fund}
                disabled={funding}
                data-testid="cover-faucet"
                variant="ghost"
              >
                {funding && <Spinner />} Get 1,000 demo USDC
              </AppButton>
              <AppButton
                type="button"
                onClick={buy}
                disabled={
                  !canBuy || phase === "quoting" || phase === "signing" || phase === "sending"
                }
                data-testid="cover-buy-button"
                variant="primary"
              >
                {phase === "quoting" ? (
                  <>
                    <Spinner /> Quoting…
                  </>
                ) : phase === "signing" ? (
                  <>
                    <Spinner /> Sign in the wallet…
                  </>
                ) : phase === "sending" ? (
                  <>
                    <Spinner /> Confirming on devnet…
                  </>
                ) : (
                  `Buy cover · ${fmtUsd(view.pricing?.premiumUsd ?? null)}`
                )}
              </AppButton>
            </div>
          </div>
          {msg && (
            <div
              className="rounded-[16px] border border-line bg-surface-2/60 px-4 py-3 text-[13px] text-ink"
              data-testid="cover-buy-msg"
            >
              {msg}
            </div>
          )}
          <AnimatePresence>
            {bought && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={appearSpring}
                className="rounded-[16px] border border-primary/40 bg-lilac-3 p-4"
                data-testid="cover-bought"
              >
                <div className="flex flex-col gap-1 md:flex-row md:items-center md:justify-between">
                  <h3 className="text-[16px] font-medium text-ink">Policy created on devnet</h3>
                  <a
                    href={bought.explorer}
                    target="_blank"
                    rel="noreferrer"
                    className="t-num text-[13px] text-primary underline-offset-4 hover:underline"
                  >
                    {shortSig(bought.signature)} ↗
                  </a>
                </div>
                {bought.policy && <PolicyRow p={bought.policy} />}
              </motion.div>
            )}
          </AnimatePresence>
          {acct && acct.policies.length > 0 && (
            <div data-testid="cover-policies">
              <div className="mb-2 text-[12px] text-muted">Your policies</div>
              <div className="flex flex-col gap-2">
                {acct.policies.map((x) => (
                  <PolicyRow key={x.address} p={x} />
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function PolicyRow({ p }: { p: CoverPolicyView }) {
  const status =
    p.claimed && p.payoutUsd > 0
      ? `paid ${fmtUsd(p.payoutUsd)}`
      : p.seriesStatus === "settled"
        ? "settled, no payout"
        : p.seriesStatus === "void"
          ? "void, premium refunded"
          : `settles ${p.settle ? fmtTimeUtc(p.settle) : "—"}`;
  return (
    <div
      className="grid gap-2 rounded-[16px] border border-line bg-surface px-4 py-3 text-[13px] md:grid-cols-[1fr_auto] md:items-center"
      data-testid="cover-policy"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="font-medium text-ink">{p.stock}</span>
        <span className="t-num text-body">
          N {fmtUsd(p.notionalUsd, 0)} · K {(p.strikeBps / 100).toFixed(2)}% · W{" "}
          {(p.widthBps / 100).toFixed(2)}%
        </span>
        <span className="t-num text-body">premium {fmtUsd(p.premiumUsd)}</span>
        <span className="t-num text-body">max {fmtUsd(p.maxPayoutUsd, 0)}</span>
        <span className="text-muted">{status}</span>
      </div>
      <a
        href={p.explorer}
        target="_blank"
        rel="noreferrer"
        className="t-num text-[12px] text-primary underline-offset-4 hover:underline"
      >
        {shortAddr(p.address)} ↗
      </a>
    </div>
  );
}
