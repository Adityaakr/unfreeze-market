import path from "node:path";
import type { NextConfig } from "next";

type ExternalFn = (
  data: { request?: string },
  cb: (err?: Error | null, result?: string) => void,
) => void;
type WebpackConfig = {
  resolve: { extensionAlias?: Record<string, string[]>; alias?: Record<string, unknown> };
  externals?: unknown;
  cache?: boolean | { type?: string; version?: string };
};

/**
 * Solana lending SDKs (wasm, native and optional modules) stay out of the server bundle. They are
 * imported from @unfreeze/lending, a transpiled workspace package, which serverExternalPackages
 * does not cover, so they are declared as webpack externals. Kamino SDKs are CommonJS, Jupiter's
 * are ESM-only.
 */
const CJS_EXTERNAL = /^@kamino-finance\/(klend-sdk|scope-sdk)(\/|$)/;
const ESM_EXTERNAL = /^@jup-ag\/(lend|lend-read)(\/|$)/;

const lendingExternals: ExternalFn = ({ request }, cb) => {
  if (request && CJS_EXTERNAL.test(request)) return cb(null, `commonjs ${request}`);
  if (request && ESM_EXTERNAL.test(request)) return cb(null, `import ${request}`);
  cb();
};

/**
 * The Cloudflare Workers build (`pnpm build:cf`, docs/deploy.md) sets UNFREEZE_HOST=cloudflare. It
 * swaps @unfreeze/lending for a stub (src/lib/host/lending-unavailable.ts): the Kamino and Jupiter
 * SDKs would put the worker at 3x the free plan's 3 MiB limit. Oracles and loans then come from
 * the recorder; fix transactions need the Vercel build.
 */
const CLOUDFLARE = process.env.UNFREEZE_HOST === "cloudflare";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  env: { NEXT_PUBLIC_UNFREEZE_HOST: CLOUDFLARE ? "cloudflare" : "vercel" },
  // Token, stock and protocol logos come from CoinGecko's image CDN (src/data/token-logos.json)
  // and load straight from it: no server-side resizing, so no image-optimisation CPU on any host.
  images: {
    unoptimized: true,
    remotePatterns: [{ protocol: "https", hostname: "coin-images.coingecko.com", pathname: "/**" }],
  },
  // Workspace packages ship TypeScript source.
  transpilePackages: [
    "@unfreeze/coingecko",
    "@unfreeze/engine",
    "@unfreeze/lending",
    "@unfreeze/cover-client",
    "@unfreeze/replica-client",
  ],
  // One product (docs/devnet.md): the old devnet area and the separate Markets page moved.
  // Query strings carry over, so ?wallet= and &loan= survive.
  async redirects() {
    return [
      { source: "/app/devnet", destination: "/app/portfolio", permanent: false },
      { source: "/app/devnet/fix", destination: "/app/portfolio/fix", permanent: false },
      { source: "/app/markets", destination: "/app/desk", permanent: false },
      {
        source: "/app/position",
        has: [{ type: "query", key: "net", value: "devnet" }],
        destination: "/app/portfolio",
        permanent: false,
      },
    ];
  },
  // Built with webpack (`--webpack`): @unfreeze/lending imports its TS files with NodeNext-style
  // `.js` extensions, which Turbopack does not map back to `.ts`.
  webpack: (config: WebpackConfig, { isServer }: { isServer: boolean }) => {
    config.resolve.extensionAlias = {
      ...config.resolve.extensionAlias,
      ".js": [".ts", ".tsx", ".js"],
    };
    // Next's cache key does not see the alias below. Without a cache per host, `build:cf` after a
    // plain `build` reuses modules bound to the real SDKs (27.5 MiB worker, not 11.3 MiB).
    if (CLOUDFLARE && typeof config.cache === "object" && config.cache.type === "filesystem")
      config.cache = { ...config.cache, version: `${config.cache.version ?? ""}|cloudflare` };
    if (isServer && CLOUDFLARE) {
      config.resolve.alias = {
        ...config.resolve.alias,
        "@unfreeze/lending$": path.resolve(process.cwd(), "src/lib/host/lending-unavailable.ts"),
      };
    }
    if (isServer) {
      const ext = config.externals;
      config.externals = [lendingExternals, ...(Array.isArray(ext) ? ext : ext ? [ext] : [])];
    }
    return config;
  },
};

export default nextConfig;
