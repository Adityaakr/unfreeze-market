import type { Metadata, Viewport } from "next";
import { jetbrains, satoshi } from "./fonts";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Unfreeze — weekend risk desk for stock-backed loans on Solana",
    template: "%s · Unfreeze",
  },
  description:
    "Lending markets hold Friday's stock price all weekend. Unfreeze shows a live CoinGecko-built shadow price, projects your Kamino or Jupiter Lend loan at the unfreeze, and builds the fix before pricing resumes.",
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
  icons: { icon: "/favicon.svg" },
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${satoshi.variable} ${jetbrains.variable}`}>
      <body>{children}</body>
    </html>
  );
}
