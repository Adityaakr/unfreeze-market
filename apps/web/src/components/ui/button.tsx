import Link from "next/link";
import { cn } from "@/lib/cn";

type Variant = "primary" | "white" | "ghost" | "outline";

const variants: Record<Variant, string> = {
  // Template "Primary Button": Color 01 fill, 1.5px rgba(0,0,0,.12) border, hover → black.
  primary: "bg-primary text-white border-[1.5px] border-btn-line hover:bg-black",
  // Template "Watch Demo": white fill, no border, hover → Color 01 with white text.
  white: "bg-white text-black hover:bg-primary hover:text-white",
  // Template CTA "Learn More": light grey fill.
  ghost: "bg-[#efefef] text-black hover:bg-black hover:text-white",
  outline: "bg-white text-ink border border-line hover:bg-black hover:text-white",
};

const sizes = {
  lg: "px-11 py-4 text-[16px] leading-6",
  md: "px-8 py-4 text-[16px] leading-6",
  sm: "px-5 py-2.5 text-[14px] leading-5 rounded-[12px]",
};

type ButtonProps = {
  href?: string;
  variant?: Variant;
  size?: keyof typeof sizes;
  arrow?: boolean;
  className?: string;
  children: React.ReactNode;
} & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "className">;

function Chevron() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden className="shrink-0">
      <path
        d="M6 3.5 10.5 8 6 12.5"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Template button: 16px radius, semibold label, optional chevron, 0.3s colour tween on hover. */
export function Button({
  href,
  variant = "primary",
  size = "md",
  arrow = true,
  className,
  children,
  ...rest
}: ButtonProps) {
  const cls = cn(
    "inline-flex items-center justify-center gap-2 rounded-btn font-bold whitespace-nowrap transition-colors duration-300 ease-template focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50 disabled:pointer-events-none",
    variants[variant],
    sizes[size],
    className,
  );
  const inner = (
    <>
      {children}
      {arrow && <Chevron />}
    </>
  );
  if (href) {
    const external = href.startsWith("http");
    return external ? (
      <a href={href} className={cls} target="_blank" rel="noreferrer">
        {inner}
      </a>
    ) : (
      <Link href={href} className={cls}>
        {inner}
      </Link>
    );
  }
  return (
    <button type="button" className={cls} {...rest}>
      {inner}
    </button>
  );
}
