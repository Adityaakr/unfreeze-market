import { getAddressEncoder, getProgramDerivedAddress, type Address } from "@solana/kit";

import { encodeStock, i64Encoder, u64Encoder } from "./codec";
import { GAP_COVER_PROGRAM_ADDRESS } from "./constants";

const addr = getAddressEncoder();
const utf8 = (s: string) => new TextEncoder().encode(s);

async function pda(seeds: Uint8Array[], program: Address): Promise<Address> {
  const [a] = await getProgramDerivedAddress({ programAddress: program, seeds });
  return a;
}

export const findPoolPda = (usdcMint: Address, program = GAP_COVER_PROGRAM_ADDRESS) =>
  pda([utf8("pool"), Uint8Array.from(addr.encode(usdcMint))], program);

export const findVaultPda = (pool: Address, program = GAP_COVER_PROGRAM_ADDRESS) =>
  pda([utf8("vault"), Uint8Array.from(addr.encode(pool))], program);

export const findSeriesPda = (
  pool: Address,
  stock: string,
  freezeTs: bigint,
  program = GAP_COVER_PROGRAM_ADDRESS,
) =>
  pda(
    [
      utf8("series"),
      Uint8Array.from(addr.encode(pool)),
      encodeStock(stock),
      Uint8Array.from(i64Encoder.encode(freezeTs)),
    ],
    program,
  );

export const findPolicyPda = (
  series: Address,
  buyer: Address,
  nonce: bigint,
  program = GAP_COVER_PROGRAM_ADDRESS,
) =>
  pda(
    [
      utf8("policy"),
      Uint8Array.from(addr.encode(series)),
      Uint8Array.from(addr.encode(buyer)),
      Uint8Array.from(u64Encoder.encode(nonce)),
    ],
    program,
  );

export const findPositionPda = (
  pool: Address,
  owner: Address,
  program = GAP_COVER_PROGRAM_ADDRESS,
) =>
  pda(
    [utf8("position"), Uint8Array.from(addr.encode(pool)), Uint8Array.from(addr.encode(owner))],
    program,
  );

const BPF_LOADER_UPGRADEABLE = "BPFLoaderUpgradeab1e11111111111111111111111" as Address;

/** The program's ProgramData account (holds the upgrade authority init_pool checks). */
export const findProgramDataPda = (program = GAP_COVER_PROGRAM_ADDRESS) =>
  pda([Uint8Array.from(addr.encode(program))], BPF_LOADER_UPGRADEABLE);
