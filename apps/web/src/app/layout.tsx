import type { Metadata, Viewport } from "next";
import { geist, geistMono, jetbrains, satoshi } from "./fonts";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Unfreeze — weekend risk desk for stock-backed loans on Solana",
    template: "%s · Unfreeze",
  },
  description:
    "Lending markets hold Friday's stock price all weekend. Unfreeze shows a live CoinGecko-built shadow price, projects your Kamino or Jupiter Lend loan at the unfreeze, and builds the fix before pricing resumes.",
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://unfreeze-market.vercel.app"),
  icons: { icon: "/favicon.svg" },
  openGraph: { siteName: "Unfreeze", type: "website" },
  twitter: { card: "summary_large_image" },
  alternates: {
    types: { "text/plain": "/llms.txt", "application/json": "/openapi.json" },
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#070b16" },
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${satoshi.variable} ${jetbrains.variable} ${geist.variable} ${geistMono.variable}`}
    >
      <body>{children}</body>
    </html>
  );
}
