import type { MetadataRoute } from "next";

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? "https://unfreeze-market.vercel.app";

const PATHS = [
  "/",
  "/market",
  "/app/desk",
  "/app/position",
  "/app/fix",
  "/app/cover",
  "/app/alerts",
  "/app/portfolio",
  "/app/called-shot",
  "/app/coingecko",
  "/app/lender",
  "/app/replay",
  "/llms.txt",
  "/llms-full.txt",
  "/openapi.json",
];

export default function sitemap(): MetadataRoute.Sitemap {
  return PATHS.map((p) => ({ url: `${SITE}${p}` }));
}
