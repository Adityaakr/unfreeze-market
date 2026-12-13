import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Env } from "./config";
import type { Db } from "./db";
import {
  composeMessage,
  decide,
  fmtValue,
  linksFor,
  METRICS,
  pickLoan,
  ruleText,
  type LoanSnapshot,
  type Metric,
  type PositionSnapshot,
  type Rule,
} from "./rules";
import { Telegram, type TgMessage } from "./telegram";
import { checkWebhookUrl, postWebhook } from "./webhook";

export const WALLET_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const MAX_RULES_PER_WALLET = 20;
const MAX_ACTIVE_RULES = 2000;

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

interface RuleRow {
  id: string;
  wallet: string;
  loan: string | null;
  metric: Metric;
  threshold: string;
  target: string;
  webhook_url: string | null;
  telegram_code: string | null;
  telegram_chat_id: string | null;
  manage_token_hash: string;
  active: boolean;
  state: "armed" | "fired";
  last_value: string | null;
  last_loan: string | null;
  last_checked_at: Date | null;
  last_fired_at: Date | null;
  last_error: string | null;
  created_at: Date;
}

const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const toRule = (r: RuleRow): Rule => ({
  id: r.id,
  wallet: r.wallet,
  loan: r.loan,
  metric: r.metric,
  threshold: Number(r.threshold),
  target: Number(r.target),
  state: r.state,
  lastFiredAt: r.last_fired_at,
});

/** What anyone with the wallet address may see: no webhook URL, no Telegram chat, no token. */
export function publicRule(r: RuleRow) {
  const m = r.metric;
  return {
    id: r.id,
    wallet: r.wallet,
    loan: r.loan,
    metric: m,
    threshold: Number(r.threshold),
    target: Number(r.target),
    text: ruleText(m, Number(r.threshold)),
    channels: {
      inbox: true,
      webhook: r.webhook_url ? new URL(r.webhook_url).hostname : null,
      telegram: r.telegram_chat_id ? "linked" : r.telegram_code ? "waiting for /start" : null,
    },
    state: r.state,
    lastValue: r.last_value === null ? null : Number(r.last_value),
    lastValueText: fmtValue(m, r.last_value === null ? null : Number(r.last_value)),
    lastLoan: r.last_loan,
    lastCheckedAt: r.last_checked_at,
    lastFiredAt: r.last_fired_at,
    lastError: r.last_error,
    createdAt: r.created_at,
  };
}

export type FetchPositions = (wallet: string) => Promise<PositionSnapshot>;

export function webPositions(webUrl: string): FetchPositions {
  return async (wallet) => {
    const res = await fetch(`${webUrl}/api/position?wallet=${wallet}&mode=live`, {
      headers: { "user-agent": "unfreeze-alerts/1", cookie: "uf_mode=live" },
      signal: AbortSignal.timeout(75_000),
    });
    const j = (await res.json().catch(() => null)) as (PositionSnapshot & { error?: string }) | null;
    if (!res.ok || !j || !Array.isArray(j.loans)) throw new Error(j?.error ?? `position HTTP ${res.status}`);
    return j;
  };
}

export interface RunSummary {
  startedAt: string;
  ms: number;
  rules: number;
  wallets: number;
  fired: number;
  errors: string[];
}

export class Alerts {
  lastRun: RunSummary | null = null;
  private running = false;

  constructor(
    readonly db: Db,
    readonly env: Pick<Env, "webUrl" | "remindHours">,
    readonly tg: Telegram,
    readonly fetchPositions: FetchPositions = webPositions(env.webUrl),
  ) {}

  // -- rules -------------------------------------------------------------------------------------

