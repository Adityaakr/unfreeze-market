// Seed devnet replica positions that mirror real mainnet stock-backed loans recorded by the
// recorder: same collateral stock, same market's risk parameters, same health at the oracle,
// amounts scaled down. Near-liquidation loans are included. A loan above max LTV (as real loans
// get after a price fall) is borrowed with the reserve's LTV lifted to its liquidation threshold
// and restored in the same transaction, so the market's parameters never change outside it.
//   REPLICA_ENV_FILE=... pnpm --filter @unfreeze/replica-client devnet:seed [--per-market 6] [--max-debt 15000]
import {
  createKeyPairSignerFromPrivateKeyBytes,
  type Address,
  type Instruction,
} from "@solana/kit";
import { randomBytes } from "node:crypto";
import { TOKEN_2022_PROGRAM_ADDRESS } from "@solana-program/token-2022";
import { getMintToCheckedInstruction } from "@solana-program/token-2022";
import { appendFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

import {
  ata,
  createAtaIx,
  fetchFeeds,
  fetchMarket,
  findObligationPda,
  getSetReserveInstruction,
  openPositionInstructions,
} from "../src";
import type { ReplicaMarket, ReplicaPosition } from "../src/deployment";
import { sendInstructions } from "../src/server";
import {
  adminSigner,
  clients,
  explorer,
  keeperSigner,
  readDeployment,
  recordedLoans,
  writeDeployment,
  type RecordedLoan,
} from "./env";

const arg = (k: string, d: number) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? Number(process.argv[i + 1]) : d;
};
const PER_MARKET = arg("--per-market", 6);
const MAX_DEBT = arg("--max-debt", 15_000);
/** Seed owners' keys live outside the repo (only needed to act for them later). */
const OWNERS_FILE =
  process.env.REPLICA_SEED_OWNERS ??
  `${process.env.HOME}/.config/unfreeze/replica-seed-owners.jsonl`;

function healthOf(l: RecordedLoan): number | null {
  if (l.protocol === "jupiter") return l.extra?.health ? Number(l.extra.health) : null;
  const d = Number(l.bf_adjusted_debt_usd ?? l.debt_value_usd);
  return d > 0 ? Number(l.liquidation_borrow_usd) / d : null;
}

const valueOf = (l: RecordedLoan) =>
  Number(l.collateral[0]?.market_value_usd ?? l.collateral[0]?.valueUsd ?? l.deposited_value_usd);

/** Pick loans to copy: per stock, the closest to liquidation (but alive) and one healthy one. */
function pick(loans: RecordedLoan[], dm: ReplicaMarket): RecordedLoan[] {
  const syms = new Set(dm.reserves.map((r) => r.symbol));
  const mainnet = new Set(dm.reserves.map((r) => r.mainnetReserve));
  const ok = loans.filter(
    (l) =>
      l.protocol === dm.protocol &&
      (dm.protocol === "kamino" ? l.market === dm.mirrors.market : mainnet.has(l.market)) &&
      l.collateral.length === 1 &&
      syms.has(l.collateral[0]!.symbol) &&
      l.debt.length === 1 &&
      /USD/.test(l.debt[0]!.symbol) &&
      Number(l.debt_value_usd) > 50,
  );
  const out: RecordedLoan[] = [];
  const bySym = new Map<string, RecordedLoan[]>();
  for (const l of ok)
    bySym.set(l.collateral[0]!.symbol, [...(bySym.get(l.collateral[0]!.symbol) ?? []), l]);
  for (const [, ls] of bySym) {
    const alive = ls
      .filter((l) => (healthOf(l) ?? 0) >= 1.01)
      .sort((a, b) => healthOf(a)! - healthOf(b)!);
    if (alive[0]) out.push(alive[0]);
  }
  // Then the largest healthy loans to fill the quota.
  const rest = ok
    .filter((l) => !out.includes(l) && (healthOf(l) ?? 0) > 1.2)
    .sort((a, b) => Number(b.debt_value_usd) - Number(a.debt_value_usd));
  while (out.length < PER_MARKET && rest.length) out.push(rest.shift()!);
  return out.slice(0, PER_MARKET);
}

