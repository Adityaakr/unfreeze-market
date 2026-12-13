"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { cn } from "@/lib/cn";
import { NET_COOKIE, type Net } from "@/lib/devnet/net";

function writeNetCookie(n: Net) {
  document.cookie = `${NET_COOKIE}=${n}; path=/; max-age=${60 * 60 * 24 * 30}; samesite=lax`;
}

/**
 * Mainnet (read-only: real loans, nothing signed for you) or Devnet (live: the replica market,
 * where every action is a real signed transaction). Stored in the uf_net cookie.
 */
export function NetworkSwitch({ net: cookieNet, className }: { net: Net; className?: string }) {
  const router = useRouter();
  const path = usePathname();
  const param = useSearchParams().get("net");
  // The Devnet page and a ?net= link win over the cookie.
  const net: Net = path.startsWith("/app/devnet")
    ? "devnet"
    : param === "devnet" || param === "mainnet"
      ? param
      : cookieNet;
  const [pending, start] = useTransition();
  const set = (n: Net) => {
    writeNetCookie(n);
    start(() => {
      if (
        n === "devnet" &&
        !path.startsWith("/app/devnet") &&
        !path.startsWith("/app/position") &&
        !path.startsWith("/app/cover")
      )
        router.push("/app/devnet");
      else if (n === "mainnet" && path.startsWith("/app/devnet")) router.push("/app/desk");
      else {
        const u = new URL(location.href);
        u.searchParams.delete("net");
        router.replace(u.pathname + u.search);
        router.refresh();
      }
    });
  };
  return (
    <div
      role="radiogroup"
      aria-label="Network"
      data-testid="network-switch"
      className={cn(
        "inline-flex rounded-pill border border-line bg-surface p-0.5 text-[12px]",
        pending && "opacity-60",
        className,
      )}
    >
      {(
        [
          ["mainnet", "Mainnet", "read-only"],
          ["devnet", "Devnet", "live"],
        ] as const
      ).map(([n, label, sub]) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={net === n}
          data-net={n}
          onClick={() => net !== n && set(n)}
          className={cn(
            "rounded-pill px-3 py-1.5 whitespace-nowrap transition-colors duration-300 ease-template",
            net === n ? "bg-ink text-white" : "text-body hover:text-ink",
          )}
        >
          <span className="font-medium">{label}</span>{" "}
          <span className={net === n ? "text-white/70" : "text-muted"}>{sub}</span>
        </button>
      ))}
    </div>
  );
}
