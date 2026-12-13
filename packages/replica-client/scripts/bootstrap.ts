// Create the devnet replica: replica USDC, one Token-2022 replica mint per stock (Scaled UI
// multiplier copied from mainnet), a Kamino xStocks replica market and a Jupiter Lend replica
// market with the real reserves' risk parameters, prices from the mainnet oracles, and liquidity.
// Idempotent: rerunning skips what exists.
//   REPLICA_ENV_FILE=... pnpm --filter @unfreeze/replica-client devnet:bootstrap
import {
  fetchEncodedAccount,
  generateKeyPairSigner,
  lamports,
  type Address,
  type KeyPairSigner,
} from "@solana/kit";
import { getCreateAccountInstruction, getTransferSolInstruction } from "@solana-program/system";
import {
  extension,
  getInitializeMint2Instruction,
  getInitializeScaledUiAmountMintInstruction,
  getMintSize,
  getMintToCheckedInstruction,
  TOKEN_2022_PROGRAM_ADDRESS,
} from "@solana-program/token-2022";
import { getMintSize as getClassicMintSize, TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import { readOracleSnapshot, type OracleReading } from "@unfreeze/lending";

import {
  fetchMarket,
  findCollateralVaultPda,
  findFeedPda,
  findLiquidityVaultPda,
  findMarketPda,
  getAddReserveInstruction,
  getInitMarketInstruction,
  type Protocol,
} from "../src";
import type { ReplicaMarket, ReplicaReserve } from "../src/deployment";
import { sendInstructions, toPriceE8 } from "../src/server";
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

const KAMINO_XSTOCKS = "5wJeMrUYECGq41fxRESKALVcHnNX26TAWy4W98yULsua";
const ASSETS: { asset: string; name: string }[] = [
  { asset: "TSLA", name: "Tesla xStock" },
  { asset: "NVDA", name: "NVIDIA xStock" },
  { asset: "SPY", name: "SP500 xStock" },
  { asset: "QQQ", name: "Nasdaq xStock" },
  { asset: "MSTR", name: "MicroStrategy xStock" },
  { asset: "CRCL", name: "Circle xStock" },
];
const LIQUIDITY_USDC = BigInt(process.env.REPLICA_LIQUIDITY ?? "25000000");
const MARKETS: {
  key: string;
  id: number;
  protocol: Protocol;
  name: string;
  closeFactorBps: number;
  bonusBps: number;
  rateBps: number;
}[] = [
  {
    key: "kamino-xstocks",
    id: 0,
    protocol: "kamino",
    name: "Kamino xStocks (devnet replica)",
    closeFactorBps: 2_000,
    bonusBps: 500,
    rateBps: 700,
  },
  {
    key: "jupiter-lend",
    id: 1,
    protocol: "jupiter",
    name: "Jupiter Lend (devnet replica)",
    closeFactorBps: 10_000,
    bonusBps: 300,
    rateBps: 700,
  },
];

const mode = (xs: number[]): number | null => {
  const c = new Map<number, number>();
  for (const x of xs) c.set(x, (c.get(x) ?? 0) + 1);
  return [...c.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
};

/** LTV and liquidation threshold (bps) of one stock in one real market, from single-collateral recorded loans. */
function riskParams(
  loans: RecordedLoan[],
  protocol: Protocol,
  market: (l: RecordedLoan) => boolean,
  symbol: string,
) {
  const ls = loans.filter(
    (l) =>
      l.protocol === protocol &&
      market(l) &&
      l.collateral.length === 1 &&
      l.collateral[0]!.symbol === symbol,
  );
  if (protocol === "jupiter") {
    const c = ls[0]?.collateral[0];
    if (!c?.maxLtv || !c.liquidationThreshold) return null;
    return {
      ltvBps: Math.round(Number(c.maxLtv) * 10_000),
      liqThresholdBps: Math.round(Number(c.liquidationThreshold) * 10_000),
      n: ls.length,
    };
  }
  const lt: number[] = [];
  const ltv: number[] = [];
  for (const l of ls) {
    const dep = Number(l.deposited_value_usd);
    if (!(dep > 0)) continue;
    lt.push(Math.round((Number(l.liquidation_borrow_usd) / dep) * 10_000));
    ltv.push(Math.round((Number(l.allowed_borrow_usd) / dep) * 10_000));
  }
  const a = mode(ltv);
  const b = mode(lt);
  return a && b ? { ltvBps: a, liqThresholdBps: b, n: ls.length } : null;
}

async function exists(a: string): Promise<boolean> {
  return (await fetchEncodedAccount(clients().rpc, a as Address)).exists;
}

async function main() {
  const c = clients();
  const admin = await adminSigner();
  const keeper = await keeperSigner();
  const d = readDeployment();
  d.admin = admin.address;
  d.keeper = keeper.address;
  console.log(`admin ${admin.address}  keeper ${keeper.address}`);

  const { value: kb } = await c.rpc.getBalance(keeper.address).send();
  if (kb < 1_000_000_000n) {
    const sig = await sendInstructions(c, admin, [
      getTransferSolInstruction({
        source: admin,
        destination: keeper.address,
        amount: lamports(1_500_000_000n),
      }),
    ]);
    console.log(`keeper funded 1.5 SOL ${explorer(sig)}`);
  }

  console.log("reading mainnet oracles and recorded loans...");
  const [readings, loans] = await Promise.all([readOracleSnapshot(), recordedLoans()]);
  const kaminoReading = (sym: string) =>
    readings.find(
      (r) => r.protocol === "kamino" && r.market === KAMINO_XSTOCKS && r.symbol === sym,
    );
  // Jupiter Lend USDC-debt stock vaults are 77-80.
  const jupReading = (sym: string) =>
    readings.find(
      (r) =>
        r.protocol === "jupiter" &&
        r.symbol === sym &&
        (r.vaultId ?? 0) >= 77 &&
        (r.vaultId ?? 0) <= 80,
    );

  // Replica USDC (classic SPL token, 6 decimals, keeper is mint authority).
  if (!d.usdcMint || !(await exists(d.usdcMint))) {
    const mint = await generateKeyPairSigner();
    const space = BigInt(getClassicMintSize());
    const { value: rent } = { value: await c.rpc.getMinimumBalanceForRentExemption(space).send() };
    const sig = await sendInstructions(
      c,
      admin,
      [
        getCreateAccountInstruction({
          payer: admin,
          newAccount: mint,
          lamports: rent,
          space,
          programAddress: TOKEN_PROGRAM_ADDRESS,
        }),
        getInitializeMint2Instruction(
          { mint: mint.address, decimals: 6, mintAuthority: keeper.address },
          { programAddress: TOKEN_PROGRAM_ADDRESS },
        ),
      ],
      [mint],
    );
    d.usdcMint = mint.address;
    d.usdcDecimals = 6;
    writeDeployment(d);
    console.log(`replica USDC ${mint.address} ${explorer(sig)}`);
  }

  // Replica stock mints, shared by both markets.
  const existing = new Map<string, ReplicaReserve>();
  for (const m of d.markets) for (const r of m.reserves) existing.set(r.symbol, r);
  const mints = new Map<string, { mint: string; multiplier: string; mainnetMint: string }>();
  for (const a of ASSETS) {
    const sym = `${a.asset}x`;
    const src: OracleReading | undefined = kaminoReading(sym) ?? jupReading(sym);
    if (!src) {
      console.log(`skip ${sym}: no mainnet oracle reading`);
      continue;
    }
    const prev = existing.get(sym);
    if (prev && (await exists(prev.mint))) {
      mints.set(sym, {
        mint: prev.mint,
        multiplier: prev.multiplier,
        mainnetMint: prev.mainnetMint,
      });
      continue;
    }
    const mint = await generateKeyPairSigner();
    const multiplier = Number(src.multiplier);
    const ext = [
      extension("ScaledUiAmountConfig", {
        authority: keeper.address,
        multiplier,
        newMultiplierEffectiveTimestamp: 0n,
        newMultiplier: multiplier,
      }),
    ];
    const space = BigInt(getMintSize(ext));
    const rent = await c.rpc.getMinimumBalanceForRentExemption(space).send();
    const sig = await sendInstructions(
      c,
      admin,
      [
        getCreateAccountInstruction({
          payer: admin,
          newAccount: mint,
          lamports: rent,
          space,
          programAddress: TOKEN_2022_PROGRAM_ADDRESS,
        }),
        getInitializeScaledUiAmountMintInstruction({
          mint: mint.address,
          authority: keeper.address,
          multiplier,
        }),
        getInitializeMint2Instruction({
          mint: mint.address,
          decimals: 8,
          mintAuthority: keeper.address,
        }),
      ],
      [mint],
    );
    mints.set(sym, { mint: mint.address, multiplier: src.multiplier, mainnetMint: src.mint });
    console.log(
      `${sym} replica mint ${mint.address} (multiplier ${src.multiplier}) ${explorer(sig)}`,
    );
  }

  for (const spec of MARKETS) {
    const address = await findMarketPda(admin.address, spec.id);
    let dm: ReplicaMarket | undefined = d.markets.find((m) => m.key === spec.key);
    if (!(await fetchMarket(c.rpc, address))) {
      const sig = await sendInstructions(c, admin, [
        await getInitMarketInstruction({
          admin: admin.address,
          id: spec.id,
          protocol: spec.protocol,
          quoteMint: d.usdcMint as Address,
          quoteTokenProgram: TOKEN_PROGRAM_ADDRESS,
          params: {
            keeper: keeper.address,
            closeFactorBps: spec.closeFactorBps,
            borrowRateBps: spec.rateBps,
            swapFeeBps: 50,
            maxPriceAgeSecs: 3_600n,
          },
        }),
      ]);
      console.log(`market ${spec.key} ${address} ${explorer(sig)}`);
    }
    const liquidityVault = await findLiquidityVaultPda(address);
    if (!dm) {
      dm = {
        key: spec.key,
        id: spec.id,
        address,
        protocol: spec.protocol,
        name: spec.name,
        liquidityVault,
        closeFactorBps: spec.closeFactorBps,
        borrowRateBps: spec.rateBps,
        mirrors:
          spec.protocol === "kamino"
            ? { market: KAMINO_XSTOCKS, marketName: "Kamino xStocks Market" }
            : {
                market: "jupiter-lend-usdc-vaults-77-80",
                marketName: "Jupiter Lend stock vaults (USDC)",
              },
        reserves: [],
      };
      d.markets.push(dm);
    }
    const onChain = await fetchMarket(c.rpc, address);
    let slot = 0;
    for (const a of ASSETS) {
      const sym = `${a.asset}x`;
      const mint = mints.get(sym);
      const src = spec.protocol === "kamino" ? kaminoReading(sym) : jupReading(sym);
      if (!mint || !src) continue;
      const listed = onChain?.reserves.find((r) => r.mint === mint.mint);
      const params =
        spec.protocol === "kamino"
          ? riskParams(loans, "kamino", (l) => l.market === KAMINO_XSTOCKS, sym)
          : riskParams(loans, "jupiter", (l) => l.market === src.reserve, sym);
      const ltvBps = params?.ltvBps ?? 5_000;
      const liqThresholdBps = Math.max(params?.liqThresholdBps ?? 6_500, ltvBps);
      const feed = await findFeedPda(address, mint.mint as Address);
      const vault = await findCollateralVaultPda(address, mint.mint as Address);
      const thisSlot = listed?.slot ?? slot;
      if (!listed) {
        const sig = await sendInstructions(c, admin, [
          await getAddReserveInstruction({
            admin: admin.address,
            market: address,
            mint: mint.mint as Address,
            tokenProgram: TOKEN_2022_PROGRAM_ADDRESS,
            slot: thisSlot,
            symbol: sym,
            params: { ltvBps, liqThresholdBps, liqBonusBps: spec.bonusBps },
            price: toPriceE8(src.priceUsd),
          }),
        ]);
        console.log(
          `  ${spec.key} slot ${thisSlot} ${sym} LTV ${ltvBps} LT ${liqThresholdBps} (from ${params?.n ?? 0} loans) @ ${src.priceUsd} ${explorer(sig)}`,
        );
      }
      const rr: ReplicaReserve = {
        slot: thisSlot,
        symbol: sym,
        asset: a.asset,
        name: a.name,
        mint: mint.mint,
        feed,
        vault,
        decimals: 8,
        multiplier: mint.multiplier,
        ltvBps: listed?.ltvBps ?? ltvBps,
        liqThresholdBps: listed?.liqThresholdBps ?? liqThresholdBps,
        liqBonusBps: listed?.liqBonusBps ?? spec.bonusBps,
        mainnetMint: mint.mainnetMint,
        mainnetReserve: src.reserve,
      };
      dm.reserves = [...dm.reserves.filter((r) => r.symbol !== sym), rr].sort(
        (x, y) => x.slot - y.slot,
      );
      slot = Math.max(slot, thisSlot) + 1;
    }
    writeDeployment(d);

    // Liquidity: the keeper mints replica USDC into the market's vault.
    const { value: bal } = await c.rpc.getTokenAccountBalance(liquidityVault).send();
    const want = LIQUIDITY_USDC * 1_000_000n;
    if (BigInt(bal.amount) < want / 2n) {
      const sig = await sendInstructions(c, keeper, [
        getMintToCheckedInstruction(
          {
            mint: d.usdcMint as Address,
            token: liquidityVault,
            mintAuthority: keeper as KeyPairSigner,
            amount: want - BigInt(bal.amount),
            decimals: 6,
          },
          { programAddress: TOKEN_PROGRAM_ADDRESS },
        ),
      ]);
      console.log(`  liquidity ${LIQUIDITY_USDC} USDC ${explorer(sig)}`);
    }
  }
  writeDeployment(d);
  console.log("done");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
