// The settlement keeper: decides which series need a freeze mark or a
// settlement and posts the lending oracle's price with the settler key. The
// planner is pure; the runner reads chain and oracle and sends.
import type { Address, Instruction, KeyPairSigner, Signature } from "@solana/kit";
import {
  findAssociatedTokenPda,
  getCreateAssociatedTokenIdempotentInstruction,
  TOKEN_PROGRAM_ADDRESS,
} from "@solana-program/token";

import type { Policy, Series } from "./codec";
import {
  getClaimInstruction,
  getExpireInstruction,
  getMarkFreezeInstruction,
  getSettleSeriesInstruction,
} from "./instructions";
import { policyPayout } from "./payout";
import { fetchPool, listPolicies, listSeries, type WithAddress } from "./read";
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

export type PriceAction =
  | { kind: "freeze"; series: Address; stock: string; price: bigint; source: string }
  | { kind: "settle"; series: Address; stock: string; price: bigint; source: string }
  | { kind: "wait"; series: Address; stock: string; reason: string };

export type KeeperAction =
  | PriceAction
  | { kind: "claim"; series: Address; stock: string; policy: Address; amount: bigint }
  | { kind: "expire"; series: Address; stock: string; policy: Address };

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
): PriceAction[] {
  const out: PriceAction[] = [];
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

export interface PolicyAction {
  policy: Address;
  buyer: Address;
  /** Pay the policy into its buyer's USDC account first. */
  claim: bigint | null;
  /** Then close it (rent to the buyer), releasing its reserve. */
  expire: true;
}

/**
 * For a settled or void series: claim every unpaid winner (refund on void) and
 * expire every policy, so the pool's reserve is released and it unlocks.
 */
export function planPolicyActions(
  series: Series,
  policies: readonly WithAddress<Policy>[],
): PolicyAction[] {
  if (series.status !== "settled" && series.status !== "void") return [];
  return policies.map((p) => {
    const owed = p.claimed ? 0n : policyPayout(p, series);
    return { policy: p.address, buyer: p.buyer, claim: owed > 0n ? owed : null, expire: true };
  });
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
  const results: KeeperResult[] = [];
  if (!due.length) {
    results.push(...(await resolvePolicies(input, series)));
    return results;
  }
  const prices = await input.readPrices([...new Set(due.map((s) => s.stock))]);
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

/** Claim and expire the policies of settled or void series that still hold reserves. */
async function resolvePolicies(
  input: { clients: Clients; settler: KeyPairSigner; pool: Address },
  series: readonly WithAddress<Series>[],
): Promise<KeeperResult[]> {
  const open = series.filter(
    (s) => (s.status === "settled" || s.status === "void") && s.locked > 0n,
  );
  if (!open.length) return [];
  const pool = await fetchPool(input.clients.rpc, input.pool);
  if (!pool) return [];
  const results: KeeperResult[] = [];
  for (const s of open) {
    const policies = await listPolicies(input.clients.rpc, input.pool, { series: s.address });
    for (const a of planPolicyActions(s, policies)) {
      const ixs: Instruction[] = [];
      if (a.claim !== null) {
        const [ata] = await findAssociatedTokenPda({
          owner: a.buyer,
          mint: pool.usdcMint,
          tokenProgram: TOKEN_PROGRAM_ADDRESS,
        });
        ixs.push(
          getCreateAssociatedTokenIdempotentInstruction({
            payer: input.settler,
            ata,
            owner: a.buyer,
            mint: pool.usdcMint,
          }),
          await getClaimInstruction({
            claimer: input.settler.address,
            pool: input.pool,
            series: s.address,
            policy: a.policy,
            usdcMint: pool.usdcMint,
            destination: ata,
          }),
        );
      }
      ixs.push(
        getExpireInstruction({
          pool: input.pool,
          series: s.address,
          policy: a.policy,
          buyer: a.buyer,
        }),
      );
      const action: KeeperAction =
        a.claim !== null
          ? { kind: "claim", series: s.address, stock: s.stock, policy: a.policy, amount: a.claim }
          : { kind: "expire", series: s.address, stock: s.stock, policy: a.policy };
      try {
        results.push({
          action,
          signature: await sendInstructions(input.clients, input.settler, ixs),
        });
      } catch (e) {
        results.push({ action, error: String((e as Error)?.message ?? e) });
      }
    }
  }
  return results;
}
