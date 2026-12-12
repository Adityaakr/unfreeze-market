import { address, type Address } from "@solana/kit";

/** The gap-cover program, deployed on devnet (see docs/cover.md). */
export const GAP_COVER_PROGRAM_ADDRESS: Address = address(
  "8drrAqAg5nXsNYAXkKJVdbE9ac82wNQsaQz5rZuvXXYc",
);
export const ED25519_PROGRAM_ADDRESS: Address = address(
  "Ed25519SigVerify111111111111111111111111111",
);
export const SYSVAR_INSTRUCTIONS_ADDRESS: Address = address(
  "Sysvar1nstructions1111111111111111111111111",
);

/** Demo USDC has 6 decimals, like USDC. */
export const USDC_DECIMALS = 6;
export const USDC = 1_000_000n;
/** Prices are USD per share with 6 decimals. */
export const PRICE_DECIMALS = 6;
export const BPS = 10_000;

export const DOMAIN = new TextEncoder().encode("UNFRZCV1");
export const QUOTE_LEN = 180;

export const DEVNET_RPC_URL = "https://api.devnet.solana.com";

/**
 * Stated trust, to show on the Cover screen: the program runs on devnet and a
 * settler key posts prices read from the lending market's mainnet oracle.
 */
export const SETTLEMENT_TRUST_NOTE =
  "Devnet program. Reference close and settlement prices are posted by Unfreeze's settler key, read from the lending market's mainnet oracle; a production version would read the oracle account on chain.";
