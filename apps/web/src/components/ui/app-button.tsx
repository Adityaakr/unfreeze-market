import Link from "next/link";
import { cn } from "@/lib/cn";
import { Icon, type IconName } from "./icon";

type Variant = "light" | "primary" | "ghost" | "outline";

const variants: Record<Variant, string> = {
  // White pill on dark: the hero call to action and Connect wallet.
  light: "bg-paper text-night hover:bg-frost",
  primary:
    "bg-[linear-gradient(135deg,#7f7bff,#5b8dff)] text-paper shadow-[0_8px_24px_-8px_rgb(110_120_255/0.6)] hover:brightness-110",
  ghost: "bg-surface-2 text-ink hover:bg-surface-3",
  outline: "border border-line bg-transparent text-ink hover:border-faint hover:bg-surface-2",
};

const sizes = {
  sm: "h-9 px-3.5 text-[13px] gap-1.5 rounded-[11px]",
  md: "h-11 px-5 text-[14px] gap-2 rounded-[13px]",
  lg: "h-12 px-6 text-[15px] gap-2 rounded-[14px]",
};

type Props = {
  href?: string;
  variant?: Variant;
  size?: keyof typeof sizes;
  icon?: IconName;
  iconRight?: IconName;
  className?: string;
  children: React.ReactNode;
} & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "className">;

/** App button: light (white on dark), primary (periwinkle gradient), ghost, outline. */
export function AppButton({
  href,
  variant = "ghost",
  size = "md",
  icon,
  iconRight,
  className,
  children,
  ...rest
}: Props) {
  const cls = cn(
    "inline-flex shrink-0 items-center justify-center font-medium whitespace-nowrap transition-[background-color,color,border-color,filter] duration-200 ease-template focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:pointer-events-none disabled:opacity-45",
    variants[variant],
    sizes[size],
    className,
  );
  const inner = (
    <>
      {icon && <Icon name={icon} className="size-4" />}
      {children}
      {iconRight && <Icon name={iconRight} className="size-4" />}
    </>
  );
  if (href) {
    return href.startsWith("http") ? (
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
