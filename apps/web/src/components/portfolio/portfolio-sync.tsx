"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Keeps the Portfolio URL on the connected wallet, so the server renders that wallet's loans. */
export function PortfolioSync({
  wallet,
  base = "/app/portfolio",
}: {
  wallet: string;
  base?: string;
}) {
  const { publicKey } = useWallet();
  const router = useRouter();
  const addr = publicKey?.toBase58() ?? null;
  useEffect(() => {
    if (addr && addr !== wallet) router.replace(`${base}?wallet=${addr}`);
  }, [addr, wallet, base, router]);
  return null;
}
