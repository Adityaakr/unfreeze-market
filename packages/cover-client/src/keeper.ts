// The settlement keeper: decides which series need a freeze mark or a
// settlement and posts the lending oracle's price with the settler key. The
// planner is pure; the runner reads chain and oracle and sends.
import type { Address, KeyPairSigner, Signature } from "@solana/kit";

import type { Series } from "./codec";
import { getMarkFreezeInstruction, getSettleSeriesInstruction } from "./instructions";
import { listSeries, type WithAddress } from "./read";
import { sendInstructions, type Clients } from "./server";

export interface OraclePrice {
  /** USD per share, 6 decimals. */
  price: bigint;
  /** Unix seconds the oracle last published (refresh time, even if the price is held). */
  publishedAt: number | null;
  /** Unix seconds the price last changed, when known. */
  lastChangeAt: number | null;
  source: string;
}

export type KeeperAction =
  | { kind: "freeze"; series: Address; stock: string; price: bigint; source: string }
  | { kind: "settle"; series: Address; stock: string; price: bigint; source: string }
  | { kind: "wait"; series: Address; stock: string; reason: string };

/**
 * - open series past their freeze time: mark the freeze with the oracle's price
 *   (held since the freeze, so this is the reference close);
 * - frozen series past their settlement time: settle once the oracle has
 *   published at or after the open; until then wait.
 */
export function planKeeperActions(
  series: readonly WithAddress<Series>[],
  prices: ReadonlyMap<string, OraclePrice | null>,
  nowSec: number,
): KeeperAction[] {
  const out: KeeperAction[] = [];
  for (const s of series) {
    const due =
      (s.status === "open" && nowSec >= Number(s.freezeTs)) ||
      (s.status === "frozen" && nowSec >= Number(s.settleTs));
    if (!due) continue;
    const p = prices.get(s.stock);
    if (!p || p.price <= 0n) {
      out.push({ kind: "wait", series: s.address, stock: s.stock, reason: "no oracle price" });
      continue;
    }
    if (s.status === "open") {
      // Opened late, after the freeze: only valid while the market is still closed.
      if (nowSec >= Number(s.settleTs)) {
        out.push({
          kind: "wait",
          series: s.address,
          stock: s.stock,
          reason: "freeze never recorded and the market has reopened",
        });
      } else {
        out.push({
          kind: "freeze",
          series: s.address,
          stock: s.stock,
          price: p.price,
          source: p.source,
        });
      }
      continue;
    }
    if (p.publishedAt === null || p.publishedAt < Number(s.settleTs)) {
      out.push({
        kind: "wait",
        series: s.address,
        stock: s.stock,
        reason: "oracle has not published since the open",
      });
      continue;
    }
    out.push({
      kind: "settle",
      series: s.address,
      stock: s.stock,
      price: p.price,
      source: p.source,
    });
  }
  return out;
}

export interface KeeperResult {
  action: KeeperAction;
  signature?: Signature;
  error?: string;
}

/** One pass: read series and prices, act, report. Never throws for one bad series. */
export async function runKeeperOnce(input: {
  clients: Clients;
  settler: KeyPairSigner;
  pool: Address;
  readPrices: (stocks: string[]) => Promise<Map<string, OraclePrice | null>>;
  nowSec?: number;
}): Promise<KeeperResult[]> {
  const now = input.nowSec ?? Math.floor(Date.now() / 1000);
  const series = await listSeries(input.clients.rpc, input.pool);
  const due = series.filter(
    (s) =>
      (s.status === "open" && now >= Number(s.freezeTs)) ||
      (s.status === "frozen" && now >= Number(s.settleTs)),
  );
  if (!due.length) return [];
  const prices = await input.readPrices([...new Set(due.map((s) => s.stock))]);
  const results: KeeperResult[] = [];
  for (const action of planKeeperActions(due, prices, now)) {
    if (action.kind === "wait") {
      results.push({ action });
      continue;
    }
    const args = { settler: input.settler.address, pool: input.pool, series: action.series };
    const ix =
      action.kind === "freeze"
        ? getMarkFreezeInstruction({ ...args, referenceClose: action.price })
        : getSettleSeriesInstruction({ ...args, settlementPrice: action.price });
    try {
      results.push({
        action,
        signature: await sendInstructions(input.clients, input.settler, [ix]),
      });
    } catch (e) {
      results.push({ action, error: String((e as Error)?.message ?? e) });
    }
  }
  return results;
}
