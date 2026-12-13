// Renders every .excalidraw file in this folder to a self-contained .svg that GitHub can show
// in a README: hand-drawn strokes from roughjs (vendored, MIT) and the Excalifont Latin subset
// (vendored, OFL-1.1) embedded as a data URI. No install, no browser.
//
//   node docs/diagrams/render.mjs            # all files
//   node docs/diagrams/render.mjs system     # one file
//
// Supports what the diagrams here use: rectangle (sharp or rounded), ellipse, diamond, line,
// arrow (straight or curved, end and start arrowheads), text (left, centre, right; multi-line),
// solid and dashed strokes, solid, hachure and cross-hatch fills. Element seeds are kept, so a
// re-render of an unchanged file gives the same strokes.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import rough from "./vendor/rough.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const FONT = readFileSync(join(HERE, "vendor", "Excalifont-Latin.woff2")).toString("base64");
const PAD = 30;

const esc = (s) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const num = (n) => Math.round(n * 100) / 100;

function roundedRectPath(x, y, w, h) {
  const r = Math.min(32, Math.min(w, h) * 0.25);
  return (
    `M ${x + r} ${y} L ${x + w - r} ${y} Q ${x + w} ${y}, ${x + w} ${y + r} ` +
    `L ${x + w} ${y + h - r} Q ${x + w} ${y + h}, ${x + w - r} ${y + h} ` +
    `L ${x + r} ${y + h} Q ${x} ${y + h}, ${x} ${y + h - r} L ${x} ${y + r} Q ${x} ${y}, ${x + r} ${y}`
  );
}

function bounds(els) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const e of els) {
    const pts = e.points
      ? e.points.map(([px, py]) => [e.x + px, e.y + py])
      : [
          [e.x, e.y],
          [e.x + e.width, e.y + e.height],
        ];
    for (const [px, py] of pts) {
      minX = Math.min(minX, px);
      minY = Math.min(minY, py);
      maxX = Math.max(maxX, px);
      maxY = Math.max(maxY, py);
    }
  }
  return { minX, minY, maxX, maxY };
}

function options(e) {
  const filled = e.backgroundColor && e.backgroundColor !== "transparent";
  return {
    seed: e.seed,
    roughness: e.roughness,
    stroke: e.strokeColor,
    strokeWidth: e.strokeWidth,
    fill: filled ? e.backgroundColor : undefined,
    fillStyle: e.fillStyle,
    hachureGap: e.strokeWidth * 4,
    fillWeight: e.strokeWidth / 2,
    disableMultiStroke: e.strokeStyle !== "solid",
    preserveVertices: true,
  };
}

function arrowhead(gen, tip, from, e) {
  const [tx, ty] = tip;
  const [fx, fy] = from;
  const len = Math.min(22, Math.hypot(tx - fx, ty - fy) * 0.6);
  const a = Math.atan2(ty - fy, tx - fx);
  const wing = (d) => [tx - len * Math.cos(a + d), ty - len * Math.sin(a + d)];
  const o = { ...options(e), fill: undefined };
  return [gen.line(...wing(Math.PI / 7), tx, ty, o), gen.line(...wing(-Math.PI / 7), tx, ty, o)];
}

function drawables(gen, e) {
  const o = options(e);
  switch (e.type) {
    case "rectangle":
      return [
        e.roundness
          ? gen.path(roundedRectPath(e.x, e.y, e.width, e.height), o)
          : gen.rectangle(e.x, e.y, e.width, e.height, o),
      ];
    case "ellipse":
      return [gen.ellipse(e.x + e.width / 2, e.y + e.height / 2, e.width, e.height, o)];
    case "diamond":
      return [
        gen.polygon(
          [
            [e.x + e.width / 2, e.y],
            [e.x + e.width, e.y + e.height / 2],
            [e.x + e.width / 2, e.y + e.height],
            [e.x, e.y + e.height / 2],
          ],
          o,
        ),
      ];
    case "line":
    case "arrow": {
      const pts = e.points.map(([px, py]) => [e.x + px, e.y + py]);
      const lo = { ...o, fill: undefined };
      const out = [e.roundness && pts.length > 2 ? gen.curve(pts, lo) : gen.linearPath(pts, lo)];
      if (e.type === "arrow") {
        const n = pts.length;
        if (e.endArrowhead) out.push(...arrowhead(gen, pts[n - 1], pts[n - 2], e));
        if (e.startArrowhead) out.push(...arrowhead(gen, pts[0], pts[1], e));
      }
      return out;
    }
    default:
      return [];
  }
}

function textSvg(e) {
  const size = e.fontSize;
  const lh = size * (e.lineHeight ?? 1.25);
  const anchor = e.textAlign === "center" ? "middle" : e.textAlign === "right" ? "end" : "start";
  const x =
    e.textAlign === "center" ? e.x + e.width / 2 : e.textAlign === "right" ? e.x + e.width : e.x;
  const lines = e.text.split("\n");
  const tspans = lines
    .map((l, i) => `<tspan x="${num(x)}" y="${num(e.y + i * lh + lh * 0.78)}">${esc(l)}</tspan>`)
    .join("");
  return `<text font-family="Excalifont, Virgil, 'Comic Sans MS', cursive" font-size="${size}" fill="${e.strokeColor}" text-anchor="${anchor}">${tspans}</text>`;
}

function render(file) {
  const doc = JSON.parse(readFileSync(file, "utf8"));
  const els = doc.elements.filter((e) => !e.isDeleted);
  const { minX, minY, maxX, maxY } = bounds(els);
  const w = Math.ceil(maxX - minX + PAD * 2);
  const h = Math.ceil(maxY - minY + PAD * 2);
  const gen = rough.generator();
  const body = [];
  for (const e of els) {
    if (e.type === "text") {
      body.push(textSvg(e));
      continue;
    }
    const dash = e.strokeStyle === "dashed" ? ` stroke-dasharray="8 ${8 + e.strokeWidth}"` : "";
    for (const d of drawables(gen, e)) {
      for (const p of gen.toPaths(d)) {
        const isStroke = p.fill === "none" && p.stroke === e.strokeColor;
        body.push(
          `<path d="${p.d}" stroke="${p.stroke}" stroke-width="${num(p.strokeWidth)}" fill="${p.fill ?? "none"}"${isStroke ? dash : ""} stroke-linecap="round" stroke-linejoin="round"/>`,
        );
      }
    }
  }
  const bg = doc.appState?.viewBackgroundColor ?? "#ffffff";
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${num(minX - PAD)} ${num(minY - PAD)} ${w} ${h}">` +
    `<!-- Rendered from ${basename(file)} by docs/diagrams/render.mjs. Edit the .excalidraw, then re-render. -->` +
    `<defs><style>@font-face{font-family:Excalifont;src:url(data:font/woff2;base64,${FONT}) format("woff2");}</style></defs>` +
    `<rect x="${num(minX - PAD)}" y="${num(minY - PAD)}" width="${w}" height="${h}" rx="18" fill="${bg}"/>` +
    body.join("") +
    `</svg>\n`;
  const out = file.replace(/\.excalidraw$/, ".svg");
  writeFileSync(out, svg);
  console.log(
    `rendered docs/diagrams/${basename(out)} (${w}x${h}, ${Math.round(svg.length / 1024)} KB)`,
  );
}

const only = process.argv[2];
for (const f of readdirSync(HERE)
  .filter((n) => n.endsWith(".excalidraw"))
  .sort()) {
  if (only && basename(f, ".excalidraw") !== only) continue;
  render(join(HERE, f));
}
