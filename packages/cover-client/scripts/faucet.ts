// Send demo USDC (and a little devnet SOL for fees) to a wallet.
//   pnpm --filter @unfreeze/cover-client devnet:faucet <WALLET> [usdc=1000] [sol=0.05]
import { address } from "@solana/kit";

import { USDC } from "../src";
import { fundDemoWallet } from "../src/server";
import { clients, explorer, faucetSigner, readDeployment } from "./env";

async function main() {
  const [wallet, usdc = "1000", sol = "0.05"] = process.argv.slice(2);
  if (!wallet) throw new Error("usage: faucet.ts WALLET [usdc] [sol]");
  const d = readDeployment();
  const { signature, ata } = await fundDemoWallet(clients(), {
    faucet: await faucetSigner(),
    usdcMint: address(d.usdcMint),
    wallet: address(wallet),
    usdc: BigInt(usdc) * USDC,
    solLamports: BigInt(Math.round(Number(sol) * 1e9)),
  });
  console.log(`sent ${usdc} demo USDC to ${ata}: ${explorer(signature)}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
