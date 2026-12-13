/**
 * Telegram Bot API over plain fetch. Optional: without TELEGRAM_BOT_TOKEN every method is a no-op
 * and `enabled` is false. Linking: the web app shows t.me/<bot>?start=<code>; the bot reads
 * `/start <code>` by long polling and ties that chat to the rule.
 */
export interface TgMessage {
  chat: { id: number };
  text?: string;
}

export class Telegram {
  username: string | null = null;
  private offset = 0;
  private stopped = false;

  constructor(private readonly token: string) {}

  get enabled(): boolean {
    return this.token.length > 0;
  }

  private async call<T>(method: string, body: unknown, timeoutMs = 10_000): Promise<T> {
    const res = await fetch(`https://api.telegram.org/bot${this.token}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const j = (await res.json()) as { ok: boolean; result?: T; description?: string };
    if (!j.ok) throw new Error(`telegram ${method}: ${j.description ?? res.status}`);
    return j.result as T;
  }

  async init(): Promise<void> {
    if (!this.enabled) return;
    const me = await this.call<{ username: string }>("getMe", {});
    this.username = me.username;
  }

  startLink(code: string): string | null {
    return this.username ? `https://t.me/${this.username}?start=${code}` : null;
  }

  async send(chatId: number | string, text: string, buttons: { text: string; url: string }[] = []): Promise<{ ok: boolean; detail: string }> {
    if (!this.enabled) return { ok: false, detail: "Telegram is not configured" };
    try {
      await this.call("sendMessage", {
        chat_id: chatId,
        text: text.slice(0, 4000),
        link_preview_options: { is_disabled: true },
        reply_markup: buttons.length ? { inline_keyboard: buttons.map((b) => [b]) } : undefined,
      });
      return { ok: true, detail: "sent" };
    } catch (e) {
      return { ok: false, detail: e instanceof Error ? e.message : String(e) };
    }
  }

  /** Long-polls updates and hands each text message to `onMessage` until stop(). */
  async poll(onMessage: (m: TgMessage) => Promise<void>): Promise<void> {
    if (!this.enabled) return;
    while (!this.stopped) {
      try {
        const ups = await this.call<{ update_id: number; message?: TgMessage }[]>(
          "getUpdates",
          { offset: this.offset, timeout: 25, allowed_updates: ["message"] },
          35_000,
        );
        for (const u of ups) {
          this.offset = u.update_id + 1;
          if (u.message?.text) await onMessage(u.message).catch((e) => console.error("[telegram] handler", e));
        }
      } catch (e) {
        console.error("[telegram] poll", e instanceof Error ? e.message : e);
        await new Promise((r) => setTimeout(r, 5_000));
      }
    }
  }

  stop(): void {
    this.stopped = true;
  }
}
