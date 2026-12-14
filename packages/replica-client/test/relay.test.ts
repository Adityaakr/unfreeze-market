// The relay ticket survives what wallets do to a transaction before signing (ComputeBudget and
// Lighthouse instructions, a fresh blockhash) and breaks on anything else.
import {
  AccountRole,
  address,
  appendTransactionMessageInstructions,
  compileTransaction,
  compressTransactionMessageUsingAddressLookupTables,
  createTransactionMessage,
  generateKeyPairSigner,
  getBase64EncodedWireTransaction,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransaction,
  type Address,
  type Blockhash,
  type Instruction,
  type KeyPairSigner,
} from "@solana/kit";
import { beforeAll, describe, expect, it } from "vitest";

import { REPLICA_LENDING_PROGRAM_ADDRESS } from "../src";
import {
  COMPUTE_BUDGET_PROGRAM,
  LIGHTHOUSE_PROGRAM,
  RelayRejection,
  TICKET_TTL_MS,
  checkTicket,
  issueTicket,
  transactionIntent,
} from "../src/relay";

const KEY = new Uint8Array(32).fill(7);
const BH1 = "EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N" as Blockhash;
const BH2 = "4vJ9JU1bJJE96FWSJKvHsmmFADCg4gpZQff4P3bkLKi" as Blockhash;
const VAULT = address("96S5S9dyyZa6moDTeZJz5FTgNmUChN7SVF86fMLf45rS");
const FEED = address("46c5Acpf2vRue1Je5Xm2qyKwAt254TcPSmejch4XKBVw");
const OTHER = address("3YkbWehbZ5EXTu9LQFpEByCAW4uw89SoYoo93XBBke9G");
const SYSTEM = address("11111111111111111111111111111111");

let owner: KeyPairSigner;
let attacker: KeyPairSigner;
beforeAll(async () => {
  owner = await generateKeyPairSigner();
  attacker = await generateKeyPairSigner();
});

const lendIx = (
  o: Address,
  data = [1, 2, 3, 4],
  vaultRole = AccountRole.WRITABLE,
): Instruction => ({
  programAddress: REPLICA_LENDING_PROGRAM_ADDRESS,
  accounts: [
    { address: o, role: AccountRole.WRITABLE_SIGNER },
    { address: VAULT, role: vaultRole },
    { address: FEED, role: AccountRole.READONLY },
  ],
  data: Uint8Array.from(data),
});
const u32 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
const cuLimit: Instruction = {
  programAddress: address(COMPUTE_BUDGET_PROGRAM),
  data: Uint8Array.from([2, ...u32(400_000)]),
};
const cuPrice: Instruction = {
  programAddress: address(COMPUTE_BUDGET_PROGRAM),
  data: Uint8Array.from([3, ...u32(1000), 0, 0, 0, 0]),
};
const guard: Instruction = {
  programAddress: address(LIGHTHOUSE_PROGRAM),
  accounts: [{ address: VAULT, role: AccountRole.READONLY }],
  data: Uint8Array.from([9, 9]),
};
const transfer = (from: Address, to: Address): Instruction => ({
  programAddress: SYSTEM,
  accounts: [
    { address: from, role: AccountRole.WRITABLE_SIGNER },
    { address: to, role: AccountRole.WRITABLE },
  ],
  data: Uint8Array.from([2, 0, 0, 0, 64, 66, 15, 0, 0, 0, 0, 0]),
});

