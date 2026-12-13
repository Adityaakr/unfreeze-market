export interface Env {
  databaseUrl: string;
  port: number;
  /** Public URL of the web app: loans are read from its /api/position, links point at it. */
  webUrl: string;
  /** Shared secret the web app sends in `x-alerts-secret`; every /api route needs it. Empty = open (local only). */
  apiSecret: string;
  /** Optional. Without it Telegram is off and alerts go to the inbox and webhooks only. */
  telegramToken: string;
  /** Minutes between evaluations outside the freeze window (every minute inside it). */
  offHoursEveryMin: number;
  /** Hours before a still-breached rule sends a reminder. */
  remindHours: number;
}

export function readEnv(): Env {
  const databaseUrl = process.env.DATABASE_URL ?? "";
  if (!databaseUrl) throw new Error("DATABASE_URL is required");
  return {
    databaseUrl,
    port: Number(process.env.PORT ?? 8080),
    webUrl: (process.env.WEB_URL ?? "https://unfreeze-market.vercel.app").replace(/\/+$/, ""),
    apiSecret: process.env.ALERTS_API_SECRET ?? "",
    telegramToken: process.env.TELEGRAM_BOT_TOKEN ?? "",
    offHoursEveryMin: Math.max(1, Number(process.env.OFF_HOURS_EVERY_MIN ?? 5)),
    remindHours: Math.max(1, Number(process.env.REMIND_HOURS ?? 6)),
  };
}
