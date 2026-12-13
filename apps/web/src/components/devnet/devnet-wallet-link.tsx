"use client";

import Link from "next/link";
import { useDevnetWallet } from "./devnet-console";

/** On the devnet Position screen: jump to the connected devnet wallet's loans. */
export function DevnetWalletLink({ current }: { current: string }) {
  const dw = useDevnetWallet();
  if (!dw.address)
    return (
      <button
        type="button"
        onClick={() => dw.connectDemo()}
        className="self-start text-[13px] text-primary underline-offset-4 hover:underline"
      >
        Connect my demo wallet
      </button>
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
