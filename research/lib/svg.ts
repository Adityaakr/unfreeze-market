// Minimal SVG chart builders. Every chart carries a footer naming the script that made it.

export interface Series {
  name: string;
  color: string;
  points: Array<[number, number]>;
  dash?: string;
  width?: number;
}

export interface Panel {
  title: string;
  xLabel?: string;
  yLabel?: string;
  series?: Series[];
  bars?: { x0: number; x1: number; y: number; color?: string }[];
  vlines?: { x: number; color: string; label?: string; dash?: string }[];
  hlines?: { y: number; color: string; label?: string; dash?: string }[];
  xFormat?: (x: number) => string;
  yFormat?: (y: number) => string;
  xDomain?: [number, number];
  yDomain?: [number, number];
  xTicks?: number[];
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function niceTicks(lo: number, hi: number, n = 5): number[] {
  const span = hi - lo || 1;
  const step0 = span / n;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= n) ?? step0;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-12; v += step) out.push(Number(v.toPrecision(12)));
  return out;
}

function renderPanel(p: Panel, x0: number, y0: number, w: number, h: number): string {
  const padL = 56;
  const padR = 12;
  const padT = 26;
  const padB = 40;
  const iw = w - padL - padR;
  const ih = h - padT - padB;
  const xs: number[] = [];
  const ys: number[] = [];
  for (const s of p.series ?? []) for (const [x, y] of s.points) if (Number.isFinite(x) && Number.isFinite(y)) (xs.push(x), ys.push(y));
  for (const b of p.bars ?? []) (xs.push(b.x0, b.x1), ys.push(0, b.y));
  for (const v of p.vlines ?? []) xs.push(v.x);
  for (const hl of p.hlines ?? []) ys.push(hl.y);
  const [xmin, xmax] = p.xDomain ?? [Math.min(...xs), Math.max(...xs)];
  let [ymin, ymax] = p.yDomain ?? [Math.min(...ys), Math.max(...ys)];
  if (!p.yDomain) {
    const pad = (ymax - ymin) * 0.06 || 1;
    ymin -= p.bars?.length ? 0 : pad;
    ymax += pad;
  }
  const sx = (x: number) => x0 + padL + ((x - xmin) / (xmax - xmin || 1)) * iw;
  const sy = (y: number) => y0 + padT + ih - ((y - ymin) / (ymax - ymin || 1)) * ih;
  const xf = p.xFormat ?? ((x: number) => String(Number(x.toPrecision(4))));
  const yf = p.yFormat ?? ((y: number) => String(Number(y.toPrecision(4))));
  const parts: string[] = [];
  parts.push(`<text x="${x0 + padL}" y="${y0 + 16}" class="t">${esc(p.title)}</text>`);
  parts.push(`<rect x="${x0 + padL}" y="${y0 + padT}" width="${iw}" height="${ih}" class="frame"/>`);
  for (const t of niceTicks(ymin, ymax)) {
    parts.push(`<line x1="${x0 + padL}" x2="${x0 + padL + iw}" y1="${sy(t)}" y2="${sy(t)}" class="grid"/>`);
    parts.push(`<text x="${x0 + padL - 6}" y="${sy(t) + 4}" class="ax" text-anchor="end">${esc(yf(t))}</text>`);
  }
  for (const t of p.xTicks ?? niceTicks(xmin, xmax, 6)) {
    if (t < xmin - 1e-9 || t > xmax + 1e-9) continue;
    parts.push(`<line x1="${sx(t)}" x2="${sx(t)}" y1="${y0 + padT + ih}" y2="${y0 + padT + ih + 4}" class="axl"/>`);
    parts.push(`<text x="${sx(t)}" y="${y0 + padT + ih + 16}" class="ax" text-anchor="middle">${esc(xf(t))}</text>`);
  }
  if (p.xLabel) parts.push(`<text x="${x0 + padL + iw / 2}" y="${y0 + h - 6}" class="ax" text-anchor="middle">${esc(p.xLabel)}</text>`);
  if (p.yLabel)
    parts.push(`<text transform="translate(${x0 + 12},${y0 + padT + ih / 2}) rotate(-90)" class="ax" text-anchor="middle">${esc(p.yLabel)}</text>`);
  for (const b of p.bars ?? []) {
    const y = sy(Math.max(b.y, ymin));
    parts.push(
      `<rect x="${sx(b.x0)}" y="${y}" width="${Math.max(0.5, sx(b.x1) - sx(b.x0) - 0.5)}" height="${Math.max(0, sy(ymin) - y)}" fill="${b.color ?? "#9aa4b2"}"/>`,
    );
  }
  for (const v of p.vlines ?? []) {
    parts.push(`<line x1="${sx(v.x)}" x2="${sx(v.x)}" y1="${y0 + padT}" y2="${y0 + padT + ih}" stroke="${v.color}" stroke-dasharray="${v.dash ?? "4 3"}"/>`);
    if (v.label) parts.push(`<text x="${sx(v.x) + 3}" y="${y0 + padT + 11}" class="lbl" fill="${v.color}">${esc(v.label)}</text>`);
  }
  for (const hl of p.hlines ?? []) {
    parts.push(`<line x1="${x0 + padL}" x2="${x0 + padL + iw}" y1="${sy(hl.y)}" y2="${sy(hl.y)}" stroke="${hl.color}" stroke-dasharray="${hl.dash ?? "4 3"}"/>`);
    if (hl.label) parts.push(`<text x="${x0 + padL + iw - 3}" y="${sy(hl.y) - 4}" class="lbl" text-anchor="end" fill="${hl.color}">${esc(hl.label)}</text>`);
  }
  for (const s of p.series ?? []) {
    let d = "";
    let pen = false;
    for (const [x, y] of s.points) {
      if (!Number.isFinite(y) || !Number.isFinite(x)) {
        pen = false;
        continue;
      }
      d += `${pen ? "L" : "M"}${sx(x).toFixed(1)},${sy(Math.min(Math.max(y, ymin), ymax)).toFixed(1)}`;
      pen = true;
    }
    parts.push(`<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.width ?? 1.6}"${s.dash ? ` stroke-dasharray="${s.dash}"` : ""}/>`);
  }
  // legend
  let lx = x0 + padL + 8;
  for (const s of p.series ?? []) {
    if (!s.name) continue;
    parts.push(`<line x1="${lx}" x2="${lx + 16}" y1="${y0 + padT + 12}" y2="${y0 + padT + 12}" stroke="${s.color}" stroke-width="2"${s.dash ? ` stroke-dasharray="${s.dash}"` : ""}/>`);
    parts.push(`<text x="${lx + 20}" y="${y0 + padT + 16}" class="lg">${esc(s.name)}</text>`);
    lx += 28 + s.name.length * 6.2;
  }
  return parts.join("\n");
}