  async createRule(input: {
    wallet?: unknown;
    loan?: unknown;
    metric?: unknown;
    threshold?: unknown;
    target?: unknown;
    webhookUrl?: unknown;
    telegram?: unknown;
  }) {
    const wallet = String(input.wallet ?? "").trim();
    if (!WALLET_RE.test(wallet)) throw new HttpError(400, "Not a Solana address.");
    const metric = String(input.metric ?? "health_shadow") as Metric;
    if (!(metric in METRICS)) throw new HttpError(400, "metric must be health_shadow, health_conservative or p_liq.");
    const spec = METRICS[metric];
    let threshold = Number(input.threshold ?? (metric === "p_liq" ? 0.1 : 1.1));
    if (metric === "p_liq" && threshold > 1) threshold = threshold / 100;
    if (!Number.isFinite(threshold) || threshold < spec.min || threshold > spec.max)
      throw new HttpError(400, `threshold must be between ${fmtValue(metric, spec.min)} and ${fmtValue(metric, spec.max)}.`);
    const target = Math.min(3, Math.max(1.05, Number(input.target ?? 1.25) || 1.25));
    const loan = input.loan ? String(input.loan).slice(0, 120) : null;
    let webhook: string | null = null;
    if (input.webhookUrl) {
      const c = checkWebhookUrl(String(input.webhookUrl).trim());
      if (!c.ok) throw new HttpError(400, c.error);
      webhook = c.url.toString();
    }
    const wantsTg = input.telegram === true || input.telegram === "true";
    const counts = await this.db.query<{ w: number; all: number }>(
      "select count(*) filter (where wallet = $1)::int as w, count(*)::int as all from alert_rules where active",
      [wallet],
    );
    if ((counts.rows[0]?.w ?? 0) >= MAX_RULES_PER_WALLET) throw new HttpError(429, `At most ${MAX_RULES_PER_WALLET} rules per wallet.`);
    if ((counts.rows[0]?.all ?? 0) >= MAX_ACTIVE_RULES) throw new HttpError(429, "The alert service is full.");
    const id = randomBytes(9).toString("base64url");
    const token = randomBytes(24).toString("base64url");
    const code = wantsTg ? randomBytes(12).toString("hex") : null;
    const r = await this.db.query<RuleRow>(
      `insert into alert_rules (id, wallet, loan, metric, threshold, target, webhook_url, telegram_code, manage_token_hash)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *`,
      [id, wallet, loan, metric, threshold, target, webhook, code, hash(token)],
    );
    const row = r.rows[0]!;
    return {
      rule: publicRule(row),
      manageToken: token,
      telegram: wantsTg
        ? this.tg.enabled
          ? { link: code ? this.tg.startLink(code) : null, code }
          : { link: null, code: null, note: "Telegram is not configured on this server (TELEGRAM_BOT_TOKEN). Alerts still reach the inbox and the webhook." }
        : null,
    };
  }

  async listRules(wallet: string) {
    if (!WALLET_RE.test(wallet)) throw new HttpError(400, "Not a Solana address.");
    const r = await this.db.query<RuleRow>("select * from alert_rules where wallet = $1 and active order by created_at desc", [wallet]);
    return r.rows.map(publicRule);
  }

  private async owned(id: string, token: string): Promise<RuleRow> {
    const r = await this.db.query<RuleRow>("select * from alert_rules where id = $1 and active", [id]);
    const row = r.rows[0];
    if (!row) throw new HttpError(404, "No such rule.");
    const a = Buffer.from(row.manage_token_hash, "hex");
    const b = Buffer.from(hash(token || "-"), "hex");
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw new HttpError(403, "This browser does not hold the key for that rule.");
    return row;
  }

  async deleteRule(id: string, token: string) {
    await this.owned(id, token);
    await this.db.query("update alert_rules set active = false, telegram_chat_id = null where id = $1", [id]);
    return { deleted: id };
  }

  async events(wallet: string, limit = 50) {
    if (!WALLET_RE.test(wallet)) throw new HttpError(400, "Not a Solana address.");
    const r = await this.db.query(
      `select e.id::text, e.rule_id as "ruleId", e.loan, e.kind, e.metric, e.value::float8 as value, e.threshold::float8 as threshold,
              e.title, e.body, e.links, e.deliveries, e.created_at as "createdAt"
         from alert_events e where e.wallet = $1 order by e.created_at desc limit $2`,
      [wallet, Math.min(200, Math.max(1, limit))],
    );
    return r.rows;
  }

