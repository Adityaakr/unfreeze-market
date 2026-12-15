// After `opennextjs-cloudflare build`: copy the pages Next prerendered at build time (the landing
// page, /market, robots.txt, sitemap.xml) into the Worker's static assets. Cloudflare serves a matching
// asset without running the Worker, so these cost no Worker CPU and no request quota
// (docs/deploy.md). Client-side navigations to them get HTML instead of an RSC payload, and Next
// falls back to a full page load.
import { copyFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const app = join(process.cwd(), ".next/server/app");
const assets = join(process.cwd(), ".open-next/assets");
const files = [
  ["index.html", "index.html"],
  ["market.html", "market.html"],
  ["robots.txt.body", "robots.txt"],
  ["sitemap.xml.body", "sitemap.xml"],
];
for (const [from, to] of files) {
  const src = join(app, from);
  if (!existsSync(src)) throw new Error(`cf-static: ${src} missing (is the page still static?)`);
  copyFileSync(src, join(assets, to));
  console.log(`cf-static: ${from} -> assets/${to}`);
}
