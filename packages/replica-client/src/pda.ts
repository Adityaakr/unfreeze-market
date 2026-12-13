import { getAddressEncoder, getProgramDerivedAddress, type Address } from "@solana/kit";

import { REPLICA_LENDING_PROGRAM_ADDRESS } from "./constants";

const enc = getAddressEncoder();
const te = new TextEncoder();

async function pda(
  seeds: (string | Address | Uint8Array)[],
  program = REPLICA_LENDING_PROGRAM_ADDRESS,
) {
  const [a] = await getProgramDerivedAddress({
    programAddress: program,
    seeds: seeds.map((s) =>
      s instanceof Uint8Array ? s : s.length >= 32 ? enc.encode(s as Address) : te.encode(s),
    ),
  });
  return a;
}

export const findMarketPda = (admin: Address, id: number) =>
  pda(["market", admin, Uint8Array.of(id)]);
export const findLiquidityVaultPda = (market: Address) => pda(["liquidity", market]);
export const findFeedPda = (market: Address, mint: Address) => pda(["feed", market, mint]);
export const findCollateralVaultPda = (market: Address, mint: Address) =>
  pda(["collateral", market, mint]);
export const findObligationPda = (market: Address, owner: Address, seed = 0) =>
  pda(["obligation", market, owner, Uint8Array.of(seed)]);