  /** Reads the loan now and sends a test alert through every channel of the rule, breached or not. */
  async testRule(id: string, token: string) {
    const row = await this.owned(id, token);
    const rule = toRule(row);
    const pos = await this.fetchPositions(rule.wallet).catch((e: unknown) => {
      throw new HttpError(502, `Could not read the loan: ${e instanceof Error ? e.message : String(e)}`);
    });
    const p = pickLoan(rule, pos.loans);
    if (!p) throw new HttpError(422, rule.loan ? "That loan is not open any more." : "This wallet has no stock-backed loan with a usable number.");
    const ev = await this.deliver(row, "test", p.loan, p.value);
    await this.db.query("update alert_rules set last_value = $2, last_loan = $3, last_checked_at = now(), last_error = null where id = $1", [
      id,
      p.value,
      p.loan.id,
    ]);
    return ev;
  }

  // -- evaluation ----------------------------------------------------------------------------------

  /** One pass over every active rule: read each wallet once, decide, deliver. */
  async run(now = new Date()): Promise<RunSummary> {
    if (this.running) return this.lastRun ?? { startedAt: now.toISOString(), ms: 0, rules: 0, wallets: 0, fired: 0, errors: ["busy"] };
    this.running = true;
    const t0 = Date.now();
    const errors: string[] = [];
    let fired = 0;
    try {
      const rows = (await this.db.query<RuleRow>("select * from alert_rules where active order by wallet")).rows;
      const byWallet = new Map<string, RuleRow[]>();
      for (const r of rows) byWallet.set(r.wallet, [...(byWallet.get(r.wallet) ?? []), r]);
      const wallets = [...byWallet.keys()];
      // Two wallets at a time: each read is a chain read plus the engine on the web app.
      for (let i = 0; i < wallets.length; i += 2) {
        await Promise.all(
          wallets.slice(i, i + 2).map(async (w) => {
            const rs = byWallet.get(w)!;
            let pos: PositionSnapshot;
            try {
              pos = await this.fetchPositions(w);
              if (pos.mode !== "live") throw new Error(pos.notice ?? "live data unavailable");
            } catch (e) {
              const msg = `read ${w.slice(0, 6)}: ${e instanceof Error ? e.message : String(e)}`;
              errors.push(msg);
              await this.db.query("update alert_rules set last_error = $2, last_checked_at = now() where wallet = $1 and active", [w, msg.slice(0, 300)]);
              return;
            }
            for (const row of rs) {
              const d = decide(toRule(row), pos.loans, now, this.env.remindHours);
              if (d.action === "fire" || d.action === "remind") {
                await this.deliver(row, d.action === "fire" ? "fired" : "reminder", d.loan, d.value);
                await this.db.query(
                  "update alert_rules set state = 'fired', last_fired_at = now(), last_value = $2, last_loan = $3, last_checked_at = now(), last_error = null where id = $1",
                  [row.id, d.value, d.loan.id],
                );
                fired++;
              } else if (d.action === "clear") {
                await this.deliver(row, "cleared", d.loan, d.value);
                await this.db.query(
                  "update alert_rules set state = 'armed', last_value = $2, last_loan = $3, last_checked_at = now(), last_error = null where id = $1",
                  [row.id, d.value, d.loan.id],
                );
              } else {
                await this.db.query(
                  "update alert_rules set last_value = $2, last_loan = $3, last_checked_at = now(), last_error = $4 where id = $1",
                  [row.id, d.value, d.loan?.id ?? null, d.action === "none" ? (d.reason ?? null) : null],
                );
              }
            }
          }),
        );
      }
      const summary: RunSummary = { startedAt: new Date(t0).toISOString(), ms: Date.now() - t0, rules: rows.length, wallets: wallets.length, fired, errors };
      await this.db.query("insert into alert_runs (started_at, finished_at, rules, wallets, fired, errors) values ($1, now(), $2, $3, $4, $5)", [
        new Date(t0),
        rows.length,
        wallets.length,
        fired,
        JSON.stringify(errors),
      ]);
      this.lastRun = summary;
      return summary;
    } finally {
      this.running = false;
    }
  }