export function chart(opts: { title: string; subtitle?: string; panels: Panel[]; cols?: number; panelW?: number; panelH?: number; script: string; coingecko?: boolean }): string {
  const cols = opts.cols ?? Math.min(2, opts.panels.length);
  const rows = Math.ceil(opts.panels.length / cols);
  const pw = opts.panelW ?? 460;
  const ph = opts.panelH ?? 280;
  const top = opts.subtitle ? 58 : 40;
  const W = cols * pw + 20;
  const H = top + rows * ph + 34;
  const body = opts.panels.map((p, i) => renderPanel(p, 10 + (i % cols) * pw, top + Math.floor(i / cols) * ph, pw, ph)).join("\n");
  const foot = `Made by ${opts.script}${opts.coingecko ? " · Data by CoinGecko API" : ""}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">
<style>.t{font-size:13px;font-weight:600;fill:#1b2430}.h{font-size:16px;font-weight:700;fill:#0e1520}.s{font-size:12px;fill:#4a5565}.ax{font-size:10.5px;fill:#5b6675}.lg{font-size:10.5px;fill:#2b3440}.lbl{font-size:10px}.grid{stroke:#e8ebef}.axl{stroke:#9aa4b2}.frame{fill:none;stroke:#cfd5dc}.f{font-size:10.5px;fill:#6b7685}</style>
<rect width="100%" height="100%" fill="#ffffff"/>
<text x="16" y="24" class="h">${esc(opts.title)}</text>
${opts.subtitle ? `<text x="16" y="44" class="s">${esc(opts.subtitle)}</text>` : ""}
${body}
<text x="16" y="${H - 12}" class="f">${esc(foot)}</text>
</svg>
`;
}

export const COLORS = {
  oracle: "#d97706",
  shadow: "#2563eb",
  band: "#93c5fd",
  ref: "#111827",
  safe: "#16a34a",
  watch: "#ca8a04",
  risk: "#dc2626",
  grey: "#9aa4b2",
  fit: "#7c3aed",
};
