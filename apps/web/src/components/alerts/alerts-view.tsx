"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ScreenPanel } from "@/components/app/screen";
import { RiskBadge } from "@/components/risk";
import { cn } from "@/lib/cn";
import { fmtNum, fmtUsd } from "@/lib/format";

export interface AlertLoan {
  id: string;
  label: string;
  healthShadow: number | null;
  healthConservative: number | null;
  pLiq: number | null;
  debtUsd: number;
}

type Metric = "health_shadow" | "health_conservative" | "p_liq";

interface RuleView {
  id: string;
  loan: string | null;
  metric: Metric;
  threshold: number;
  target: number;
  text: string;
  channels: { inbox: boolean; webhook: string | null; telegram: string | null };
  state: "armed" | "fired";
  lastValueText: string;
  lastCheckedAt: string | null;
  lastFiredAt: string | null;
  lastError: string | null;
}

interface EventView {
  id: string;
  kind: "fired" | "reminder" | "cleared" | "test";
  title: string;
  body: string;
  links: { blink?: string; fix?: string; action?: string };
  deliveries: { channel: string; ok: boolean; detail: string }[];
  createdAt: string;
}

interface AlertsState {
  configured: boolean;
  error?: string;
  telegram?: { enabled: boolean; username: string | null };
  lastRun?: { startedAt: string; rules: number; wallets: number } | null;
  rules?: RuleView[];
  events?: EventView[];
}

interface ActionCard {
  icon: string;
  title: string;
  description: string;
  label: string;
  disabled?: boolean;
  links?: { actions: { label: string; href: string }[] };
  error?: { message: string };
}

const METRIC_OPTIONS: { value: Metric; label: string; def: number; step: number }[] = [
  { value: "health_shadow", label: "Health at the shadow price falls under", def: 1.1, step: 0.01 },
  {
    value: "health_conservative",
    label: "Health at the band low falls under",
    def: 1.1,
    step: 0.01,
  },
  { value: "p_liq", label: "Odds of liquidation rise over (%)", def: 10, step: 1 },
];

const noopSubscribe = () => () => {};
const KEYS = "uf_alert_keys";
type Keys = Record<string, { token: string; telegram?: string | null }>;
function readKeys(): Keys {
  try {
    return JSON.parse(localStorage.getItem(KEYS) ?? "{}") as Keys;
  } catch {
    return {};
  }
}
function writeKeys(k: Keys) {
  localStorage.setItem(KEYS, JSON.stringify(k));
}

const ago = (iso: string | null) => {
  if (!iso) return "never";
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  return s < 90
    ? `${Math.round(s)} s ago`
    : s < 5400
      ? `${Math.round(s / 60)} min ago`
      : `${Math.round(s / 3600)} h ago`;
};

const input =
  "rounded-btn border border-line bg-off-white px-3 py-2.5 text-[14px] text-ink outline-none focus:border-primary focus:bg-white";
const btn =
  "rounded-btn border-[1.5px] px-4 py-2 text-[13px] font-bold transition-colors duration-300 ease-template disabled:opacity-50";
const btnPrimary = cn(btn, "border-btn-line bg-primary text-white shadow-btn hover:bg-ink");
const btnGhost = cn(btn, "border-line bg-white text-ink hover:border-primary hover:text-primary");

