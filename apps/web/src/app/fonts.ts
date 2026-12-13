import localFont from "next/font/local";
import { Geist, Geist_Mono, JetBrains_Mono } from "next/font/google";

/** Satoshi (Fontshare, free licence) for all text. */
export const satoshi = localFont({
  src: [
    { path: "./fonts/Satoshi-Regular.woff2", weight: "400", style: "normal" },
    { path: "./fonts/Satoshi-Medium.woff2", weight: "500", style: "normal" },
    { path: "./fonts/Satoshi-Bold.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-satoshi",
  display: "swap",
});

/** Monospace face for every number. */
export const jetbrains = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-jetbrains",
  display: "swap",
});

/**
 * App type: Geist for UI text, Geist Mono for every number (tabular). Variable fonts, one file
 * each. The marketing homepage keeps Satoshi; `.theme-app` switches the sans and mono tokens.
 */
export const geist = Geist({
  subsets: ["latin"],
  variable: "--font-geist",
  display: "swap",
});

export const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
  display: "swap",
});
