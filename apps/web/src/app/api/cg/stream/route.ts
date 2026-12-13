import { CG_ASSETS, findAsset } from "@/lib/cg/assets";
import { loadPools } from "@/lib/cg/asset-data";
import { hub, restSnapshot, type LiveEvent } from "@/lib/cg/stream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const SESSION_MS = 50_000;
const POLL_MS = 15_000;
/** Cloudflare build: one REST snapshot per connection, then the browser reconnects after this. */
const CF_RETRY_MS = 30_000;

/**
 * GET /api/cg/stream?assets=TSLAx,NVDAx → text/event-stream of `trade`, `price` and `status`
 * events from CoinGecko (WebSocket when live, cached REST otherwise). Sessions end after ~50 s and
 * the browser's EventSource reconnects on its own. Never carries the API key.
 *
 * On the Cloudflare build (Workers free plan: 10 ms CPU per request, no process that outlives a
 * request) there is no WebSocket hub: each connection gets one cached REST snapshot and closes,
 * and `retry` brings the browser back in 30 s.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const wanted = (url.searchParams.get("assets") ?? "")
    .split(",")
    .map((s) => findAsset(s))
    .filter((a): a is NonNullable<typeof a> => a !== null);
  const assets = (wanted.length ? wanted : CG_ASSETS).slice(0, 13);
  const mints = [...new Set(assets.map((a) => a.mint))];

  const poolLists = await Promise.all(assets.map((a) => loadPools(a)));
  const pools = new Map<string, string>();
  assets.forEach((a, i) => {
    for (const p of (poolLists[i] ?? [])
      .filter((x) => x.baseMint === a.mint && (x.reserveUsd ?? 0) >= 25_000)
      .slice(0, 3))
      pools.set(p.address, a.mint);
  });

  const enc = new TextEncoder();
  if (process.env.NEXT_PUBLIC_UNFREEZE_HOST === "cloudflare") {
    const events = await restSnapshot(mints).catch(() => [] as LiveEvent[]);
    const body =
      `retry: ${CF_RETRY_MS}\n\n` +
      `event: status\ndata: ${JSON.stringify({ type: "status", source: "rest" })}\n\n` +
      events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join("");
    return new Response(enc.encode(body), {
      headers: {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-transform",
      },
    });
  }
  let unsubscribe: (() => void) | null = null;
  let timers: ReturnType<typeof setInterval>[] = [];
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const seen = new Set<string>();
      const write = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(enc.encode(chunk));
        } catch {
          closed = true;
        }
      };
      const send = (e: LiveEvent) => {
        if (e.type === "trade") {
          if (seen.has(e.tx)) return;
          seen.add(e.tx);
          if (seen.size > 2000) seen.clear();
        }
        write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
      };
      const finish = () => {
        if (closed) return;
        closed = true;
        unsubscribe?.();
        for (const t of timers) clearInterval(t);
        timers = [];
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      };

      write(`retry: 3000\n\n`);
      const h = hub();
      unsubscribe = h.add({ mints: new Set(mints), pools, send });
      send({ type: "status", source: h.isLive ? "ws" : "rest" });
      for (const e of await restSnapshot(mints)) send(e);

      timers.push(
        setInterval(async () => {
          if (hub().isLive) return;
          for (const e of await restSnapshot(mints)) send(e);
        }, POLL_MS),
      );
      timers.push(setInterval(() => write(`: keepalive\n\n`), 15_000));
      const end = setTimeout(finish, SESSION_MS);
      req.signal.addEventListener("abort", () => {
        clearTimeout(end);
        finish();
      });
    },
    cancel() {
      unsubscribe?.();
      for (const t of timers) clearInterval(t);
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  });
}
