import { address, type Address } from "@solana/kit";

export const REPLICA_LENDING_PROGRAM_ADDRESS: Address = address(
  "CSdZJzEJibe3vGANmYAtY8YPECTbAk6o7CgfcHCxVb7h",
);
export const DEVNET_RPC_URL = "https://api.devnet.solana.com";
export const MAX_RESERVES = 8;
/** Oracle prices are USD per protocol unit with 8 decimals. */
export const PRICE_DECIMALS = 8;
export const PRICE_SCALE = 100_000_000n;
export const BPS = 10_000n;
/** The replica USDC (6 decimals). */
export const USDC = 1_000_000n;

/** Shown wherever replica numbers are: what is real and what is not. */
export const REPLICA_NOTE =
  "Devnet replica: our own lending program with the real market's LTV, liquidation threshold, bonus and close factor. " +
  "Its oracle is posted by the Unfreeze keeper, which copies the mainnet market's own oracle every minute, so it freezes " +
  "and unfreezes when the real one does. Tokens are devnet replicas with no value.";