  /** Writes the inbox event and sends Telegram and the webhook. Every attempt is recorded on the event. */
  async deliver(row: RuleRow, kind: "fired" | "reminder" | "cleared" | "test", loan: LoanSnapshot, value: number) {
    const rule = toRule(row);
    const links = linksFor(this.env.webUrl, rule.wallet, loan.id, rule.target);
    const msg = composeMessage(kind, rule, loan, value, links);
    const deliveries: { channel: string; ok: boolean; detail: string }[] = [{ channel: "inbox", ok: true, detail: "stored" }];
    if (row.telegram_chat_id) {
      const buttons = kind === "cleared" ? [] : [
        { text: "Sign the fix (Blink)", url: links.blink },
        { text: "Open in Unfreeze", url: links.fix },
      ];
      const r = await this.tg.send(row.telegram_chat_id, `${msg.title}\n\n${msg.body}`, buttons);
      deliveries.push({ channel: "telegram", ...r });
    }
    if (row.webhook_url) {
      const text = `${msg.title}\n${msg.body}`;
      const r = await postWebhook(row.webhook_url, {
        type: "unfreeze.alert",
        kind,
        title: msg.title,
        text,
        content: text.slice(0, 1900),
        rule: { id: rule.id, metric: rule.metric, threshold: rule.threshold, text: ruleText(rule.metric, rule.threshold) },
        wallet: rule.wallet,
        loan: { id: loan.id, protocol: loan.protocol, market: loan.marketName, health: loan.health, debtUsd: loan.debtUsd },
        value,
        links,
        attribution: "Data by CoinGecko API",
        at: new Date().toISOString(),
      });
      deliveries.push({ channel: "webhook", ...r });
    }
    const r = await this.db.query<{ id: string; created_at: Date }>(
      `insert into alert_events (rule_id, wallet, loan, kind, metric, value, threshold, title, body, links, deliveries)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id::text, created_at`,
      [rule.id, rule.wallet, loan.id, kind, rule.metric, value, rule.threshold, msg.title, msg.body, JSON.stringify(links), JSON.stringify(deliveries)],
    );
    return { id: r.rows[0]!.id, createdAt: r.rows[0]!.created_at, kind, title: msg.title, body: msg.body, links, deliveries };
  }

  // -- Telegram ------------------------------------------------------------------------------------

  async onTelegram(m: TgMessage): Promise<void> {
    const text = (m.text ?? "").trim();
    const chat = m.chat.id;
    const [cmd, arg] = text.split(/\s+/, 2);
    if (cmd === "/start" && arg && /^[0-9a-f]{24}$/.test(arg)) {
      const r = await this.db.query<RuleRow>(
        "update alert_rules set telegram_chat_id = $2 where telegram_code = $1 and active returning *",
        [arg, chat],
      );
      const row = r.rows[0];
      if (!row) {
        await this.tg.send(chat, "That link has expired or the rule was deleted. Make a new rule at the Unfreeze Alerts screen.");
        return;
      }
      await this.tg.send(
        chat,
        `Linked. You will get a message here when ${ruleText(row.metric, Number(row.threshold))} on wallet ${row.wallet.slice(0, 4)}…${row.wallet.slice(-4)}${row.loan ? ` (loan ${row.loan})` : ""}. Each alert carries a Solana Action link that opens the prebuilt fix for signing.\n\n/rules lists your rules, /stop unlinks this chat.`,
      );
      return;
    }
    if (cmd === "/rules") {
      const r = await this.db.query<RuleRow>("select * from alert_rules where telegram_chat_id = $1 and active order by created_at", [chat]);
      await this.tg.send(
        chat,
        r.rows.length
          ? r.rows
              .map((x) => `• ${ruleText(x.metric, Number(x.threshold))} · ${x.wallet.slice(0, 4)}…${x.wallet.slice(-4)} · last ${fmtValue(x.metric, x.last_value === null ? null : Number(x.last_value))} · ${x.state}`)
              .join("\n")
          : "No rules are linked to this chat.",
      );
      return;
    }
    if (cmd === "/stop") {
      const r = await this.db.query("update alert_rules set telegram_chat_id = null where telegram_chat_id = $1", [chat]);
      await this.tg.send(chat, `Unlinked ${r.rowCount ?? 0} rule(s). Alerts still reach the in-app inbox.`);
      return;
    }
    await this.tg.send(
      chat,
      `Unfreeze alerts watch stock-backed loans on Kamino and Jupiter Lend while the oracle is frozen for the weekend. Set a rule at ${this.env.webUrl}/app/alerts and press "Connect Telegram" to link this chat.`,
    );
  }
}
