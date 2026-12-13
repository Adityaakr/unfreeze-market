import Link from "next/link";
import { cn } from "@/lib/cn";
import { Icon, type IconName } from "./icon";
import { APP_BUTTON, APP_BUTTON_BASE, type AppButtonVariant } from "./button-styles";

type Variant = AppButtonVariant;

const variants = APP_BUTTON;

const sizes = {
  sm: "h-9 px-3.5 text-[13.5px] gap-1.5 rounded-[12px]",
  md: "h-11 px-5 text-[15px] gap-2 rounded-[14px]",
  lg: "h-12 px-6 text-[16px] gap-2 rounded-btn",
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

/** App button: primary (Color 01), light (white, turns Color 01 on hover), ghost, outline. */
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
    APP_BUTTON_BASE,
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