function message(feePayer: Address, ixs: Instruction[], blockhash = BH1) {
  return pipe(
    createTransactionMessage({ version: "legacy" }),
    (m) => setTransactionMessageFeePayer(feePayer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash({ blockhash, lastValidBlockHeight: 1n }, m),
    (m) => appendTransactionMessageInstructions(ixs, m),
  );
}
const unsigned = (feePayer: Address, ixs: Instruction[], blockhash = BH1) =>
  getBase64EncodedWireTransaction(compileTransaction(message(feePayer, ixs, blockhash)));
const signed = async (
  signers: KeyPairSigner[],
  feePayer: Address,
  ixs: Instruction[],
  blockhash = BH1,
) =>
  getBase64EncodedWireTransaction(
    await signTransaction(
      signers.map((s) => s.keyPair),
      compileTransaction(message(feePayer, ixs, blockhash)),
    ),
  );

describe("relay ticket", () => {
  it("accepts the transaction as built, signed by the wallet", async () => {
    const ixs = [lendIx(owner.address)];
    const ticket = issueTicket(KEY, unsigned(owner.address, ixs));
    const intent = checkTicket(KEY, ticket, await signed([owner], owner.address, ixs));
    expect(intent.signed).toBe(true);
    expect(intent.feePayer).toBe(owner.address);
    expect(intent.programs).toEqual([REPLICA_LENDING_PROGRAM_ADDRESS]);
  });

  it("accepts ComputeBudget instructions a wallet adds (priority fee, unit limit)", async () => {
    const ixs = [lendIx(owner.address)];
    const ticket = issueTicket(KEY, unsigned(owner.address, ixs));
    const tx = await signed([owner], owner.address, [cuLimit, cuPrice, ...ixs]);
    expect(checkTicket(KEY, ticket, tx).programs).toEqual([
      COMPUTE_BUDGET_PROGRAM,
      COMPUTE_BUDGET_PROGRAM,
      REPLICA_LENDING_PROGRAM_ADDRESS,
    ]);
  });

  it("accepts Lighthouse guard instructions and a refreshed blockhash", async () => {
    const ixs = [lendIx(owner.address)];
    const ticket = issueTicket(KEY, unsigned(owner.address, ixs));
    const tx = await signed([owner], owner.address, [cuPrice, ...ixs, guard], BH2);
    expect(() => checkTicket(KEY, ticket, tx)).not.toThrow();
  });

  const refused = async (tx: string, ticket: string, status = 403) => {
    let err: unknown;
    try {
      checkTicket(KEY, ticket, tx);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(RelayRejection);
    expect((err as RelayRejection).status).toBe(status);
  };

  it("refuses an added instruction of any other program", async () => {
    const ixs = [lendIx(owner.address)];
    const ticket = issueTicket(KEY, unsigned(owner.address, ixs));
    await refused(
      await signed([owner], owner.address, [...ixs, transfer(owner.address, OTHER)]),
      ticket,
    );
    await refused(
      await signed([owner], owner.address, [cuPrice, transfer(owner.address, OTHER), ...ixs]),
      ticket,
    );
  });

  it("refuses changed instruction data, accounts, writability, order or a dropped instruction", async () => {
    const ixs = [lendIx(owner.address), lendIx(owner.address, [5, 6])];
    const ticket = issueTicket(KEY, unsigned(owner.address, ixs));
    const sign = (x: Instruction[]) => signed([owner], owner.address, x);
    await refused(await sign([lendIx(owner.address, [1, 2, 3, 5]), ixs[1]!]), ticket);
    const one = issueTicket(KEY, unsigned(owner.address, [ixs[0]!]));
    await refused(await sign([lendIx(owner.address, [1, 2, 3, 4], AccountRole.READONLY)]), one);
    await refused(await sign([ixs[1]!, ixs[0]!]), ticket);
    await refused(await sign([ixs[0]!]), ticket);
    const swapped: Instruction = {
      ...ixs[0]!,
      accounts: [
        ixs[0]!.accounts![0]!,
        { address: OTHER, role: AccountRole.WRITABLE },
        ixs[0]!.accounts![2]!,
      ],
    };
    await refused(await sign([swapped, ixs[1]!]), ticket);
  });

  it("refuses the same instructions for another fee payer or owner", async () => {
    const ticket = issueTicket(KEY, unsigned(owner.address, [lendIx(owner.address)]));
    await refused(await signed([attacker], attacker.address, [lendIx(attacker.address)]), ticket);
    await refused(
      await signed([attacker, owner], attacker.address, [lendIx(owner.address)]),
      ticket,
    );
  });

  it("refuses a ticket made with another key, a forged or expired ticket", async () => {
    const ixs = [lendIx(owner.address)];
    const tx = await signed([owner], owner.address, ixs);
    await refused(tx, issueTicket(new Uint8Array(32).fill(8), unsigned(owner.address, ixs)));
    const t = issueTicket(KEY, unsigned(owner.address, ixs), 0);
    await refused(tx, t, 410);
    await refused(tx, `${Date.now() + TICKET_TTL_MS}.${"0".repeat(64)}`);
    await refused(tx, "nonsense", 400);
    await refused(tx, undefined as unknown as string, 400);
  });

  it("refuses bytes that are not a transaction and lookup-table transactions", async () => {
    const ticket = issueTicket(KEY, unsigned(owner.address, [lendIx(owner.address)]));
    await refused(Buffer.from("not a tx").toString("base64"), ticket, 400);
    const v0 = compressTransactionMessageUsingAddressLookupTables(
      pipe(
        createTransactionMessage({ version: 0 }),
        (m) => setTransactionMessageFeePayer(owner.address, m),
        (m) =>
          setTransactionMessageLifetimeUsingBlockhash(
            { blockhash: BH1, lastValidBlockHeight: 1n },
            m,
          ),
        (m) => appendTransactionMessageInstructions([lendIx(owner.address)], m),
      ),
      { [OTHER]: [FEED] },
    );
    const tx = getBase64EncodedWireTransaction(
      await signTransaction([owner.keyPair], compileTransaction(v0)),
    );
    expect(() => transactionIntent(tx)).toThrow(/lookup table/);
  });

  it("reports an unsigned transaction as unsigned", () => {
    expect(transactionIntent(unsigned(owner.address, [lendIx(owner.address)])).signed).toBe(false);
  });
});
