import Link from "next/link";
import { cn } from "@/lib/cn";

/** The two views of Markets: every collateral stock, and every loan in a lending market. */
export function MarketsSwitch({ active }: { active: "assets" | "lenders" }) {
  const item = (on: boolean) =>
    cn(
      "rounded-[10px] px-3.5 py-1.5 text-[13.5px] font-medium transition-colors duration-150",
      on ? "bg-white text-ink shadow-card" : "text-muted hover:text-ink",
    );
  return (
    <nav
      aria-label="Markets view"
      className="inline-flex rounded-[13px] bg-surface-3/70 p-1"
      data-testid="markets-switch"
    >
      <Link
        href="/app/desk"
        aria-current={active === "assets" ? "page" : undefined}
        className={item(active === "assets")}
      >
        Assets
      </Link>
      <Link
        href="/app/lender"
        aria-current={active === "lenders" ? "page" : undefined}
        className={item(active === "lenders")}
      >
        Lender risk
      </Link>
    </nav>
  );
}
