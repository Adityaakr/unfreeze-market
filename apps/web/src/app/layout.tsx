import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Unfreeze — weekend risk desk for stock-backed loans on Solana",
  description:
    "See what a tokenized-stock loan is worth while the lending oracle is frozen for the weekend, and fix it before pricing resumes.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
