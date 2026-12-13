import type { Metadata, Viewport } from "next";
import { mono, sans } from "./fonts";
import "./globals.css";

const OG_ALT = "Unfreeze: weekend risk desk for stock-backed loans on Solana";

export const metadata: Metadata = {
  title: {
    default: "Unfreeze — weekend risk desk for stock-backed loans on Solana",
    template: "%s · Unfreeze",
  },
  description:
    "Lending markets hold Friday's stock price all weekend. Unfreeze shows a live CoinGecko-built shadow price, projects your Kamino or Jupiter Lend loan at the unfreeze, and builds the fix before pricing resumes.",
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://unfreeze-market.vercel.app"),
  icons: { icon: "/favicon.svg" },
  // A static card (public/og.png), not a generated one: nothing to render on the server.
  openGraph: {
    siteName: "Unfreeze",
    type: "website",
    images: [{ url: "/og.png", width: 1200, height: 630, alt: OG_ALT }],
  },
  twitter: { card: "summary_large_image", images: [{ url: "/og.png", alt: OG_ALT }] },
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
