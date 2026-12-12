import {
  fetchEncodedAccount,
  getBase58Decoder,
  getBase64Encoder,
  type Address,
  type Base58EncodedBytes,
  type Rpc,
  type SolanaRpcApi,
} from "@solana/kit";
import {
  fetchMaybeToken,
  findAssociatedTokenPda,
  TOKEN_PROGRAM_ADDRESS,
} from "@solana-program/token";

import {
  accountDiscriminator,
  decodePolicy,
  decodePool,
  decodePosition,
  decodeSeries,
  type AccountName,
  type Policy,
  type Pool,
  type Series,
  type UnderwriterPosition,
} from "./codec";
import { GAP_COVER_PROGRAM_ADDRESS } from "./constants";
import { findPositionPda } from "./pda";

export type CoverRpc = Rpc<SolanaRpcApi>;
export type WithAddress<T> = T & { address: Address };

async function fetchDecoded<T>(
  rpc: CoverRpc,
  address: Address,
  decode: (d: Uint8Array) => T,
): Promise<WithAddress<T> | null> {
  const a = await fetchEncodedAccount(rpc, address);
  if (!a.exists) return null;
  if (a.programAddress !== GAP_COVER_PROGRAM_ADDRESS)
    throw new Error(`${address} is not owned by gap_cover`);
  return { ...decode(Uint8Array.from(a.data)), address };
}

export const fetchPool = (rpc: CoverRpc, address: Address) =>
  fetchDecoded<Pool>(rpc, address, decodePool);
export const fetchSeries = (rpc: CoverRpc, address: Address) =>
  fetchDecoded<Series>(rpc, address, decodeSeries);
export const fetchPolicy = (rpc: CoverRpc, address: Address) =>
  fetchDecoded<Policy>(rpc, address, decodePolicy);
export const fetchPosition = async (rpc: CoverRpc, pool: Address, owner: Address) =>
  fetchDecoded<UnderwriterPosition>(rpc, await findPositionPda(pool, owner), decodePosition);

/** Byte offsets (after the 8-byte discriminator) used for memcmp filters. */
const OFFSET = {
  seriesPool: 8n,
  policyPool: 8n,
  policySeries: 40n,
  policyBuyer: 72n,
};

async function scan<T>(
  rpc: CoverRpc,
  name: AccountName,
  decode: (d: Uint8Array) => T,
  filters: { offset: bigint; address: Address }[],
): Promise<WithAddress<T>[]> {
  const b58 = getBase58Decoder();
  const res = await rpc
    .getProgramAccounts(GAP_COVER_PROGRAM_ADDRESS, {
      encoding: "base64",
      filters: [
        {
          memcmp: {
            offset: 0n,
            bytes: b58.decode(accountDiscriminator(name)) as Base58EncodedBytes,
            encoding: "base58",
          },
        },
        ...filters.map((f) => ({
          memcmp: {
            offset: f.offset,
            bytes: f.address as unknown as Base58EncodedBytes,
            encoding: "base58" as const,
          },
        })),
      ],
    })
    .send();
  const b64 = getBase64Encoder();
  return res.map((r) => ({
    ...decode(Uint8Array.from(b64.encode(r.account.data[0]))),
    address: r.pubkey,
  }));
}

/** Every series of a pool, newest freeze first. */
export async function listSeries(rpc: CoverRpc, pool: Address): Promise<WithAddress<Series>[]> {
  const all = await scan(rpc, "Series", decodeSeries, [
    { offset: OFFSET.seriesPool, address: pool },
  ]);
  return all.sort((a, b) => Number(b.freezeTs - a.freezeTs));
}

/** Policies of a pool, optionally only one buyer's or one series'. */
export async function listPolicies(
  rpc: CoverRpc,
  pool: Address,
  by: { buyer?: Address; series?: Address } = {},
): Promise<WithAddress<Policy>[]> {
  const f = [{ offset: OFFSET.policyPool, address: pool }];
  if (by.series) f.push({ offset: OFFSET.policySeries, address: by.series });
  if (by.buyer) f.push({ offset: OFFSET.policyBuyer, address: by.buyer });
  const all = await scan(rpc, "Policy", decodePolicy, f);
  return all.sort((a, b) => Number(b.boughtAt - a.boughtAt));
}

/** USDC balance of an owner's associated token account (0 if it does not exist). */
export async function fetchUsdcBalance(
  rpc: CoverRpc,
  usdcMint: Address,
  owner: Address,
): Promise<{ ata: Address; amount: bigint }> {
  const [ata] = await findAssociatedTokenPda({
    owner,
    mint: usdcMint,
    tokenProgram: TOKEN_PROGRAM_ADDRESS,
  });
  const t = await fetchMaybeToken(rpc, ata);
  return { ata, amount: t.exists ? t.data.amount : 0n };
}

/** Capital not reserved by open policies, and how much more cover one stock can still take. */
export function capacity(
  pool: Pool,
  stock: string,
): { freeCapital: bigint; stockRoom: bigint; maxNewPayout: bigint } {
  const freeCapital = pool.capital > pool.locked ? pool.capital - pool.locked : 0n;
  const cap = pool.caps.find((c) => c.stock === stock.toUpperCase());
  const stockRoom = cap ? (cap.cap > cap.exposure ? cap.cap - cap.exposure : 0n) : 0n;
  return {
    freeCapital,
    stockRoom,
    maxNewPayout: freeCapital < stockRoom ? freeCapital : stockRoom,
  };
}
