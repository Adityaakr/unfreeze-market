import type { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

const clip = (s: string | null, n: number) => (s ?? "").slice(0, n);
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Square Blink image (SVG, which the Solana Actions spec accepts): the loan's health at the shadow
 * price against the frozen oracle. Numbers come from the query. Plain SVG text, so it costs no
 * image rendering on the server (the earlier next/og PNG ran resvg on every request).
 */
export function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const h = esc(clip(q.get("h"), 6));
  const o = esc(clip(q.get("o"), 6));
  const t = esc(clip(q.get("t"), 5) || "1.25");
  const s = esc(clip(q.get("s"), 24));
  const m = esc(clip(q.get("m"), 32));
  const done = q.get("done") === "1";
  const hv = Number(h);
  const tone = !h ? "#7350ff" : hv < 1.05 ? "#f04438" : hv < Number(t) ? "#f79009" : "#12b76a";
  const body = done
    ? `<text x="56" y="560" font-size="76" font-weight="700">Fix sent</text>
  <text x="56" y="612" font-size="30" opacity="0.8">The loan is re-read from chain in Unfreeze.</text>`
    : h
      ? `<text x="56" y="420" font-size="30" opacity="0.8">${s ? `${s} · ${m}` : "Stock-backed loan"}</text>
  <text x="56" y="560" font-size="150" font-weight="700" fill="${tone}">${h}</text>
  <text x="${56 + h.length * 86 + 18}" y="560" font-size="30" opacity="0.85">health at shadow</text>
  <text x="56" y="630" font-size="32" opacity="0.85">Frozen oracle says ${o || "–"} · target ${t}</text>`
      : `<text x="56" y="470" font-size="68" font-weight="700">Fix your loan before</text>
  <text x="56" y="545" font-size="68" font-weight="700">the unfreeze</text>
  <text x="56" y="610" font-size="30" opacity="0.8">Sized to health ${t} at the CoinGecko shadow price</text>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800" viewBox="0 0 800 800" font-family="Helvetica, Arial, sans-serif" fill="white">
  <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#0c0a1f"/><stop offset="0.55" stop-color="#2a1a6e"/><stop offset="1" stop-color="#7350ff"/>
  </linearGradient></defs>
  <rect width="800" height="800" fill="url(#bg)"/>
  <rect x="56" y="56" width="44" height="44" rx="12" fill="white"/>
  <text x="78" y="89" font-size="30" font-weight="700" fill="#7350ff" text-anchor="middle">U</text>
  <text x="116" y="90" font-size="34" font-weight="700">Unfreeze</text>
  ${body}
  <text x="56" y="744" font-size="24" opacity="0.75">Simulated on mainnet · you sign</text>
  <text x="744" y="744" font-size="24" opacity="0.75" text-anchor="end">Data by CoinGecko API</text>
</svg>`;
  return new Response(svg, {
    headers: {
      "content-type": "image/svg+xml; charset=utf-8",
      "cache-control": "public, max-age=60",
      "access-control-allow-origin": "*",
    },
  });
}
