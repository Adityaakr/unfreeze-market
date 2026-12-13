// The TypeScript client against the real gap_cover program, run in LiteSVM.
// Needs the built program: `cargo build-sbf` in programs/gap-cover. Skipped if absent.
import {
  appendTransactionMessageInstructions,
  createTransactionMessage,
  generateKeyPairSigner,
  getAddressEncoder,
  getBase64Encoder,
  getTransactionDecoder,
  lamports,
  partiallySignTransaction,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  addSignersToTransactionMessage,
  type Address,
  type Instruction,
  type KeyPairSigner,
  type Transaction,
} from "@solana/kit";
import { getCreateAccountInstruction } from "@solana-program/system";
import {
  findAssociatedTokenPda,
  getCreateAssociatedTokenIdempotentInstruction,
  getInitializeMint2Instruction,
  getMintSize,
  getMintToInstruction,
  getTokenDecoder,
  TOKEN_PROGRAM_ADDRESS,
} from "@solana-program/token";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { FailedTransactionMetadata, LiteSVM } from "litesvm";
import { beforeAll, describe, expect, it } from "vitest";

import {
  buildBuyCoverTransaction,
  buildClaimTransaction,
  decodePolicy,
  decodePool,
  decodeSeries,
  findPolicyPda,
  findPoolPda,
  findProgramDataPda,
  findVaultPda,
  getDepositInstruction,
  getExpireInstruction,
  getInitPoolInstruction,
  getMarkFreezeInstruction,
  getOpenSeriesInstruction,
  getSetStockCapInstruction,
  getSettleSeriesInstruction,
  GAP_COVER_PROGRAM_ADDRESS,
  policyPayout,
  USDC,
  type CoverRpc,
} from "../src";
import { createQuoteSigner, issueQuote, QuoteRefused, type CoverPricer } from "../src/server";

const SO = fileURLToPath(
  new URL("../../../programs/gap-cover/target/deploy/gap_cover.so", import.meta.url),
);
const T0 = 1_765_000_000n;

class Harness {
  svm = new LiteSVM();
  constructor() {
    this.svm.addProgramFromFile(GAP_COVER_PROGRAM_ADDRESS, SO);
    this.warp(T0);
  }
  warp(ts: bigint) {
    const c = this.svm.getClock();
    c.unixTimestamp = ts;
    c.slot += 10n;
    this.svm.setClock(c);
    this.svm.expireBlockhash();
  }
  async user(sol = 10n): Promise<KeyPairSigner> {
    const k = await generateKeyPairSigner();
    this.svm.airdrop(k.address, lamports(sol * 1_000_000_000n));
    return k;
  }
  /** Fake RPC: only what the transaction builders call. */
  rpc(): CoverRpc {
    const value = { blockhash: this.svm.latestBlockhash(), lastValidBlockHeight: 1_000_000n };
    return { getLatestBlockhash: () => ({ send: async () => ({ value }) }) } as unknown as CoverRpc;
  }
  send(tx: Transaction): void {
    const r = this.svm.sendTransaction(tx);
    this.svm.expireBlockhash();
    if (r instanceof FailedTransactionMetadata)
      throw new Error(`${r.toString()}\n${r.meta().logs().join("\n")}`);
  }
  async run(payer: KeyPairSigner, ixs: Instruction[], extra: KeyPairSigner[] = []) {
    const msg = pipe(
      createTransactionMessage({ version: 0 }),
      (m) => setTransactionMessageFeePayerSigner(payer, m),
      (m) =>
        setTransactionMessageLifetimeUsingBlockhash(
          { blockhash: this.svm.latestBlockhash(), lastValidBlockHeight: 1_000_000n },
          m,
        ),
      (m) => appendTransactionMessageInstructions(ixs, m),
      (m) => addSignersToTransactionMessage([payer, ...extra], m),
    );
    this.send(await signTransactionMessageWithSigners(msg));
  }
  /** What a wallet does with the base64 transaction the server or client built. */
  async signWire(wire: string, signer: KeyPairSigner) {
    const tx = getTransactionDecoder().decode(getBase64Encoder().encode(wire));
    const signed = await partiallySignTransaction([signer.keyPair], tx);
    this.send(signed as Transaction);
  }
  data(a: Address): Uint8Array {
    const acc = this.svm.getAccount(a);
    if (!acc.exists) throw new Error(`${a} missing`);
    return Uint8Array.from(acc.data);
  }
  exists(a: Address) {
    return this.svm.getAccount(a).exists;
  }
  tokens(a: Address) {
    return getTokenDecoder().decode(this.data(a)).amount;
  }
}

