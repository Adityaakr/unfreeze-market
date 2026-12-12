// End to end on devnet, the way the Cover screen does it: a fresh wallet gets
// demo USDC, the server prices and signs a quote, the wallet signs the built
// transaction, and the policy is read back from chain.
//   pnpm --filter @unfreeze/cover-client devnet:e2e [STOCK=NVDA] [notionalUsdc=10000] [strikeBps=500] [widthBps=1000]
// Pricing uses the engine's history pricer on research/out/gaps.json
// (generate with `node research/scripts/gaps.ts`).
import {
  address,
  generateKeyPairSigner,
  getBase64Encoder,
  getTransactionDecoder,
  partiallySignTransaction,
} from "@solana/kit";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  buildBuyCoverTransaction,
  fetchPolicy,
  fetchPool,
  fetchSeries,
  fetchUsdcBalance,
  findPolicyPda,
  USDC,
} from "../src";
import { fundDemoWallet, historyPricer, issueQuote } from "../src/server";
import { clients, explorer, faucetSigner, quoteSigner, readDeployment } from "./env";

const GAPS = fileURLToPath(new URL("../../../research/out/gaps.json", import.meta.url));

async function main() {
  const [stock = "NVDA", notional = "10000", strike = "500", width = "1000"] =
    process.argv.slice(2);
  if (!existsSync(GAPS)) throw new Error(`${GAPS} missing: run node research/scripts/gaps.ts`);
  const gaps = JSON.parse(readFileSync(GAPS, "utf8")) as {
    stocks: Record<string, { gaps: [string, string, string, number][] }>;
  };
  const rows = gaps.stocks[stock.toUpperCase()]?.gaps.filter((g) => g[2] !== "H").map((g) => g[3]);
  if (!rows?.length) throw new Error(`no weekend gaps for ${stock}`);

  const d = readDeployment();
  const entry = [...d.series].reverse().find((s) => s.stock === stock.toUpperCase());
  if (!entry) throw new Error(`no ${stock} series: run devnet:series ${stock}`);
  const c = clients();
  const mint = address(d.usdcMint);
  const [pool, series] = await Promise.all([
    fetchPool(c.rpc, address(d.pool)),
    fetchSeries(c.rpc, address(entry.address)),
  ]);
  if (!pool || !series) throw new Error("pool or series missing on chain");

  const buyer = await generateKeyPairSigner();
  const funded = await fundDemoWallet(c, {
    faucet: await faucetSigner(),
    usdcMint: mint,
    wallet: buyer.address,
    usdc: 1_000n * USDC,
    solLamports: 20_000_000n,
  });
  console.log(`buyer ${buyer.address} funded: ${explorer(funded.signature)}`);

  const { quote, pricing } = await issueQuote({
    signer: await quoteSigner(),
    pricer: historyPricer(rows),
    pool,
    series,
    buyer: buyer.address,
    notional: BigInt(notional) * USDC,
    strikeBps: Number(strike),
    widthBps: Number(width),
  });
  console.log(
    `quote: ${stock} notional ${notional} USDC, strike ${strike} bps, width ${width} bps -> premium ${Number(pricing.premium) / 1e6} USDC (${pricing.method}, P(payout) ${pricing.probAnyPayout?.toFixed(4)})`,
  );

  const wire = await buildBuyCoverTransaction(c.rpc, quote, mint);
  const tx = await partiallySignTransaction(
    [buyer.keyPair],
    getTransactionDecoder().decode(getBase64Encoder().encode(wire)),
  );
  console.log(`buy_cover: ${explorer(await c.send(tx))}`);

  const policyAddr = await findPolicyPda(series.address, buyer.address, quote.terms.nonce);
  const policy = await fetchPolicy(c.rpc, policyAddr);
  const bal = await fetchUsdcBalance(c.rpc, mint, buyer.address);
  console.log(
    `policy ${policyAddr}:`,
    policy && { notional: policy.notional, maxPayout: policy.maxPayout, premium: policy.premium },
  );
  console.log(`buyer USDC after premium: ${Number(bal.amount) / 1e6}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
