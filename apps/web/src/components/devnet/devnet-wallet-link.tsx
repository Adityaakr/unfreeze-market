"use client";

import Link from "next/link";
import { ConnectButton } from "@/components/wallet/connect-button";
import { useDevnetWallet } from "./devnet-console";

/** On the devnet Position screen: connect a devnet wallet and jump to its loans. */
export function DevnetWalletLink({ current }: { current: string }) {
  const dw = useDevnetWallet();
  if (!dw.address)
    return (
      <ConnectButton onAddress={() => undefined} testId="devnet-connect" className="self-start" />
    );
  if (dw.address === current) return null;
  return (
    <Link
      href={`/app/position?net=devnet&wallet=${dw.address}`}
      className="self-start text-[13px] text-primary underline-offset-4 hover:underline"
      data-testid="devnet-my-loans"
    >
      Show my devnet wallet&apos;s loans ({dw.address.slice(0, 4)}…{dw.address.slice(-4)})
    </Link>
  );
}
