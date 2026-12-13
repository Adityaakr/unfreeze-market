import { afterEach, describe, expect, it, vi } from "vitest";
import { Telegram } from "../src/telegram";

afterEach(() => vi.unstubAllGlobals());

function stub(responses: Record<string, unknown[]>) {
  const calls: { method: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal("fetch", async (url: string, init: { body: string }) => {
    const method = url.split("/").pop()!;
    calls.push({ method, body: JSON.parse(init.body) });
    const q = responses[method] ?? [{ ok: true, result: true }];
    const r = q.length > 1 ? q.shift() : q[0];
    return { status: 200, json: async () => r } as Response;
  });
  return calls;
}

describe("Telegram", () => {
  it("is off without a token", async () => {
    const tg = new Telegram("");
    expect(tg.enabled).toBe(false);
    expect(await tg.send(1, "x")).toEqual({ ok: false, detail: "Telegram is not configured" });
  });

  it("builds the start link and sends with Blink buttons", async () => {
    const calls = stub({ getMe: [{ ok: true, result: { username: "unfreeze_bot" } }] });
    const tg = new Telegram("123:abc");
    await tg.init();
    expect(tg.startLink("ab12")).toBe("https://t.me/unfreeze_bot?start=ab12");
    expect(await tg.send(42, "Alert", [{ text: "Sign the fix (Blink)", url: "https://dial.to/x" }])).toEqual({ ok: true, detail: "sent" });
    const s = calls.find((c) => c.method === "sendMessage")!;
    expect(s.body).toMatchObject({ chat_id: 42, text: "Alert", reply_markup: { inline_keyboard: [[{ text: "Sign the fix (Blink)", url: "https://dial.to/x" }]] } });
  });

  it("long-polls, hands text messages over and advances the offset", async () => {
    const calls = stub({
      getUpdates: [
        { ok: true, result: [{ update_id: 7, message: { chat: { id: 5 }, text: "/start abc" } }, { update_id: 8, message: { chat: { id: 5 } } }] },
        { ok: true, result: [] },
      ],
    });
    const tg = new Telegram("123:abc");
    const seen: string[] = [];
    const p = tg.poll(async (m) => {
      seen.push(m.text!);
      tg.stop();
    });
    await p;
    expect(seen).toEqual(["/start abc"]);
    expect(calls[0]!.body.offset).toBe(0);
  });

  it("reports a refused send", async () => {
    stub({ sendMessage: [{ ok: false, description: "Forbidden: bot was blocked by the user" }] });
    const r = await new Telegram("123:abc").send(1, "x");
    expect(r.ok).toBe(false);
    expect(r.detail).toContain("blocked");
  });
});
