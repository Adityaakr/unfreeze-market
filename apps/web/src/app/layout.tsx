import type { Metadata, Viewport } from "next";
import { mono, sans } from "./fonts";
import "./globals.css";

const TITLE = "Unfreeze — The 24/7 price layer for tokenized stocks";
const DESCRIPTION =
  "Tokenized stocks trade around the clock, but lending markets price them at Friday's close all weekend. Unfreeze delivers a live weekend price with a confidence grade, and scores it in public at every reopen.";
const OG_ALT = "Unfreeze: the 24/7 price layer for tokenized stocks";

export const metadata: Metadata = {
  title: {
    default: TITLE,
    template: "%s · Unfreeze",
  },
  description: DESCRIPTION,
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://unfreeze-market.vercel.app"),
  icons: { icon: "/favicon.svg" },
  // A static card (public/og.png), not a generated one: nothing to render on the server.
  openGraph: {
    siteName: "Unfreeze",
    type: "website",
    title: TITLE,
    description: DESCRIPTION,
    images: [{ url: "/og.png", width: 1200, height: 630, alt: OG_ALT }],
  },
  twitter: {
    card: "summary_large_image",
    title: TITLE,
    description: DESCRIPTION,
    images: [{ url: "/og.png", alt: OG_ALT }],
  },
  alternates: {
    types: { "text/plain": "/llms.txt", "application/json": "/openapi.json" },
  },
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
