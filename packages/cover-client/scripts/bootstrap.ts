// Create the demo USDC mint and the gap-cover pool on devnet, list the stocks,
// and seed underwriter capital. Idempotent: rerunning skips what exists.
//   pnpm --filter @unfreeze/cover-client devnet:bootstrap
// Optional: COVER_USDC_MINT_KEYPAIR (fixed mint address), COVER_SEED_CAPITAL (USDC, default 1000000).
import {
  fetchEncodedAccount,
  generateKeyPairSigner,
  lamports,
  type KeyPairSigner,
} from "@solana/kit";
import { getCreateAccountInstruction, getTransferSolInstruction } from "@solana-program/system";
import {
  findAssociatedTokenPda,
  getCreateAssociatedTokenIdempotentInstruction,
  getInitializeMint2Instruction,
  getMintSize,
  getMintToInstruction,
  TOKEN_PROGRAM_ADDRESS,
} from "@solana-program/token";
import { readFileSync } from "node:fs";

import {
  fetchPool,
  findPoolPda,
  findVaultPda,
  getDepositInstruction,
  getInitPoolInstruction,
  getSetStockCapInstruction,
  GAP_COVER_PROGRAM_ADDRESS,
  USDC,
  USDC_DECIMALS,
} from "../src";
import type { CoverDeployment } from "../src/deployment";
import { sendInstructions, signerFromSecret } from "../src/server";
import {
  adminSigner,
  clients,
  explorer,
  faucetSigner,
  quoteSigner,
  readDeployment,
  settlerSigner,
  writeDeployment,
} from "./env";

/** Stocks with weekend data in research/ and a lending market on Solana. */
const STOCKS = ["NVDA", "TSLA", "SPY", "QQQ", "AAPL", "GOOGL", "MSTR", "META"];
const STOCK_CAP = 250_000n * USDC;

async function main() {
  const c = clients();
  const [admin, settler, faucet, qs] = await Promise.all([
    adminSigner(),
    settlerSigner(),
    faucetSigner(),
    quoteSigner(),
  ]);
  const mintKey: KeyPairSigner = process.env.COVER_USDC_MINT_KEYPAIR
    ? await signerFromSecret(readFileSync(process.env.COVER_USDC_MINT_KEYPAIR, "utf8"))
    : await generateKeyPairSigner();
  const mint = mintKey.address;
  console.log(
    `admin ${admin.address}\nsettler ${settler.address}\nfaucet ${faucet.address}\nquote signer ${qs.address}\nmint ${mint}`,
  );

  if (!(await fetchEncodedAccount(c.rpc, mint)).exists) {
    const space = BigInt(getMintSize());
    const rent = await c.rpc.getMinimumBalanceForRentExemption(space).send();
    const sig = await sendInstructions(
      c,
      admin,
      [
        getCreateAccountInstruction({
          payer: admin,
          newAccount: mintKey,
          lamports: rent,
          space,
          programAddress: TOKEN_PROGRAM_ADDRESS,
        }),
        getInitializeMint2Instruction({
          mint,
          decimals: USDC_DECIMALS,
          mintAuthority: faucet.address,
        }),
      ],
      [mintKey],
    );
    console.log(`created demo USDC mint: ${explorer(sig)}`);
  }

  const pool = await findPoolPda(mint);
  if (!(await fetchPool(c.rpc, pool))) {
    const sig = await sendInstructions(c, admin, [
      await getInitPoolInstruction({
        admin: admin.address,
        usdcMint: mint,
        settler: settler.address,
        quoteSigner: qs.address,
        lockupSecs: 3_600n,
        claimWindowSecs: 7n * 86_400n,
      }),
    ]);
    console.log(`init_pool: ${explorer(sig)}`);
  }

  let state = (await fetchPool(c.rpc, pool))!;
  const missing = STOCKS.filter(
    (s) => !state.caps.some((x) => x.stock === s && x.cap === STOCK_CAP),
  );
  if (missing.length) {
    const sig = await sendInstructions(
      c,
      admin,
      missing.map((stock) =>
        getSetStockCapInstruction({ admin: admin.address, pool, stock, cap: STOCK_CAP }),
      ),
    );
    console.log(`listed ${missing.join(", ")}: ${explorer(sig)}`);
  }

  const seed = BigInt(process.env.COVER_SEED_CAPITAL ?? "1000000") * USDC;
  state = (await fetchPool(c.rpc, pool))!;
  if (state.capital < seed) {
    const top = seed - state.capital;
    const [ata] = await findAssociatedTokenPda({
      owner: admin.address,
      mint,
      tokenProgram: TOKEN_PROGRAM_ADDRESS,
    });
    const sig = await sendInstructions(
      c,
      admin,
      [
        getCreateAssociatedTokenIdempotentInstruction({
          payer: admin,
          ata,
          owner: admin.address,
          mint,
        }),
        getMintToInstruction({ mint, token: ata, mintAuthority: faucet, amount: top }),
        await getDepositInstruction({
          owner: admin.address,
          usdcMint: mint,
          source: ata,
          amount: top,
        }),
      ],
      [faucet],
    );
    console.log(`seeded ${top / USDC} USDC of underwriter capital: ${explorer(sig)}`);
  }

  // Fees for the faucet (pays wallets' ATA rent) and the settler.
  for (const [who, want] of [
    [faucet, 1_000_000_000n],
    [settler, 200_000_000n],
  ] as const) {
    const { value } = await c.rpc.getBalance(who.address).send();
    if (value < want / 2n) {
      const sig = await sendInstructions(c, admin, [
        getTransferSolInstruction({
          source: admin,
          destination: who.address,
          amount: lamports(want),
        }),
      ]);
      console.log(`funded ${who.address} with ${Number(want) / 1e9} SOL: ${explorer(sig)}`);
    }
  }

  let series: CoverDeployment["series"] = [];
  try {
    const prev = readDeployment();
    if (prev.pool === pool) series = prev.series;
  } catch {
    // first run
  }
  writeDeployment({
    cluster: "devnet",
    programId: GAP_COVER_PROGRAM_ADDRESS,
    usdcMint: mint,
    pool,
    vault: await findVaultPda(pool),
    admin: admin.address,
    settler: settler.address,
    quoteSigner: qs.address,
    faucet: faucet.address,
    series,
  });
  console.log("wrote src/deployments/devnet.json");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
