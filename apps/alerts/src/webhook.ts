import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/** True for loopback, private, link-local, CGNAT, multicast and other non-public addresses. */
export function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 4) {
    const [a = 0, b = 0] = ip.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  const v = ip.toLowerCase();
  if (v === "::" || v === "::1") return true;
  if (v.startsWith("::ffff:")) return isPrivateAddress(v.slice(7));
  return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(v);
}

/** Static checks on a webhook URL: https, no credentials, no IP literal in a private range, no internal names. */
export function checkWebhookUrl(raw: string): { ok: true; url: URL } | { ok: false; error: string } {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return { ok: false, error: "Webhook URL is not a valid URL." };
  }
  if (u.protocol !== "https:") return { ok: false, error: "Webhook URL must use https." };
  if (u.username || u.password) return { ok: false, error: "Webhook URL must not carry credentials." };
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) && isPrivateAddress(host)) return { ok: false, error: "Webhook URL points at a private address." };
  if (/(^|\.)(localhost|internal|local|railway\.internal)$/i.test(host)) return { ok: false, error: "Webhook URL points at an internal host." };
  if (raw.length > 500) return { ok: false, error: "Webhook URL is too long." };
  return { ok: true, url: u };
}

export interface WebhookPayload {
  type: "unfreeze.alert";
  kind: string;
  title: string;
  /** Slack-compatible. */
  text: string;
  /** Discord-compatible. */
  content: string;
  [k: string]: unknown;
}

/** POSTs JSON to a public https URL (resolved and re-checked first), 5 s timeout, no redirects. */
export async function postWebhook(raw: string, payload: WebhookPayload): Promise<{ ok: boolean; detail: string }> {
  const c = checkWebhookUrl(raw);
  if (!c.ok) return { ok: false, detail: c.error };
  try {
    const addrs = await lookup(c.url.hostname, { all: true });
    if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address))) return { ok: false, detail: "Webhook host resolves to a private address." };
    const res = await fetch(c.url, {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "unfreeze-alerts/1" },
      body: JSON.stringify(payload),
      redirect: "manual",
      signal: AbortSignal.timeout(5_000),
    });
    return { ok: res.ok, detail: `HTTP ${res.status}` };
  } catch (e) {
    return { ok: false, detail: e instanceof Error ? e.message : String(e) };
  }
}
