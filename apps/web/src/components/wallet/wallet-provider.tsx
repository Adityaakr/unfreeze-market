"use client";

import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { createContext, useContext, useMemo } from "react";

const Inside = createContext(false);

/**
 * Solana wallet adapter. Wallets that implement the Wallet Standard (Phantom, Solflare, Backpack...)
 * register themselves, so no adapters are bundled. The app layout mounts one provider so the top
 * bar and every screen share the same connected wallet; a nested provider renders its children
 * only. Transactions are built and relayed by the server, so the wallet only signs and its own
 * network setting does not matter.
 */
export function SolanaWalletProvider({ children }: { children: React.ReactNode }) {
  const inside = useContext(Inside);
  const endpoint = process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";
  const wallets = useMemo(() => [], []);
  if (inside) return <>{children}</>;
  return (
    <Inside.Provider value>
      <ConnectionProvider endpoint={endpoint}>
        <WalletProvider wallets={wallets} autoConnect>
          {children}
        </WalletProvider>
      </ConnectionProvider>
    </Inside.Provider>
  );
}