const HAS_SO = existsSync(SO);

// The .so is built by `cargo build-sbf --arch v3` and is not in git: without it the suite is skipped.
describe.skipIf(!HAS_SO)("client against the program (LiteSVM)", () => {
  // vitest still runs a skipped describe body to collect it, so only load the program when it exists.
  const h = HAS_SO ? new Harness() : (null as unknown as Harness);
  let admin: KeyPairSigner, settler: KeyPairSigner, mintKey: KeyPairSigner;
  let pool: Address, mint: Address;
  const freezeTs = T0 + 5_000n;
  const settleTs = T0 + 200_000n;
  let series: Address;
  const quoteSecret = JSON.stringify(Array.from({ length: 32 }, (_, i) => 200 - i));
  // A flat 0.4% of notional: the test checks plumbing, not pricing.
  const pricer: CoverPricer = ({ notional }) => ({
    premium: (notional * 4n) / 1000n,
    method: "test-flat",
  });

  async function ata(owner: Address, amount: bigint) {
    const [a] = await findAssociatedTokenPda({ owner, mint, tokenProgram: TOKEN_PROGRAM_ADDRESS });
    await h.run(admin, [
      getCreateAssociatedTokenIdempotentInstruction({ payer: admin, ata: a, owner, mint }),
      ...(amount > 0n
        ? [getMintToInstruction({ mint, token: a, mintAuthority: admin, amount })]
        : []),
    ]);
    return a;
  }

  beforeAll(async () => {
    admin = await h.user(100n);
    settler = await h.user();
    mintKey = await generateKeyPairSigner();
    mint = mintKey.address;
    const space = BigInt(getMintSize());
    await h.run(
      admin,
      [
        getCreateAccountInstruction({
          payer: admin,
          newAccount: mintKey,
          lamports: h.svm.minimumBalanceForRentExemption(space),
          space,
          programAddress: TOKEN_PROGRAM_ADDRESS,
        }),
        getInitializeMint2Instruction({ mint, decimals: 6, mintAuthority: admin.address }),
      ],
      [mintKey],
    );
    // LiteSVM deploys without an upgrade authority; give it the admin, as a real deploy has.
    const pdAddr = await findProgramDataPda();
    const pd = h.svm.getAccount(pdAddr);
    if (!pd.exists) throw new Error("no ProgramData account");
    const pdData = Uint8Array.from(pd.data);
    pdData[12] = 1;
    pdData.set(getAddressEncoder().encode(admin.address), 13);
    h.svm.setAccount({ ...pd, data: pdData });
    const qs = await createQuoteSigner(quoteSecret);
    await h.run(admin, [
      await getInitPoolInstruction({
        admin: admin.address,
        usdcMint: mint,
        settler: settler.address,
        quoteSigner: qs.address,
        lockupSecs: 3600n,
        claimWindowSecs: 604_800n,
      }),
    ]);
    pool = await findPoolPda(mint);
    await h.run(admin, [
      getSetStockCapInstruction({ admin: admin.address, pool, stock: "NVDA", cap: 50_000n * USDC }),
    ]);
    const uw = await h.user();
    const src = await ata(uw.address, 20_000n * USDC);
    await h.run(uw, [
      await getDepositInstruction({
        owner: uw.address,
        usdcMint: mint,
        source: src,
        amount: 20_000n * USDC,
      }),
    ]);
    const open = await getOpenSeriesInstruction({
      admin: admin.address,
      pool,
      stock: "NVDA",
      freezeTs,
      settleTs,
    });
    await h.run(admin, [open.instruction]);
    series = open.series;
  });

  it("reads the pool and series it created", () => {
    const p = decodePool(h.data(pool));
    expect(p.capital).toBe(20_000n * USDC);
    expect(p.caps).toEqual([{ stock: "NVDA", cap: 50_000n * USDC, exposure: 0n }]);
    const s = decodeSeries(h.data(series));
    expect(s).toMatchObject({ stock: "NVDA", status: "open", freezeTs, settleTs, pool });
  });

  it("quotes, buys through the wallet path, settles and claims", async () => {
    const signer = await createQuoteSigner(quoteSecret);
    const buyer = await h.user();
    const buyerAta = await ata(buyer.address, 1_000n * USDC);
    const poolState = { ...decodePool(h.data(pool)), address: pool };
    const seriesState = { ...decodeSeries(h.data(series)), address: series };

    // Over capacity is refused before anything is signed.
    await expect(
      issueQuote({
        signer,
        pricer,
        pool: poolState,
        series: seriesState,
        buyer: buyer.address,
        notional: 300_000n * USDC,
        strikeBps: 1000,
        widthBps: 1000,
        nowUnix: Number(T0),
      }),
    ).rejects.toBeInstanceOf(QuoteRefused);

    const { quote, pricing } = await issueQuote({
      signer,
      pricer,
      pool: poolState,
      series: seriesState,
      buyer: buyer.address,
      notional: 10_000n * USDC,
      strikeBps: 1000,
      widthBps: 1000,
      nowUnix: Number(T0),
    });
    expect(pricing.premium).toBe(40n * USDC);
    const wire = await buildBuyCoverTransaction(h.rpc(), quote, mint);
    await h.signWire(wire, buyer);

    const policy = await findPolicyPda(series, buyer.address, quote.terms.nonce);
    const pol = decodePolicy(h.data(policy));
    expect(pol).toMatchObject({
      buyer: buyer.address,
      notional: 10_000n * USDC,
      maxPayout: 1_000n * USDC,
      premium: 40n * USDC,
      claimed: false,
    });
    expect(h.tokens(buyerAta)).toBe(960n * USDC);
    expect(h.tokens(await findVaultPda(pool))).toBe(20_040n * USDC);

    // Replaying the same signed quote fails: the policy address is taken.
    await expect(
      h.signWire(await buildBuyCoverTransaction(h.rpc(), quote, mint), buyer),
    ).rejects.toThrow();

    h.warp(freezeTs);
    await h.run(settler, [
      getMarkFreezeInstruction({
        settler: settler.address,
        pool,
        series,
        referenceClose: 180_000_000n,
      }),
    ]);
    h.warp(settleTs + 60n);
    await h.run(settler, [
      getSettleSeriesInstruction({
        settler: settler.address,
        pool,
        series,
        settlementPrice: 153_000_000n,
      }),
    ]);
    const settled = decodeSeries(h.data(series));
    expect(settled.status).toBe("settled");
    expect(policyPayout(pol, settled)).toBe(500n * USDC);

    await h.signWire(
      await buildClaimTransaction(h.rpc(), {
        buyer: buyer.address,
        pool,
        series,
        policy,
        usdcMint: mint,
      }),
      buyer,
    );
    expect(h.tokens(buyerAta)).toBe(1_460n * USDC);
    expect(decodePolicy(h.data(policy))).toMatchObject({ claimed: true, payout: 500n * USDC });

    const cranker = await h.user();
    await h.run(cranker, [getExpireInstruction({ pool, series, policy, buyer: buyer.address })]);
    expect(h.exists(policy)).toBe(false);
    expect(decodePool(h.data(pool))).toMatchObject({ locked: 0n, activeSeries: 0 });
  });

  it("refuses a quote signed by another key", async () => {
    const rogue = await createQuoteSigner(JSON.stringify(Array(32).fill(9)));
    const buyer = await h.user();
    await ata(buyer.address, 100n * USDC);
    const open = await getOpenSeriesInstruction({
      admin: admin.address,
      pool,
      stock: "NVDA",
      freezeTs: settleTs + 7n * 86_400n,
      settleTs: settleTs + 8n * 86_400n,
    });
    await h.run(admin, [open.instruction]);
    const { quote } = await issueQuote({
      signer: rogue,
      pricer,
      pool: { ...decodePool(h.data(pool)), address: pool },
      series: { ...decodeSeries(h.data(open.series)), address: open.series },
      buyer: buyer.address,
      notional: 1_000n * USDC,
      strikeBps: 500,
      widthBps: 500,
      nowUnix: Number(settleTs + 120n),
    });
    await expect(
      h.signWire(await buildBuyCoverTransaction(h.rpc(), quote, mint), buyer),
    ).rejects.toThrow(/WrongQuoteSigner/);
  });
});