async function main() {
  const c = clients();
  const admin = await adminSigner();
  const keeper = await keeperSigner();
  const d = readDeployment();
  const loans = await recordedLoans();
  if (!existsSync(dirname(OWNERS_FILE))) mkdirSync(dirname(OWNERS_FILE), { recursive: true });
  const already = new Set(d.positions.map((p) => p.mirrors.account));

  for (const dm of d.markets) {
    const m = (await fetchMarket(c.rpc, dm.address as Address))!;
    const feeds = await fetchFeeds(c.rpc, m);
    for (const l of pick(loans, dm)) {
      if (already.has(l.account)) continue;
      const sym = l.collateral[0]!.symbol;
      const r = m.reserves.find((x) => x.symbol === sym)!;
      const h = healthOf(l)!;
      const debtUsd = Number(l.debt_value_usd);
      const scale = Math.min(1, MAX_DEBT / debtUsd);
      const price = Number(feeds.get(r.mint)!.price) / 1e8;
      const collateralUsd = valueOf(l) * scale;
      const raw = BigInt(Math.floor((collateralUsd / price) * 10 ** r.decimals));
      // Debt that gives the real loan's health under the replica's threshold and oracle.
      const liqUsd = (Number(raw) / 10 ** r.decimals) * price * (r.liqThresholdBps / 10_000);
      const borrow = BigInt(Math.floor((liqUsd / h) * 1e6));
      const ownerSeed = randomBytes(32);
      const owner = await createKeyPairSignerFromPrivateKeyBytes(ownerSeed);
      const { instructions, obligation } = await openPositionInstructions({
        owner: owner.address,
        market: m,
        slot: r.slot,
        collateralRaw: raw,
        borrow,
        obligationExists: false,
      });
      // Admin pays rent and fees; the keeper mints the collateral to the owner first.
      const lift =
        r.ltvBps < r.liqThresholdBps &&
        borrow * 10_000n > BigInt(Math.floor(collateralUsd * 1e6)) * BigInt(r.ltvBps);
      const params = (ltvBps: number) => ({
        ltvBps,
        liqThresholdBps: r.liqThresholdBps,
        liqBonusBps: r.liqBonusBps,
      });
      const ixs: Instruction[] = [
        await createAtaIx(admin, owner.address, r.mint, TOKEN_2022_PROGRAM_ADDRESS),
        getMintToCheckedInstruction({
          mint: r.mint,
          token: await ata(owner.address, r.mint, TOKEN_2022_PROGRAM_ADDRESS),
          mintAuthority: keeper,
          amount: raw,
          decimals: r.decimals,
        }),
        await createAtaIx(admin, owner.address, m.quoteMint, m.quoteTokenProgram),
        ...(lift
          ? [
              getSetReserveInstruction({
                admin: admin.address,
                market: m.address,
                slot: r.slot,
                params: params(r.liqThresholdBps),
              }),
            ]
          : []),
        // Skip the owner-paid ATA creations from openPositionInstructions (done above, paid by admin).
        ...instructions.slice(2).map((ix) => withPayer(ix, owner.address, admin.address)),
        ...(lift
          ? [
              getSetReserveInstruction({
                admin: admin.address,
                market: m.address,
                slot: r.slot,
                params: params(r.ltvBps),
              }),
            ]
          : []),
      ];
      try {
        const sig = await sendInstructions(c, admin, ixs, [owner, keeper]);
        const pos: ReplicaPosition = {
          label: `${sym} on ${dm.protocol === "kamino" ? "Kamino" : "Jupiter Lend"}, health ${h.toFixed(3)}`,
          owner: owner.address,
          obligation: await findObligationPda(m.address, owner.address, 0),
          market: dm.address,
          mirrors: {
            protocol: dm.protocol,
            market: l.market,
            account: l.account,
            healthAtSeed: h.toFixed(4),
            debtUsd: debtUsd.toFixed(2),
            scale: scale.toFixed(6),
          },
        };
        d.positions.push(pos);
        writeDeployment(d);
        appendFileSync(
          OWNERS_FILE,
          JSON.stringify({ owner: owner.address, obligation, seed: Array.from(ownerSeed) }) + "\n",
        );
        console.log(
          `${pos.label}: ${owner.address} debt ${(Number(borrow) / 1e6).toFixed(2)} (x${scale.toFixed(4)} of ${l.account}) ${explorer(sig)}`,
        );
      } catch (e) {
        console.log(
          `skip ${l.account} (${sym}, h ${h.toFixed(3)}): ${e instanceof Error ? e.message.slice(0, 400) : e}`,
        );
      }
    }
  }
}

/** init_obligation's payer is the first account; let the admin pay rent instead of the empty seed owner. */
function withPayer(ix: Instruction, owner: Address, payer: Address): Instruction {
  if (!ix.accounts?.length) return ix;
  const first = ix.accounts[0]!;
  const second = ix.accounts[1];
  // init_obligation: [payer, owner, ...] with payer == owner from the builder.
  if (first.address === owner && second?.address === owner)
    return { ...ix, accounts: [{ ...first, address: payer }, ...ix.accounts.slice(1)] };
  return ix;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
