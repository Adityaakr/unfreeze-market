"use client";

import Link from "next/link";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { AppButton } from "@/components/ui/app-button";
import { fmtNum, fmtPct, fmtUsd } from "@/lib/format";
import { appearSpring } from "@/lib/motion";
import { shortAddr } from "@/lib/desk/text";
import {
  FIX_TEXT,
  type FixBuildResult,
  type FixKind,
  type FixPlan,
  type FixPlanOption,
} from "@/lib/fix/types";
import { CoinGeckoAttribution, NumberDrawer, PricePair } from "@/components/risk";
import { GradeChip } from "@/components/desk/bits";
import { ConnectButton } from "@/components/wallet/connect-button";
import { SolanaWalletProvider } from "@/components/wallet/wallet-provider";
import { Choice, Health, Range, Spinner, Stat, Steps, shortSig } from "@/components/act/ui";

const QUOTE_MAX_AGE_MS = 20_000;
const TX_MAX_AGE_MS = 60_000;

type Phase = "idle" | "building" | "built" | "signing" | "confirming" | "done";

export function FixView(props: { initial: FixPlan }) {
  return (
    <SolanaWalletProvider>
      <FixInner {...props} />
    </SolanaWalletProvider>
  );
}

function FixInner({ initial }: { initial: FixPlan }) {
  const reduce = useReducedMotion();
  const [plan, setPlan] = useState(initial);
  const [target, setTarget] = useState(initial.target);
  const [loading, setLoading] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [kind, setKind] = useState<FixKind | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [build, setBuild] = useState<FixBuildResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [signature, setSignature] = useState<string | null>(null);
  const [after, setAfter] = useState<FixPlan | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const seq = useRef(0);
  const demo = plan.mode === "demo";
  const loan = plan.loan;

  // Re-size on target change (debounced).
  useEffect(() => {
    if (target === plan.target) return;
    const id = ++seq.current;
    const t = setTimeout(async () => {
      setLoading(true);
      setPlanError(null);
      try {
        const r = await fetch(
          `/api/fix?wallet=${plan.wallet}&loan=${encodeURIComponent(loan.id)}&target=${target}&mode=${plan.mode}`,
        );
        const j = await r.json();
        if (id !== seq.current) return;
        if (!r.ok) throw new Error(j.error ?? "Could not size the fixes");
        setPlan(j as FixPlan);
        setBuild(null);
        setPhase("idle");
        setError(null);
      } catch (e) {
        if (id === seq.current) setPlanError(e instanceof Error ? e.message : String(e));
      } finally {
        if (id === seq.current) setLoading(false);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [target, plan.target, plan.wallet, plan.mode, loan.id]);

  // Clock for the quote-age guard.
  useEffect(() => {
    if (phase !== "built") return;
    const i = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(i);
  }, [phase]);

  const option = plan.options.find((o) => o.kind === kind) ?? null;

  const doBuild = useCallback(
    async (k: FixKind) => {
      setKind(k);
      setPhase("building");
      setBuild(null);
      setError(null);
      try {
        const r = await fetch("/api/fix/build", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            wallet: plan.wallet,
            loan: loan.id,
            kind: k,
            target: plan.target,
          }),
        });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error ?? "Could not build the transaction");
        setBuild(j as FixBuildResult);
        setNow(Date.now());
        setPhase("built");
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        setPhase("idle");
      }
    },
    [plan.wallet, plan.target, loan.id],
  );

  return (
    <div className="flex flex-col gap-6" data-testid="fix-view">
      {plan.notice && <Note>{plan.notice}</Note>}
      <LoanSummary plan={plan} />

      <section className="app-card p-5 md:p-6">
        <div className="grid gap-6 lg:grid-cols-[1fr_1.1fr] lg:items-center">
          <div className="flex flex-col gap-2">
            <h2 className="text-[18px] font-medium text-ink">Target buffer</h2>
            <p className="text-[14px] leading-5 text-body">
              Health to reach at the{" "}
              <b className="font-medium text-ink">conservative shadow price</b> (each stock at its
              band low). 1.25 means the stock can fall another 20% from there before liquidation.
            </p>
          </div>
          <div className="flex flex-col gap-3">
            <Range
              label="Target health"
              value={target}
              min={1.05}
              max={2}
              step={0.05}
              onChange={setTarget}
              format={(v) => v.toFixed(2)}
              testId="target"
              hint={
                <span className="inline-flex items-center gap-2">
                  {loading && <Spinner className="size-3 text-primary" />}
                  {loading
                    ? "Re-sizing…"
                    : `Sized at ${plan.sizingBasis === "band-low" ? "the band low" : "the oracle price"}`}
                </span>
              }
            />
            <div className="flex flex-wrap gap-2">
              {[1.1, 1.25, 1.5, 2].map((v) => (
                <Choice key={v} active={Math.abs(target - v) < 1e-9} onClick={() => setTarget(v)}>
                  {v.toFixed(2)}
                  {v === 1.25 ? " · default" : ""}
                </Choice>
              ))}
            </div>
          </div>
        </div>
        {planError && <p className="mt-3 text-[13px] text-body">{planError}</p>}
      </section>

      {!plan.needed ? (
        <section
          className="rounded-[16px] border border-line bg-surface p-5 md:p-6"
          data-testid="fix-not-needed"
        >
          <h2 className="text-[16px] font-medium text-ink">
            Nothing to fix at {plan.target.toFixed(2)}
          </h2>
          <p className="mt-1 text-[14px] text-body">
            Health at the conservative shadow price is already {fmtNum(loan.health.conservative, 3)}
            . Raise the target to see what a bigger buffer would take, or insure the remaining gap.
          </p>
          <CoverLink plan={plan} className="mt-4" />
        </section>
      ) : (
        <div className="grid gap-4 lg:grid-cols-3" data-testid="fix-options">
          {plan.options.map((o, i) => (
            <OptionCard
              key={o.kind}
              option={o}
              plan={plan}
              selected={kind === o.kind}
              index={i}
              reduce={!!reduce}
              disabled={phase === "building" || phase === "signing" || phase === "confirming"}
              onBuild={() => doBuild(o.kind)}
            />
          ))}
        </div>
      )}

      <AnimatePresence mode="wait">
        {(phase !== "idle" || error) && kind && option && (
          <motion.section
            key={`${kind}`}
            initial={reduce ? false : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={appearSpring}
            className="app-card"
            data-testid="fix-build"
          >
            <BuildPanel
              plan={plan}
              option={option}
              phase={phase}
              build={build}
              error={error}
              now={now}
              signature={signature}
              after={after}
              onRebuild={() => doBuild(option.kind)}
              onSigned={(sig) => {
                setSignature(sig);
                setPhase("confirming");
              }}
              onSigning={() => setPhase("signing")}
              onSignFailed={(m) => {
                setError(m);
                setPhase("built");
              }}
              onConfirmed={(p) => {
                setAfter(p);
                setPhase("done");
              }}
              onConfirmFailed={(m) => {
                setError(m);
                setPhase("built");
              }}
            />
          </motion.section>
        )}
      </AnimatePresence>

      {demo && (
        <Note>
          This sizes the fix on a recorded loan. Go back to live data to build the real transaction,
          simulate it and sign it with the owner&apos;s wallet.
        </Note>
      )}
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

function LoanSummary({ plan }: { plan: FixPlan }) {
  const l = plan.loan;
  const stocks = l.collateral.filter((c) => c.isStock);
  return (
    <section className="app-card overflow-hidden" data-testid="fix-loan">
      <header className="flex flex-col gap-2 border-b border-line-2 px-5 py-4 md:flex-row md:items-center md:justify-between md:px-6">
        <div className="min-w-0">
          <h2 className="text-[18px] font-medium text-ink">
            {stocks.map((c) => c.symbol).join(" + ") || "Loan"}
          </h2>
          <div className="t-num truncate text-[12px] text-muted" title={l.id}>
            {l.marketName} · {l.id.length > 20 ? `${l.id.slice(0, 8)}…${l.id.slice(-6)}` : l.id} ·
            owner {shortAddr(l.owner)}
          </div>
        </div>
        <Link
          href={`/app/position?wallet=${plan.wallet}`}
          className="text-[13px] text-primary underline-offset-4 hover:underline"
        >
          Back to the position
        </Link>
      </header>
      <div className="grid gap-px bg-line-2 md:grid-cols-[1fr_1fr_1fr_1.3fr]">
        <Cell label="Health now" sub="oracle prices">
          <NumberDrawer provenance={l.prov.healthNow}>
            <Health value={l.health.now} />
          </NumberDrawer>
        </Cell>
        <Cell label="At shadow" sub="stocks at the shadow price">
          <NumberDrawer provenance={l.prov.healthShadow}>
            <Health value={l.health.shadow} muted={l.lowConfidence} />
          </NumberDrawer>
        </Cell>
        <Cell label="Conservative" sub="stocks at the band low">
          <NumberDrawer provenance={l.prov.healthConservative}>
            <Health value={l.health.conservative} muted={l.lowConfidence} />
          </NumberDrawer>
        </Cell>
        <Cell
          label="Debt · collateral"
          sub={l.debt.map((d) => `${fmtNum(d.amount, 2)} ${d.symbol}`).join(" + ")}
        >
          <span className="t-num text-[17px] font-medium text-ink">
            <NumberDrawer provenance={l.prov.debt}>{fmtUsd(l.debtUsd)}</NumberDrawer>
            <span className="text-muted"> · </span>
            <NumberDrawer provenance={l.prov.collateral}>{fmtUsd(l.collateralUsd)}</NumberDrawer>
          </span>
        </Cell>
      </div>
      <div className="flex flex-col gap-3 px-5 py-4 md:px-6">
        {stocks.map((c) => (
          <div
            key={c.symbol}
            className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between"
          >
            <div className="flex items-center gap-2 text-[14px] text-ink">
              <span className="font-medium">{c.symbol}</span>
              <span className="t-num text-muted">{fmtNum(c.amount, 4)} sh</span>
              <GradeChip grade={c.grade} />
            </div>
            <PricePair
              oracle={c.oracle}
              shadow={c.shadow}
              band={c.band}
              grade={c.grade}
              oracleUpdatedAt={c.oracleUpdatedAt}
              oracleProvenance={c.prov.oracle}
              shadowProvenance={c.prov.shadow}
              size="sm"
            />
          </div>
        ))}
        <CoinGeckoAttribution />
      </div>
    </section>
  );
}

function Cell({
  label,
  sub,
  children,
}: {
  label: string;
  sub?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-w-0 bg-surface px-5 py-4 md:px-6">
      <div className="text-[12px] text-muted">{label}</div>
      <div className="mt-1">{children}</div>
      {sub && <div className="mt-0.5 truncate text-[11px] text-muted">{sub}</div>}
    </div>
  );
}

function OptionCard({
  option: o,
  plan,
  selected,
  index,
  reduce,
  disabled,
  onBuild,
}: {
  option: FixPlanOption;
  plan: FixPlan;
  selected: boolean;
  index: number;
  reduce: boolean;
  disabled: boolean;
  onBuild: () => void;
}) {
  const t = FIX_TEXT[o.kind];
  const cheapest =
    o.feasible && plan.options.filter((x) => x.feasible).every((x) => x.costUsd >= o.costUsd);
  const demo = plan.mode === "demo";
  return (
    <motion.article
      data-testid="fix-option"
      data-kind={o.kind}
      initial={reduce ? false : { opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ ...appearSpring, delay: index * 0.06 }}
      className={cn(
        "flex min-w-0 flex-col gap-4 rounded-[20px] border bg-surface p-5 transition-[border-color,background-color] duration-200",
        selected ? "border-primary/70 bg-surface-2" : "border-line hover:border-faint",
        !o.feasible && "opacity-80",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-[16px] font-medium text-ink">{t.label}</h3>
          <p className="mt-1 text-[13px] leading-5 text-body">{t.how}</p>
        </div>
        {cheapest && (
          <span className="shrink-0 rounded-pill bg-lilac-3 px-2 py-0.5 text-[11px] font-medium text-primary ring-1 ring-lilac-2">
            Cheapest
          </span>
        )}
      </div>
      <dl className="flex flex-col gap-2 text-[13px]">
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-muted">
            {o.kind === "repay-from-wallet"
              ? "Repay"
              : o.kind === "add-collateral"
                ? "Add"
                : "Sell"}
          </dt>
          <dd className="t-num text-right text-ink" data-testid="fix-amount">
            <NumberDrawer provenance={o.prov.amount} className="font-medium">
              {o.amountToken !== null
                ? `${fmtNum(o.amountToken, o.kind === "repay-from-wallet" ? 2 : 4)} ${o.asset}`
                : "—"}
            </NumberDrawer>
            <div className="text-[11px] text-muted">{fmtUsd(o.amountUsd)}</div>
          </dd>
        </div>
        {o.kind === "repay-with-collateral" && o.repayToken !== null && (
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-muted">Debt repaid</dt>
            <dd className="t-num text-ink">
              {fmtNum(o.repayToken, 2)} {plan.loan.debt[0]?.symbol ?? ""}
            </dd>
          </div>
        )}
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-muted">Cost</dt>
          <dd className="t-num text-ink">
            <NumberDrawer provenance={o.prov.cost}>{fmtUsd(o.costUsd)}</NumberDrawer>
          </dd>
        </div>
        <div className="mt-1 rounded-[12px] bg-surface-2/60 p-3">
          <div className="mb-1.5 text-[11px] text-muted">Health after</div>
          <NumberDrawer provenance={o.prov.after} className="w-full text-left">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <div className="text-[11px] text-muted">at shadow</div>
                <Health value={o.after.shadow} size="sm" muted={plan.loan.lowConfidence} />
              </div>
              <div>
                <div className="text-[11px] text-muted">at band low</div>
                <Health value={o.after.conservative} size="sm" muted={plan.loan.lowConfidence} />
              </div>
            </div>
          </NumberDrawer>
        </div>
      </dl>
      <p className="text-[12px] leading-4 text-muted">
        Fits when: {t.fits} Cost: {t.cost.toLowerCase()}.
      </p>
      {!o.feasible && o.reason && (
        <p className="text-[13px] text-body">Not possible: {o.reason}.</p>
      )}
      <AppButton
        type="button"
        data-testid="fix-build-button"
        disabled={disabled || !o.feasible || demo}
        onClick={onBuild}
        title={demo ? "Go back to live data to build the transaction" : undefined}
        variant="primary"
        className="mt-auto"
      >
        {demo ? "Live mode builds the transaction" : "Build and simulate"}
      </AppButton>
    </motion.article>
  );
}

function BuildPanel({
  plan,
  option,
  phase,
  build,
  error,
  now,
  signature,
  after,
  onRebuild,
  onSigning,
  onSigned,
  onSignFailed,
  onConfirmed,
  onConfirmFailed,
}: {
  plan: FixPlan;
  option: FixPlanOption;
  phase: Phase;
  build: FixBuildResult | null;
  error: string | null;
  now: number;
  signature: string | null;
  after: FixPlan | null;
  onRebuild: () => void;
  onSigning: () => void;
  onSigned: (sig: string) => void;
  onSignFailed: (m: string) => void;
  onConfirmed: (p: FixPlan) => void;
  onConfirmFailed: (m: string) => void;
}) {
  const t = FIX_TEXT[option.kind];
  const step =
    phase === "building"
      ? 0
      : phase === "built"
        ? 1
        : phase === "signing"
          ? 2
          : phase === "confirming"
            ? 3
            : phase === "done"
              ? 5
              : 0;
  const age = build ? now - new Date(build.builtAt).getTime() : 0;
  const maxAge = option.kind === "repay-with-collateral" ? QUOTE_MAX_AGE_MS : TX_MAX_AGE_MS;
  const stale = !!build && age > maxAge;
  return (
    <div className="flex flex-col gap-5 p-5 md:p-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <h2 className="text-[18px] font-medium text-ink">{t.label}</h2>
        <Steps steps={["Build", "Simulate", "Sign", "Confirm", "Re-read"]} current={step} />
      </div>

      {phase === "building" && (
        <p
          className="inline-flex items-center gap-2 text-[14px] text-body"
          data-testid="fix-building"
        >
          <Spinner className="text-primary" /> Building the transaction for {shortAddr(plan.wallet)}{" "}
          and simulating it on mainnet…
        </p>
      )}

      {error && (
        <div
          className="rounded-[16px] border border-line bg-surface-2/60 px-4 py-3 text-[14px] text-ink"
          data-testid="fix-error"
        >
          {error}
        </div>
      )}

      {build && (
        <>
          {build.error ? (
            <div
              className="rounded-[16px] border border-line bg-surface-2/60 px-4 py-3"
              data-testid="fix-refused"
            >
              <div className="text-[12px] text-muted">The builder refused this fix</div>
              <p className="mt-1 text-[14px] text-ink">{build.error}</p>
            </div>
          ) : (
            <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
              <div className="flex min-w-0 flex-col gap-4">
                <div
                  className={cn(
                    "rounded-[16px] border px-4 py-3",
                    build.simulation?.ok
                      ? "border-primary/40 bg-lilac-3"
                      : "border-line bg-surface-2/60",
                  )}
                  data-testid="fix-simulation"
                  data-ok={build.simulation?.ok ? "1" : "0"}
                >
                  <div className="text-[12px] text-muted">Simulation</div>
                  <p className="mt-1 text-[15px] leading-6 font-medium text-ink">
                    {build.simulation?.message}
                  </p>
                  {build.summary && <p className="mt-1 text-[13px] text-body">{build.summary}</p>}
                </div>
                {build.guards && build.guards.length > 0 && (
                  <div className="rounded-[16px] border border-line p-4">
                    <div className="mb-2 text-[12px] text-muted">Swap guards</div>
                    <ul className="flex flex-col gap-1.5 text-[13px]">
                      {build.guards.map((g) => (
                        <li key={g.name} className="flex items-start gap-2">
                          <span
                            className={cn(
                              "t-num mt-0.5 text-[11px] font-medium",
                              g.ok ? "text-primary" : "text-ink",
                            )}
                          >
                            {g.ok ? "PASS" : "FAIL"}
                          </span>
                          <span className="text-body">{g.detail}</span>
                        </li>
                      ))}
                    </ul>
                    {build.quote && (
                      <div className="t-num mt-3 border-t border-line-2 pt-3 text-[12px] text-body">
                        Sell {build.quote.inAmount} → {build.quote.outAmount} (min{" "}
                        {build.quote.minOutAmount}) via {build.quote.route}
                      </div>
                    )}
                  </div>
                )}
                <div className="grid grid-cols-2 gap-3">
                  <Stat label="Cost of acting" sub="this fix">
                    <span className="t-num text-[18px] font-medium text-ink">
                      {fmtUsd(option.costUsd)}
                    </span>
                  </Stat>
                  <Stat
                    label="Expected loss of waiting"
                    sub={`by ${plan.loan.bindingCheckpoint}, ${plan.loan.bindingCheckpoint === "T2" ? "Mon 09:30 ET" : "Sun 20:00 ET"}`}
                  >
                    <NumberDrawer
                      provenance={plan.loan.expectedLoss?.prov}
                      className="t-num text-[18px] font-medium text-ink"
                    >
                      {fmtUsd(plan.waitingLossUsd)}
                    </NumberDrawer>
                  </Stat>
                </div>
                <div className="grid grid-cols-3 gap-3 text-[13px]">
                  <Stat label="Health now → after" sub="at oracle">
                    <span className="t-num text-ink">
                      {fmtNum(plan.loan.health.now, 2)} → {fmtNum(option.after.now, 2)}
                    </span>
                  </Stat>
                  <Stat label="At shadow" sub="after">
                    <span className="t-num text-ink">
                      {fmtNum(plan.loan.health.shadow, 2)} → {fmtNum(option.after.shadow, 2)}
                    </span>
                  </Stat>
                  <Stat label="At band low" sub="after">
                    <span className="t-num text-ink">
                      {fmtNum(plan.loan.health.conservative, 2)} →{" "}
                      {fmtNum(option.after.conservative, 2)}
                    </span>
                  </Stat>
                </div>
              </div>
              <TxPreview build={build} />
            </div>
          )}

          {!build.error && phase !== "done" && (
            <SignBar
              plan={plan}
              build={build}
              stale={stale}
              ageMs={age}
              maxAgeMs={maxAge}
              phase={phase}
              onRebuild={onRebuild}
              onSigning={onSigning}
              onSigned={onSigned}
              onSignFailed={onSignFailed}
              onConfirmed={onConfirmed}
              onConfirmFailed={onConfirmFailed}
              signature={signature}
            />
          )}
        </>
      )}

      {phase === "done" && signature && <Done plan={plan} after={after} signature={signature} />}
    </div>
  );
}

function TxPreview({ build }: { build: FixBuildResult }) {
  const [raw, setRaw] = useState(false);
  return (
    <div
      className="flex min-w-0 flex-col gap-3 rounded-[16px] border border-line p-4"
      data-testid="fix-preview"
    >
      <div className="text-[12px] text-muted">Transaction preview</div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[13px]">
        <dt className="text-muted">Fee payer / signer</dt>
        <dd className="t-num truncate text-right text-ink" title={build.feePayer}>
          {build.feePayer ? shortAddr(build.feePayer) : "—"}
        </dd>
        <dt className="text-muted">Instructions</dt>
        <dd className="t-num text-right text-ink">{build.instructions ?? "—"}</dd>
        <dt className="text-muted">Size</dt>
        <dd className="t-num text-right text-ink">{build.sizeBytes} / 1232 bytes</dd>
        <dt className="text-muted">Compute (simulated)</dt>
        <dd className="t-num text-right text-ink">
          {fmtNum(build.simulation?.unitsConsumed ?? null, 0)} CU
        </dd>
        <dt className="text-muted">Recent blockhash</dt>
        <dd className="t-num truncate text-right text-ink" title={build.blockhash}>
          {build.blockhash ? shortSig(build.blockhash) : "—"}
        </dd>
      </dl>
      <div>
        <div className="mb-1 text-[12px] text-muted">Programs called</div>
        <ul className="flex flex-wrap gap-1.5">
          {(build.programs ?? []).map((p) => (
            <li
              key={p.id}
              title={p.id}
              className="rounded-pill bg-surface-2 px-2 py-0.5 text-[11px] text-body ring-1 ring-line"
            >
              {p.name}
            </li>
          ))}
        </ul>
      </div>
      <button
        type="button"
        onClick={() => setRaw((r) => !r)}
        className="self-start text-[12px] text-primary underline-offset-4 hover:underline"
      >
        {raw ? "Hide" : "Show"} raw transaction and logs
      </button>
      {raw && (
        <div className="flex flex-col gap-2">
          <pre className="t-num max-h-28 overflow-auto rounded-[10px] bg-surface-2/60 p-2 text-[10px] break-all whitespace-pre-wrap text-body">
            {build.txBase64}
          </pre>
          <pre className="t-num max-h-48 overflow-auto rounded-[10px] bg-surface-2/60 p-2 text-[10px] whitespace-pre-wrap text-body">
            {(build.simulation?.logs ?? []).join("\n")}
          </pre>
        </div>
      )}
      <p className="text-[11px] leading-4 text-muted">
        Unsigned. Unfreeze never signs or holds funds: your wallet shows this transaction and signs
        it, or not.
      </p>
    </div>
  );
}

function SignBar({
  plan,
  build,
  stale,
  ageMs,
  maxAgeMs,
  phase,
  signature,
  onRebuild,
  onSigning,
  onSigned,
  onSignFailed,
  onConfirmed,
  onConfirmFailed,
}: {
  plan: FixPlan;
  build: FixBuildResult;
  stale: boolean;
  ageMs: number;
  maxAgeMs: number;
  phase: Phase;
  signature: string | null;
  onRebuild: () => void;
  onSigning: () => void;
  onSigned: (sig: string) => void;
  onSignFailed: (m: string) => void;
  onConfirmed: (p: FixPlan) => void;
  onConfirmFailed: (m: string) => void;
}) {
  const { publicKey, sendTransaction } = useWallet();
  const { connection } = useConnection();
  const owner = plan.loan.owner;
  const connected = publicKey?.toBase58() ?? null;
  const isOwner = connected === owner;
  const simOk = !!build.simulation?.ok;

  const sign = async () => {
    if (!publicKey || !build.txBase64) return;
    onSigning();
    let sent = false;
    try {
      const { VersionedTransaction } = await import("@solana/web3.js");
      const tx = VersionedTransaction.deserialize(
        Uint8Array.from(atob(build.txBase64), (c) => c.charCodeAt(0)),
      );
      const sig = await sendTransaction(tx, connection, {
        skipPreflight: false,
        preflightCommitment: "confirmed",
      });
      sent = true;
      onSigned(sig);
      const until = Date.now() + 90_000;
      while (Date.now() < until) {
        await new Promise((r) => setTimeout(r, 2_000));
        // The transaction is already sent, so one failed poll is not an answer: ask again.
        const s = await fetch(`/api/fix/confirm?sig=${sig}`, {
          signal: AbortSignal.timeout(15_000),
        })
          .then((r) => r.json())
          .catch(() => null);
        if (!s) continue;
        if (s.status === "failed") throw new Error(`The transaction failed on chain: ${s.err}`);
        if (s.status === "confirmed") {
          const p = await fetch(
            `/api/fix?wallet=${plan.wallet}&loan=${encodeURIComponent(plan.loan.id)}&target=${plan.target}&mode=live&fresh=1`,
          ).then((r) => r.json());
          if (p.error) {
            onConfirmed({ ...plan, notice: `Confirmed. Re-reading the loan failed: ${p.error}` });
          } else onConfirmed(p as FixPlan);
          return;
        }
      }
      onConfirmFailed(
        "Not confirmed within 90 seconds. Check the signature in an explorer before trying again.",
      );
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      if (sent) onConfirmFailed(m);
      else
        onSignFailed(
          /reject|declin|cancel/i.test(m)
            ? "You declined the signature in the wallet. Nothing was sent."
            : m,
        );
    }
  };

  return (
    <div
      className="flex flex-col gap-3 rounded-[16px] border border-line bg-surface-2/60 p-4 md:flex-row md:items-center md:justify-between"
      data-testid="fix-sign"
    >
      <div className="text-[13px] leading-5 text-body">
        {!simOk ? (
          <>
            The simulation failed, so there is nothing to sign. Pick another fix or a smaller
            target.
          </>
        ) : stale ? (
          <>
            {build.quote
              ? "The swap quote is older than 20 seconds"
              : "The transaction is older than a minute"}
            : build it again for a fresh {build.quote ? "quote" : "blockhash"} before signing.
          </>
        ) : !connected ? (
          <>
            Connect the wallet that owns this loan ({shortAddr(owner)}) to sign. Nothing is signed
            until you approve it in the wallet.
          </>
        ) : !isOwner ? (
          <>
            The connected wallet {shortAddr(connected)} does not own this loan. Only{" "}
            {shortAddr(owner)} can sign this fix.
          </>
        ) : phase === "confirming" && signature ? (
          <span className="inline-flex items-center gap-2">
            <Spinner className="text-primary" /> Sent {shortSig(signature)}. Waiting for
            confirmation, then re-reading the loan…
          </span>
        ) : (
          <>
            Ready to sign.{" "}
            {build.quote
              ? `Quote valid for ${Math.max(0, Math.ceil((maxAgeMs - ageMs) / 1000))} s.`
              : ""}{" "}
            Your wallet shows the transaction before anything is sent.
          </>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-3">
        {simOk && stale && (
          <AppButton type="button" onClick={onRebuild} data-testid="fix-requote" variant="ghost">
            Build again
          </AppButton>
        )}
        {simOk && !stale && !connected && <ConnectButton onAddress={() => undefined} />}
        {simOk && !stale && connected && (
          <AppButton
            type="button"
            data-testid="fix-sign-button"
            disabled={!isOwner || phase === "signing" || phase === "confirming"}
            onClick={sign}
            variant="primary"
          >
            {phase === "signing" ? (
              <>
                <Spinner /> Waiting for the wallet…
              </>
            ) : (
              "Sign with wallet"
            )}
          </AppButton>
        )}
      </div>
    </div>
  );
}

function Done({
  plan,
  after,
  signature,
}: {
  plan: FixPlan;
  after: FixPlan | null;
  signature: string;
}) {
  const a = after?.loan ?? null;
  return (
    <div
      className="flex flex-col gap-4 rounded-[16px] border border-primary/40 bg-lilac-3 p-4"
      data-testid="fix-done"
    >
      <div className="flex flex-col gap-1 md:flex-row md:items-center md:justify-between">
        <h3 className="text-[16px] font-medium text-ink">
          Confirmed. The loan was re-read from chain.
        </h3>
        <a
          href={`https://solscan.io/tx/${signature}`}
          target="_blank"
          rel="noreferrer"
          className="t-num text-[13px] text-primary underline-offset-4 hover:underline"
        >
          {shortSig(signature)} ↗
        </a>
      </div>
      {after?.notice && <p className="text-[13px] text-body">{after.notice}</p>}
      <div className="grid gap-3 md:grid-cols-4">
        {(
          [
            ["Health now", plan.loan.health.now, a?.health.now],
            ["At shadow", plan.loan.health.shadow, a?.health.shadow],
            ["At band low", plan.loan.health.conservative, a?.health.conservative],
          ] as const
        ).map(([k, b, n]) => (
          <Stat key={k} label={k} sub={`was ${fmtNum(b, 3)}`}>
            <Health value={n ?? null} size="sm" />
          </Stat>
        ))}
        <Stat label="Debt" sub={`was ${fmtUsd(plan.loan.debtUsd)}`}>
          <span className="t-num text-[15px] font-medium text-ink">
            {fmtUsd(a?.debtUsd ?? null)}
          </span>
        </Stat>
      </div>
      <CoverLink plan={after ?? plan} />
    </div>
  );
}

function CoverLink({ plan, className }: { plan: FixPlan; className?: string }) {
  const stock = plan.loan.collateral.find((c) => c.isStock && c.asset)?.asset;
  if (!stock) return null;
  const d = plan.loan.collateral.find((c) => c.asset === stock)?.distanceConservative;
  return (
    <div
      className={cn(
        "flex flex-col gap-2 md:flex-row md:items-center md:justify-between",
        className,
      )}
    >
      <p className="text-[13px] text-body">
        Insure what is left: weekend gap cover on {stock} pays if it reopens more than{" "}
        {d !== null && d !== undefined ? fmtPct(Math.max(0, d), 1, false) : "the strike"} below
        Friday&apos;s close.
      </p>
      <div data-testid="fix-cover-link" className="w-fit shrink-0">
        <AppButton
          variant="ghost"
          href={`/app/cover?wallet=${plan.wallet}&loan=${encodeURIComponent(plan.loan.id)}`}
        >
          Price gap cover
        </AppButton>
      </div>
    </div>
  );
}
