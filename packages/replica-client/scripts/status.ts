// Print the replica: each market's feeds (price, last change, open/frozen) and every seeded position's health.
//   pnpm --filter @unfreeze/replica-client devnet:status
import { address } from "@solana/kit";

import { readMarkets, readWalletLoans, REPLICA_DEPLOYMENT } from "../src";
import { replicaClients } from "../src/server";

async function main() {
  const c = replicaClients();
  const now = Math.floor(Date.now() / 1000);
  for (const s of await readMarkets(c.rpc)) {
    console.log(
      `${s.deployment.name} ${s.market.address} debt ${(Number(s.market.totalDebt) / 1e6).toFixed(2)} USDC`,
    );
    for (const r of s.market.reserves) {
      const f = s.feeds.get(r.mint);
      if (!f) continue;
      console.log(
        `  ${r.symbol.padEnd(6)} ${(Number(f.price) / 1e8).toFixed(4).padStart(10)}  posted ${now - Number(f.publishTs)}s ago  changed ${((now - Number(f.lastChangeTs)) / 3600).toFixed(1)}h ago  ${f.marketOpen ? "open" : "frozen"}`,
      );
    }
  }
  for (const p of REPLICA_DEPLOYMENT.positions) {
    const { loans } = await readWalletLoans(c.rpc, address(p.owner));
    const l = loans[0];
    console.log(
      `${p.label.padEnd(36)} now ${l?.health ? Number(l.health).toFixed(4) : "-"}  debt ${l?.debtValueUsd ?? "-"}  ${p.owner}`,
    );
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
