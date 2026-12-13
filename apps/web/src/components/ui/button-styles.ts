/**
 * App button looks, shared by AppButton and ConnectButton. They follow the homepage template's
 * buttons: Color 01 fill with the 1.5px dark hairline that turns black on hover, and the white
 * button that turns Color 01 on hover.
 */
export const APP_BUTTON = {
  primary: "border-[1.5px] border-btn-line bg-primary text-white shadow-btn hover:bg-ink",
  light:
    "border border-line bg-white text-ink hover:border-primary hover:bg-primary hover:text-white",
  ghost: "bg-surface-2 text-ink hover:bg-surface-3",
  outline: "border border-line bg-white text-ink hover:border-lilac hover:bg-lilac-3",
} as const;

export type AppButtonVariant = keyof typeof APP_BUTTON;

export const APP_BUTTON_BASE =
  "inline-flex shrink-0 items-center justify-center font-medium whitespace-nowrap transition-[background-color,color,border-color,box-shadow,scale] duration-200 ease-out active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink/70 disabled:pointer-events-none disabled:opacity-45";
