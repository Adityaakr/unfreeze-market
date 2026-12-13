import { Geist_Mono, Instrument_Sans } from "next/font/google";

/*
 * Type system: one sans for every heading and paragraph, one mono for every number.
 * Both are variable (OFL), self-hosted by next/font at build time (no request to Google at
 * runtime), with `display: swap` and a metric-matched fallback (`adjustFontFallback`, on by
 * default) so the swap does not move the layout. The tokens that use them live in globals.css.
 */

/** Instrument Sans (wght 400–700): headings, UI and body, homepage and app. */
export const sans = Instrument_Sans({
  subsets: ["latin"],
  variable: "--font-instrument",
  display: "swap",
});

/** Geist Mono (wght 100–900): every figure, tabular. */
export const mono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
  display: "swap",
});
