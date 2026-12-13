"use client";

import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { useMemo } from "react";
import { DemoWalletAdapter } from "@/components/devnet/demo-wallet-adapter";

/**
 * Solana wallet adapter. Wallets that implement the Wallet Standard (Phantom, Solflare, Backpack...)
 * register themselves, so no adapters are bundled. The app only reads the public key: it never
 * asks the wallet to sign here. The in-browser demo wallet (devnet only) is the one bundled adapter.
 */
export function SolanaWalletProvider({ children }: { children: React.ReactNode }) {
  const endpoint = process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";
  const wallets = useMemo(() => [new DemoWalletAdapter()], []);
  return (
    <ConnectionProvider endpoint={endpoint}>
      <WalletProvider wallets={wallets} autoConnect={false}>
        {children}
      </WalletProvider>
    </ConnectionProvider>
  );
}