export function AlertsView({
  wallet,
  loans,
  initialLoan,
  loadError,
}: {
  wallet: string;
  loans: AlertLoan[];
  initialLoan: string;
  loadError: string | null;
}) {
  const [state, setState] = useState<AlertsState | null>(null);
  const [keys, setKeys] = useState<Keys>({});
  const [loan, setLoan] = useState(
    initialLoan && loans.some((l) => l.id === initialLoan) ? initialLoan : "",
  );
  const [metric, setMetric] = useState<Metric>("health_shadow");
  const [threshold, setThreshold] = useState("1.10");
  const [target, setTarget] = useState("1.25");
  const [webhook, setWebhook] = useState("");
  const [telegram, setTelegram] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [flash, setFlash] = useState<{ ok: boolean; text: string; link?: string | null } | null>(
    null,
  );

  const refresh = useCallback(
    () =>
      fetch(`/api/alerts?wallet=${wallet}`, { cache: "no-store" })
        .then((r) => r.json() as Promise<AlertsState>)
        .then(setState, (e: unknown) =>
          setState({ configured: false, error: e instanceof Error ? e.message : String(e) }),
        ),
    [wallet],
  );

  useEffect(() => {
    const first = setTimeout(() => {
      setKeys(readKeys());
      void refresh();
    }, 0);
    const t = setInterval(() => void refresh(), 30_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [refresh]);

  const onMetric = (m: Metric) => {
    setMetric(m);
    const o = METRIC_OPTIONS.find((x) => x.value === m)!;
    setThreshold(m === "p_liq" ? String(o.def) : o.def.toFixed(2));
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy("create");
    setFlash(null);
    try {
      const t = Number(threshold);
      const r = await fetch("/api/alerts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          wallet,
          loan: loan || undefined,
          metric,
          threshold: metric === "p_liq" ? t / 100 : t,
          target: Number(target),
          webhookUrl: webhook.trim() || undefined,
          telegram,
        }),
      });
      const j = (await r.json()) as {
        error?: string;
        rule?: RuleView;
        manageToken?: string;
        telegram?: { link: string | null; note?: string } | null;
      };
      if (!r.ok || !j.rule || !j.manageToken) throw new Error(j.error ?? `HTTP ${r.status}`);
      const k = {
        ...readKeys(),
        [j.rule.id]: { token: j.manageToken, telegram: j.telegram?.link ?? null },
      };
      writeKeys(k);
      setKeys(k);
      setFlash({
        ok: true,
        text: `Rule saved: ${j.rule.text}.${j.telegram?.note ? ` ${j.telegram.note}` : j.telegram?.link ? " Open Telegram and press Start to link this chat." : ""}`,
        link: j.telegram?.link,
      });
      setWebhook("");
      await refresh();
    } catch (err) {
      setFlash({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(null);
    }
  };

  const act = async (id: string, what: "test" | "delete") => {
    const token = keys[id]?.token;
    if (!token) return;
    setBusy(`${what}:${id}`);
    setFlash(null);
    try {
      const r = await fetch(what === "test" ? `/api/alerts/${id}/test` : `/api/alerts/${id}`, {
        method: what === "test" ? "POST" : "DELETE",
        headers: { "x-manage-token": token },
      });
      const j = (await r.json()) as { error?: string; event?: EventView };
      if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
      if (what === "delete") {
        const k = readKeys();
        delete k[id];
        writeKeys(k);
        setKeys(k);
        setFlash({ ok: true, text: "Rule deleted." });
      } else {
        const sent = j.event?.deliveries
          .map((d) => `${d.channel} ${d.ok ? "ok" : `failed (${d.detail})`}`)
          .join(", ");
        setFlash({ ok: true, text: `Test alert sent: ${sent}.` });
      }
      await refresh();
    } catch (err) {
      setFlash({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(null);
    }
  };

  const loanName = (id: string | null) =>
    id ? (loans.find((l) => l.id === id)?.label ?? id) : "Any loan of this wallet";
  const configured = state?.configured ?? true;
  const opt = METRIC_OPTIONS.find((x) => x.value === metric)!;

  return (
    <div className="flex flex-col gap-6" data-testid="alerts-view">
      {loadError && (
        <p className="rounded-card border border-line bg-white px-4 py-3 text-[13px] text-body">
          {loadError}
        </p>
      )}
      {state && !configured && (
        <p
          className="rounded-card border border-line bg-white px-4 py-3 text-[13px] text-body"
          data-testid="alerts-off"
        >
          The alert service is not reachable from this deployment ({state.error ?? "not configured"}
          ). The Solana Action below works without it.
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <ScreenPanel title="New rule">
          <form onSubmit={create} className="flex flex-col gap-4" data-testid="alerts-form">
            <label className="flex flex-col gap-1.5 text-[13px] text-body">
              Loan
              <select
                className={input}
                value={loan}
                onChange={(e) => setLoan(e.target.value)}
                data-testid="alerts-loan"
              >
                <option value="">Any loan of this wallet (the worst one)</option>
                {loans.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label} · {fmtUsd(l.debtUsd, 0)} debt · health {fmtNum(l.healthShadow, 2)}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_120px]">
              <label className="flex min-w-0 flex-col gap-1.5 text-[13px] text-body">
                Alert when
                <select
                  className={input}
                  value={metric}
                  onChange={(e) => onMetric(e.target.value as Metric)}
                  data-testid="alerts-metric"
                >
                  {METRIC_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1.5 text-[13px] text-body">
                Line
                <input
                  className={cn(input, "t-num")}
                  type="number"
                  step={opt.step}
                  min={metric === "p_liq" ? 0.1 : 1}
                  max={metric === "p_liq" ? 99 : 3}
                  value={threshold}
                  onChange={(e) => setThreshold(e.target.value)}
                  data-testid="alerts-threshold"
                  required
                />
              </label>
            </div>
            <label className="flex flex-col gap-1.5 text-[13px] text-body">
              Fix target in the alert (health at the band low)
              <input
                className={cn(input, "t-num")}
                type="number"
                step={0.05}
                min={1.05}
                max={3}
                value={target}
                onChange={(e) => setTarget(e.target.value)}
              />
            </label>
            <fieldset className="flex flex-col gap-2 text-[13px] text-body">
              <legend className="mb-1.5">Send to</legend>
              <span className="text-ink">In-app inbox (always)</span>
              <label
                className={cn("flex items-center gap-2", !state?.telegram?.enabled && "opacity-60")}
              >
                <input
                  type="checkbox"
                  checked={telegram}
                  onChange={(e) => setTelegram(e.target.checked)}
                  data-testid="alerts-telegram"
                />
                Telegram{" "}
                {state?.telegram?.username
                  ? `(@${state.telegram.username})`
                  : "(bot not configured on this server)"}
              </label>
              <input
                className={input}
                placeholder="Webhook URL (https; Slack and Discord webhooks work)"
                value={webhook}
                onChange={(e) => setWebhook(e.target.value)}
                data-testid="alerts-webhook"
              />
            </fieldset>
            <button
              type="submit"
              className={btnPrimary}
              disabled={busy === "create" || !configured}
              data-testid="alerts-create"
            >
              {busy === "create" ? "Saving…" : "Save rule"}
            </button>
            {flash && (
              <p
                className={cn("text-[13px]", flash.ok ? "text-ink" : "text-risk")}
                data-testid="alerts-flash"
              >
                {flash.text}{" "}
                {flash.link && (
                  <a
                    href={flash.link}
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium text-primary underline"
                  >
                    Connect Telegram
                  </a>
                )}
              </p>
            )}
          </form>
        </ScreenPanel>

        <BlinkPanel wallet={wallet} loan={loan} target={target} />
      </div>

      <ScreenPanel
        title="Rules"
        aside={
          state?.lastRun ? (
            <span className="text-[12px] text-muted">
              Last check {ago(state.lastRun.startedAt)} · {state.lastRun.rules} rules
            </span>
          ) : null
        }
      >
        {!state?.rules?.length ? (
          <p className="text-[14px] text-body" data-testid="alerts-no-rules">
            No rules on this wallet yet.
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-line" data-testid="alerts-rules">
            {state.rules.map((r) => {
              const mine = Boolean(keys[r.id]);
              return (
                <li
                  key={r.id}
                  className="flex flex-col gap-2 py-3 md:flex-row md:items-center md:justify-between"
                  data-testid="alerts-rule"
                >
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="text-[14px] font-medium text-ink">
                      {r.text}{" "}
                      {r.state === "fired" ? (
                        <RiskBadge level="at-risk" className="ml-1">
                          Firing
                        </RiskBadge>
                      ) : (
                        <span className="ml-1 inline-flex rounded-pill bg-soft-2 px-2.5 py-[3px] text-[12px] leading-4 font-medium text-body ring-1 ring-line ring-inset">
                          Armed
                        </span>
                      )}
                    </span>
                    <span className="text-[12px] text-muted">
                      {loanName(r.loan)} · now <span className="t-num">{r.lastValueText}</span> ·
                      checked {ago(r.lastCheckedAt)} · inbox
                      {r.channels.telegram ? ` · Telegram ${r.channels.telegram}` : ""}
                      {r.channels.webhook ? ` · webhook ${r.channels.webhook}` : ""}
                      {r.lastError ? ` · ${r.lastError}` : ""}
                    </span>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    {mine && keys[r.id]?.telegram && r.channels.telegram !== "linked" && (
                      <a
                        href={keys[r.id]!.telegram!}
                        target="_blank"
                        rel="noreferrer"
                        className={btnGhost}
                      >
                        Connect Telegram
                      </a>
                    )}
                    {mine ? (
                      <>
                        <button
                          className={btnGhost}
                          disabled={busy !== null}
                          onClick={() => void act(r.id, "test")}
                          data-testid="alerts-test"
                        >
                          {busy === `test:${r.id}` ? "Sending…" : "Send test"}
                        </button>
                        <button
                          className={btnGhost}
                          disabled={busy !== null}
                          onClick={() => void act(r.id, "delete")}
                        >
                          Delete
                        </button>
                      </>
                    ) : (
                      <span className="text-[12px] text-muted">Made in another browser</span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </ScreenPanel>

      <ScreenPanel title="Inbox">
        {!state?.events?.length ? (
          <p className="text-[14px] text-body" data-testid="alerts-empty-inbox">
            Nothing yet. Alerts land here as well as on Telegram and your webhook. Press Send test
            on a rule to see one now.
          </p>
        ) : (
          <ul className="flex flex-col gap-3" data-testid="alerts-inbox">
            {state.events.map((e) => (
              <li
                key={e.id}
                className="rounded-card border border-line bg-off-white p-4"
                data-testid="alerts-event"
              >
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[14px] font-medium text-ink">{e.title}</span>
                  <span className="text-[12px] text-muted">
                    {new Date(e.createdAt).toUTCString().replace(" GMT", " UTC")}
                  </span>
                </div>
                <p className="whitespace-pre-wrap break-words text-[13px] leading-5 text-body">
                  {e.body
                    .split("\n")
                    .filter((l) => !/^(Sign the fix|Open it in Unfreeze)/.test(l))
                    .join("\n")}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {e.links.blink && e.kind !== "cleared" && (
                    <a href={e.links.blink} target="_blank" rel="noreferrer" className={btnPrimary}>
                      Sign the fix (Blink)
                    </a>
                  )}
                  {e.links.fix && e.kind !== "cleared" && (
                    <a href={e.links.fix} className={btnGhost}>
                      Open in Fix
                    </a>
                  )}
                  <span className="text-[12px] text-muted">
                    {e.deliveries
                      .map((d) => `${d.channel} ${d.ok ? "delivered" : "failed"}`)
                      .join(" · ")}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </ScreenPanel>
    </div>
  );
}

/** The Solana Action for this loan, rendered the way a Blink client shows it, with the links to share. */
function BlinkPanel({ wallet, loan, target }: { wallet: string; loan: string; target: string }) {
  const [got, setGot] = useState<{
    url: string;
    card: ActionCard | null;
    err: string | null;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  // The origin only exists in the browser; null on the server render so hydration matches.
  const origin = useSyncExternalStore(
    noopSubscribe,
    () => window.location.origin,
    () => null,
  );
  const urls = useMemo(() => {
    if (!origin) return null;
    const q = new URLSearchParams({ wallet });
    if (loan) q.set("loan", loan);
    const t = Number(target);
    q.set("target", (Number.isFinite(t) && t > 1 ? t : 1.25).toFixed(2));
    const action = `${origin}/api/actions/fix?${q}`;
    return {
      action,
      blink: `https://dial.to/?action=${encodeURIComponent(`solana-action:${action}`)}&cluster=mainnet`,
      fix: `${origin}/app/fix?${q}`,
    };
  }, [origin, wallet, loan, target]);

  useEffect(() => {
    if (!urls) return;
    let live = true;
    const url = urls.action;
    fetch(url)
      .then(async (r) => {
        const j = (await r.json()) as ActionCard & { message?: string };
        if (live)
          setGot(
            r.ok
              ? { url, card: j, err: null }
              : { url, card: null, err: j.message ?? `HTTP ${r.status}` },
          );
      })
      .catch((e: unknown) => {
        if (live) setGot({ url, card: null, err: e instanceof Error ? e.message : String(e) });
      });
    return () => {
      live = false;
    };
  }, [urls]);
  const card = got && got.url === urls?.action ? got.card : null;
  const err = got && got.url === urls?.action ? got.err : null;

  return (
    <ScreenPanel title="Solana Action (Blink)">
      <p className="mb-4 text-[13px] leading-5 text-body">
        Every alert links here. A Blink client fetches this Action, shows the card, and on a button
        press the server builds and simulates the fix for the loan owner&apos;s wallet to sign. The
        server never signs.
      </p>
      <div
        className="overflow-hidden rounded-card border border-line bg-white"
        data-testid="blink-card"
      >
        {card ? (
          <div className="flex flex-col sm:flex-row">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={card.icon}
              alt=""
              className="aspect-square w-full shrink-0 self-start bg-lilac-3 object-cover sm:size-[180px]"
            />
            <div className="flex min-w-0 flex-1 flex-col gap-2 p-4">
              <span className="text-[15px] font-medium text-ink">{card.title}</span>
              <span className="text-[12px] leading-[18px] text-body">{card.description}</span>
              {card.error && <span className="text-[12px] text-risk">{card.error.message}</span>}
              <div className="mt-1 flex flex-wrap gap-2">
                {card.links?.actions.length ? (
                  card.links.actions.map((a) => (
                    <a
                      key={a.href}
                      href={urls?.blink}
                      target="_blank"
                      rel="noreferrer"
                      className={btnPrimary}
                      data-testid="blink-button"
                    >
                      {a.label}
                    </a>
                  ))
                ) : (
                  <span className={cn(btnGhost, "cursor-default")}>{card.label}</span>
                )}
              </div>
            </div>
          </div>
        ) : (
          <p className="p-4 text-[13px] text-body">{err ?? "Loading the Action from live data…"}</p>
        )}
      </div>
      {urls && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <a
            href={urls.blink}
            target="_blank"
            rel="noreferrer"
            className={btnPrimary}
            data-testid="blink-open"
          >
            Open in dial.to
          </a>
          <button
            className={btnGhost}
            onClick={() => {
              void navigator.clipboard.writeText(urls.fix).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              });
            }}
          >
            {copied ? "Copied" : "Copy share link"}
          </button>
          <a
            href={urls.action}
            target="_blank"
            rel="noreferrer"
            className="text-[12px] text-muted underline"
          >
            Action JSON
          </a>
        </div>
      )}
    </ScreenPanel>
  );
}
