// Writes the .excalidraw sources in this folder. Each file opens in https://excalidraw.com
// (File > Open) for editing; render.mjs turns every .excalidraw here into an .svg for GitHub.
//
//   node docs/diagrams/author.mjs && node docs/diagrams/render.mjs
//
// The weekend-gap chart is plotted from research/out/replay-2026-11-07-drop.json, so its lines
// are the replay's real hourly shadow and oracle prices, not a sketch.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");

const C = {
  ink: "#1e1e1e",
  muted: "#6b7280",
  primary: "#7350ff",
  lilac: "#ddc9ff",
  sky: "#3381ff",
  ice: "#d6e6ff",
  risk: "#f04438",
  riskBg: "#fde2df",
  safe: "#12b76a",
  safeBg: "#d9f7e8",
  watch: "#f79009",
  watchBg: "#fff1d6",
  cg: "#8dc63f",
  cgBg: "#e8f5d6",
  sol: "#9945ff",
  solBg: "#eee3ff",
  grey: "#f1f3f5",
  white: "#ffffff",
};

let counter = 0;
function seedFor(id) {
  let h = 2166136261;
  for (const ch of id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h % 2147483647;
}

function base(type, id, x, y, w, h, o = {}) {
  return {
    id,
    type,
    x,
    y,
    width: w,
    height: h,
    angle: 0,
    strokeColor: o.stroke ?? C.ink,
    backgroundColor: o.fill ?? "transparent",
    fillStyle: o.fillStyle ?? "solid",
    strokeWidth: o.strokeWidth ?? 2,
    strokeStyle: o.dashed ? "dashed" : "solid",
    roughness: o.roughness ?? 1,
    opacity: 100,
    groupIds: [],
    frameId: null,
    roundness:
      o.round === false
        ? null
        : type === "rectangle"
          ? { type: 3 }
          : type === "diamond"
            ? { type: 2 }
            : null,
    seed: seedFor(id),
    version: 1,
    versionNonce: seedFor(id + "n"),
    isDeleted: false,
    boundElements: null,
    updated: 1765584000000,
    link: null,
    locked: false,
  };
}

function textSize(str, size) {
  const lines = str.split("\n");
  const w = Math.max(...lines.map((l) => l.length)) * size * 0.52;
  return { w, h: lines.length * size * 1.25 };
}

function text(els, x, y, str, o = {}) {
  const id = o.id ?? `t${++counter}`;
  const size = o.size ?? 20;
  const { w, h } = textSize(str, size);
  const align = o.align ?? "left";
  const left = align === "center" ? x - w / 2 : align === "right" ? x - w : x;
  els.push({
    ...base("text", id, left, y, w, h, { stroke: o.color ?? C.ink, roughness: 0 }),
    roundness: null,
    text: str,
    originalText: str,
    fontSize: size,
    fontFamily: 5,
    textAlign: align,
    verticalAlign: "top",
    containerId: o.containerId ?? null,
    autoResize: true,
    lineHeight: 1.25,
  });
  return id;
}

/** A shape with a centred label bound to it, as Excalidraw stores a labelled box. */
function box(els, x, y, w, h, label, o = {}) {
  const id = o.id ?? `b${++counter}`;
  const shape = base(o.shape ?? "rectangle", id, x, y, w, h, o);
  els.push(shape);
  if (label) {
    const size = o.size ?? 20;
    const { w: tw, h: th } = textSize(label, size);
    const tid = `${id}-label`;
    els.push({
      ...base("text", tid, x + (w - tw) / 2, y + (h - th) / 2, tw, th, {
        stroke: o.color ?? C.ink,
        roughness: 0,
      }),
      roundness: null,
      text: label,
      originalText: label,
      fontSize: size,
      fontFamily: 5,
      textAlign: "center",
      verticalAlign: "middle",
      containerId: id,
      autoResize: true,
      lineHeight: 1.25,
    });
    shape.boundElements = [{ type: "text", id: tid }];
  }
  return { id, x, y, w, h, cx: x + w / 2, cy: y + h / 2, r: x + w, b: y + h };
}

function polyline(els, type, pts, o = {}) {
  const id = o.id ?? `${type[0]}${++counter}`;
  const [x0, y0] = pts[0];
  const rel = pts.map(([x, y]) => [x - x0, y - y0]);
  const xs = rel.map((p) => p[0]);
  const ys = rel.map((p) => p[1]);
  els.push({
    ...base(
      type,
      id,
      x0,
      y0,
      Math.max(...xs) - Math.min(...xs),
      Math.max(...ys) - Math.min(...ys),
      o,
    ),
    roundness: o.curved ? { type: 2 } : null,
    points: rel,
    lastCommittedPoint: null,
    startBinding: null,
    endBinding: null,
    startArrowhead: o.startArrow ? "arrow" : null,
    endArrowhead: type === "arrow" ? (o.endArrow === false ? null : "arrow") : null,
    elbowed: false,
  });
  return id;
}

const arrow = (els, pts, o) => polyline(els, "arrow", pts, o);
const line = (els, pts, o) => polyline(els, "line", pts, o);

function save(name, els) {
  const file = {
    type: "excalidraw",
    version: 2,
    source: "https://github.com/Adityaakr/unfreeze-market/tree/main/docs/diagrams/author.mjs",
    elements: els,
    appState: { viewBackgroundColor: "#ffffff", gridSize: 20 },
    files: {},
  };
  writeFileSync(join(HERE, `${name}.excalidraw`), JSON.stringify(file, null, 2) + "\n");
  console.log(`wrote docs/diagrams/${name}.excalidraw (${els.length} elements)`);
}

// ---------------------------------------------------------------------------------------------
// 1. The weekend gap: NVDA, 6-9 Nov 2026, from the replay dataset.
function weekendGap() {
  counter = 0;
  const els = [];
  const replay = JSON.parse(
    readFileSync(join(ROOT, "research/out/replay-2026-11-07-drop.json"), "utf8"),
  );
  const t0 = Date.parse("2026-11-06T21:00:00Z"); // Fri 16:00 ET, regular close
  const tEnd = Date.parse("2026-11-09T15:00:00Z"); // Mon 10:00 ET
  const X0 = 110;
  const X1 = 1110;
  const hours = (tEnd - t0) / 3.6e6;
  const x = (t) => X0 + ((t - t0) / 3.6e6 / hours) * (X1 - X0);
  const P_HI = 192;
  const P_LO = 170;
  const Y0 = 220;
  const Y1 = 570;
  const y = (p) => Y0 + ((P_HI - p) / (P_HI - P_LO)) * (Y1 - Y0);

  text(els, 40, 28, "The weekend gap: Nvidia, 6 to 9 November 2026", { size: 32 });
  text(
    els,
    40,
    76,
    "Kamino's NVDAx oracle held Friday's price for 65 hours. The token market kept trading, then the move landed at once.",
    { size: 18, color: C.muted },
  );

  const tFreezeKamino = t0;
  const tT1 = Date.parse(replay.times.T1);
  const tT2 = Date.parse(replay.times.T2);
  const tStep = Date.parse(replay.oracle.freezeByMarket.xstocks.unfreezeHour);

  // Frozen window.
  box(els, x(tFreezeKamino), Y0 - 40, x(tStep) - x(tFreezeKamino), Y1 - Y0 + 40, "", {
    fill: C.ice,
    fillStyle: "hachure",
    stroke: C.sky,
    strokeWidth: 1,
    dashed: true,
    round: false,
  });
  text(
    els,
    x(tFreezeKamino) + 14,
    Y0 - 32,
    "Oracle frozen on Kamino (Fri 16:00 to Mon ~09:00 ET)",
    {
      size: 18,
      color: C.sky,
    },
  );

  // Axis and day ticks.
  line(
    els,
    [
      [X0, Y1 + 10],
      [X1, Y1 + 10],
    ],
    { strokeWidth: 2 },
  );
  const ticks = [
    ["2026-11-06T21:00:00Z", "Fri 16:00"],
    ["2026-11-07T05:00:00Z", "Sat 00:00"],
    ["2026-11-08T05:00:00Z", "Sun 00:00"],
    [replay.times.T1, "T1 Sun 20:00"],
    [replay.times.T2, "T2 Mon 09:30"],
  ];
  for (const [iso, label] of ticks) {
    const tx = x(Date.parse(iso));
    line(
      els,
      [
        [tx, Y1 + 4],
        [tx, Y1 + 18],
      ],
      { strokeWidth: 2 },
    );
    text(els, tx, Y1 + 24, label, { size: 16, align: "center", color: C.muted });
  }
  text(els, X1, Y1 + 50, "times ET", { size: 14, align: "right", color: C.muted });

  // Price gridlines.
  for (const p of [190, 185, 180, 175]) {
    line(
      els,
      [
        [X0, y(p)],
        [X0 + 10, y(p)],
      ],
      { strokeWidth: 1, stroke: C.muted },
    );
    text(els, X0 - 8, y(p) - 10, `$${p}`, { size: 15, align: "right", color: C.muted });
  }

  // Shadow price, hourly from the 5-minute replay timeline.
  const cols = replay.timelineColumns;
  const iT = cols.indexOf("t");
  const iS = cols.indexOf("shadow");
  const iO = cols.indexOf("oracleXstocks");
  const byHour = new Map();
  for (const row of replay.timeline) {
    const t = Date.parse(row[iT]);
    if (t < t0 || t > tEnd || row[iS] == null) continue;
    byHour.set(Math.floor((t - t0) / 3.6e6), [t, row[iS]]);
  }
  const shadowPts = [...byHour.values()].sort((a, b) => a[0] - b[0]).map(([t, p]) => [x(t), y(p)]);
  line(els, shadowPts, { stroke: C.primary, strokeWidth: 3, roughness: 0.6 });

  // Kamino xStocks oracle: flat, then the step.
  const frozen = replay.oracle.frozenPriceXstocks;
  const stepPrice = replay.oracle.freezeByMarket.xstocks.unfreezePrice;
  line(
    els,
    [
      [x(t0), y(frozen)],
      [x(tStep), y(frozen)],
      [x(tStep), y(stepPrice)],
      [X1, y(stepPrice)],
    ],
    { stroke: C.ink, strokeWidth: 3, roughness: 0.6 },
  );
  void iO;

  // Legend.
  line(
    els,
    [
      [40, 136],
      [80, 136],
    ],
    { stroke: C.ink, strokeWidth: 3 },
  );
  text(els, 90, 124, "Kamino xStocks oracle (what the loan sees)", { size: 17 });
  line(
    els,
    [
      [520, 136],
      [560, 136],
    ],
    { stroke: C.primary, strokeWidth: 3 },
  );
  text(els, 570, 124, "Shadow price (NVDAx token market, hourly)", { size: 17, color: C.primary });

  // Annotations, all from the replay file.
  text(els, x(t0) + 120, y(frozen) + 12, `held at $${frozen.toFixed(2)} all weekend`, { size: 18 });
  const s1 = replay.shadow.atT1.price;
  arrow(
    els,
    [
      [x(tT1) - 150, y(s1) + 90],
      [x(tT1) - 6, y(s1) + 6],
    ],
    { stroke: C.primary, strokeWidth: 2, curved: true },
  );
  text(
    els,
    x(tT1) - 330,
    y(s1) + 92,
    `T1: shadow $${s1.toFixed(2)}\n(${(replay.shadow.atT1.vsOraclePct * 100).toFixed(1)}% vs frozen)`,
    {
      size: 17,
      color: C.primary,
    },
  );
  const open = replay.reference.mondayOpen;
  text(
    els,
    x(tT2) + 16,
    y(open) + 8,
    `Mon open $${open.toFixed(2)}\n(${(replay.reference.gapPct * 100).toFixed(1)}%)`,
    {
      size: 17,
    },
  );
  // The cliff.
  arrow(
    els,
    [
      [x(tStep) - 64, y(185.2)],
      [x(tStep) - 8, y(182)],
    ],
    { stroke: C.risk, strokeWidth: 3 },
  );
  text(
    els,
    x(tStep) - 250,
    y(186.4),
    `the cliff: ${(replay.oracle.freezeByMarket.xstocks.stepPct * 100).toFixed(1)}%\nin one step`,
    {
      size: 18,
      color: C.risk,
    },
  );

  text(
    els,
    40,
    Y1 + 84,
    "Source: research/out/replay-2026-11-07-drop.json (CoinGecko pool candles, Kamino reserve history). Unfreeze computations.",
    {
      size: 14,
      color: C.muted,
    },
  );
  save("weekend-gap", els);
}

// ---------------------------------------------------------------------------------------------
// 2. System: data in, engine, outputs, wallets.
function system() {
  counter = 0;
  const els = [];
  text(els, 40, 24, "Unfreeze: how the pieces fit", { size: 32 });
  text(els, 40, 70, "Keys stay on servers. Every transaction is signed in the user's own wallet.", {
    size: 18,
    color: C.muted,
  });

  const head = (x, label) => text(els, x, 116, label, { size: 18, color: C.muted });
  head(40, "DATA IN");
  head(420, "READ AND STORE");
  head(800, "COMPUTE AND SERVE");
  head(1180, "USERS AND CHAIN");

  const cg = box(
    els,
    40,
    150,
    320,
    190,
    "CoinGecko API (Analyst)\nRWA tickers, 2% depth\nequity perps (derivatives)\nSolana pools, OHLCV, trades\npublic treasury, WebSocket",
    {
      fill: C.cgBg,
      stroke: C.cg,
      size: 18,
    },
  );
  const sol = box(
    els,
    40,
    390,
    320,
    170,
    "Solana mainnet\nKamino klend reserves\nand obligations\nJupiter Lend vaults\nToken-2022 multipliers",
    {
      fill: C.solBg,
      stroke: C.sol,
      size: 18,
    },
  );
  const yahoo = box(els, 40, 610, 320, 90, "Daily stock bars\n(Yahoo Finance, research)", {
    dashed: true,
    size: 18,
  });

  const rec = box(
    els,
    420,
    150,
    320,
    190,
    "apps/recorder (Railway)\nevery minute in the freeze\nquotes, oracles, loans\ninto Postgres\nread-only JSON API",
    {
      fill: C.grey,
      size: 18,
    },
  );
  const lend = box(
    els,
    420,
    390,
    320,
    170,
    "@unfreeze/lending\nloan + oracle readers\nfix transaction builders\nsimulateTransaction",
    {
      fill: C.grey,
      size: 18,
    },
  );
  const res = box(
    els,
    420,
    600,
    320,
    110,
    "research/\nreplays, calibration, gaps\n(CoinGecko, Kamino history)",
    { fill: C.grey, size: 18 },
  );

  const eng = box(
    els,
    800,
    150,
    320,
    190,
    "@unfreeze/engine\npure functions, decimal.js\nshadow price, simulator\nfix sizing, cover pricing\nmarket calendar",
    {
      fill: C.lilac,
      stroke: C.primary,
      strokeWidth: 3,
      size: 18,
    },
  );
  const web = box(
    els,
    800,
    390,
    320,
    170,
    "apps/web (Vercel)\nDesk, Position, Fix\nCover, Lender, Replay\nJSON API, llms.txt",
    {
      fill: C.lilac,
      stroke: C.primary,
      size: 18,
    },
  );

  const user = box(els, 1180, 150, 260, 110, "Borrower or curator\nscreens + JSON API", {
    shape: "ellipse",
    size: 18,
  });
  const wallet = box(els, 1180, 300, 260, 110, "User's wallet\nsigns every transaction", {
    fill: C.safeBg,
    stroke: C.safe,
    size: 18,
  });
  const prog = box(els, 1180, 450, 260, 110, "gap-cover program\nAnchor, Solana devnet", {
    fill: C.solBg,
    stroke: C.sol,
    size: 18,
  });
  const keeper = box(els, 1180, 600, 260, 100, "cover keeper (Railway)\nfreeze, settle, claim", {
    fill: C.grey,
    size: 18,
  });

  // Arrows.
  arrow(els, [
    [cg.r, cg.cy],
    [rec.x, rec.cy],
  ]);
  text(els, cg.r + 8, cg.cy - 30, "server key", { size: 15, color: C.muted });
  arrow(
    els,
    [
      [sol.r, sol.y + 40],
      [rec.x, rec.b - 30],
    ],
    { curved: true },
  );
  arrow(els, [
    [sol.r, sol.cy + 20],
    [lend.x, lend.cy + 20],
  ]);
  arrow(
    els,
    [
      [yahoo.r, yahoo.cy],
      [res.x, res.cy],
    ],
    { dashed: true },
  );

  arrow(els, [
    [rec.r, rec.b - 40],
    [web.x, web.y + 30],
  ]);
  arrow(els, [
    [lend.r, lend.cy + 20],
    [web.x, web.cy + 20],
  ]);
  arrow(els, [
    [eng.cx, eng.b],
    [eng.cx, web.y],
  ]);
  text(els, eng.cx + 8, eng.b + 10, "imported", { size: 15, color: C.muted });
  arrow(
    els,
    [
      [res.r, res.cy],
      [770, res.cy],
      [770, eng.b - 40],
      [eng.x, eng.b - 40],
    ],
    { dashed: true },
  );
  text(els, 762, 566, "error distribution,\nweekend gaps", {
    size: 15,
    color: C.muted,
    align: "right",
  });

  arrow(els, [
    [web.r, web.y + 20],
    [1140, web.y + 20],
    [1140, user.cy],
    [user.x, user.cy],
  ]);
  arrow(els, [
    [web.r, web.cy],
    [wallet.x, wallet.cy + 20],
  ]);
  text(els, web.r, web.b + 8, "unsigned tx, simulated", {
    size: 15,
    color: C.muted,
    align: "right",
  });
  arrow(els, [
    [wallet.cx, wallet.b],
    [prog.cx, prog.y],
  ]);
  text(els, wallet.cx + 8, wallet.b + 6, "buy_cover", { size: 15, color: C.muted });
  arrow(els, [
    [keeper.cx, keeper.y],
    [prog.cx, prog.b],
  ]);
  arrow(
    els,
    [
      [wallet.x, wallet.b - 20],
      [1160, wallet.b - 20],
      [1160, 745],
      [sol.cx, 745],
      [sol.cx, sol.b],
    ],
    {
      stroke: C.safe,
    },
  );
  text(els, 400, 752, "fix: the wallet signs and sends it to mainnet", { size: 16, color: C.safe });

  save("system", els);
}

// ---------------------------------------------------------------------------------------------
// 3. Shadow price pipeline.
function shadowPrice() {
  counter = 0;
  const els = [];
  text(els, 40, 24, "One shadow price per stock, every minute", { size: 32 });
  text(
    els,
    40,
    70,
    "A liquidity-weighted median of every live price for the same share (packages/engine/src/shadow.ts)",
    {
      size: 18,
      color: C.muted,
    },
  );
  const steps = [
    ["1. Collect", "perps, tickers,\nSolana pools\n(CoinGecko)", C.cgBg, C.cg],
    [
      "2. Drop",
      "stale: 10 min perp,\n30 min pool\nanomaly flag\npool under $25k",
      C.riskBg,
      C.risk,
    ],
    ["3. Per share", "raw token price\n÷ Token-2022\nmultiplier", C.grey, C.ink],
    [
      "4. Weight",
      "pool reserve, max $2M\nticker 2% depth,\nmax $2M\nperp OI, max $20M",
      C.grey,
      C.ink,
    ],
    ["5. Median", "weighted median\n= shadow price\nband: p10 to p90", C.lilac, C.primary],
    [
      "6. Grade",
      "A: 3+ sources, a perp,\nband under 1%\nB: 2+, band to 3%\nC: grey, no advice",
      C.watchBg,
      C.watch,
    ],
  ];
  const W = 205;
  const G = 28;
  steps.forEach(([title, body, fill, stroke], i) => {
    const bx = 40 + i * (W + G);
    text(els, bx + W / 2, 130, title, { size: 22, align: "center" });
    box(els, bx, 170, W, 190, body, { fill, stroke, size: 17 });
    if (i < steps.length - 1)
      arrow(els, [
        [bx + W + 2, 265],
        [bx + W + G - 2, 265],
      ]);
  });
  box(
    els,
    40,
    410,
    1355,
    110,
    "Recorded check, NVDA on Sat 12 Dec 2026 20:50 UTC (mid-freeze): S = 127.970, band 127.940 to 128.230 (0.23%), grade A,\n146 live sources after dropping 63 stale, 11 anomalous and 2 thin; weight 88% perps, 11% tickers, 1% Solana pools.\nThe gap compares S with the oracle of the loan's own market, both per share.",
    {
      fill: C.white,
      dashed: true,
      size: 17,
    },
  );
  text(
    els,
    40,
    540,
    "Fixture: packages/engine/test/fixtures/nvda-2026-12-12.json. Shadow price, band and grade are Unfreeze computations, not CoinGecko fields.",
    {
      size: 14,
      color: C.muted,
    },
  );
  save("shadow-price", els);
}

// ---------------------------------------------------------------------------------------------
// 4. Five jobs for one risk.
function fiveJobs() {
  counter = 0;
  const els = [];
  text(els, 40, 24, "Five jobs for one risk: the moment a frozen price moves again", { size: 30 });
  text(
    els,
    40,
    66,
    "See it, project it, fix it, insure it. Lenders get the market-wide view; Replay proves the numbers.",
    {
      size: 18,
      color: C.muted,
    },
  );
  const jobs = [
    ["Desk", "Show the gap", "oracle vs shadow,\ngrade, countdown\nto T1 and T2"],
    [
      "Position",
      "Project the unfreeze",
      "health now and at\nshadow, liq. price,\nP(liq) by T1, T2",
    ],
    ["Fix", "Fix it", "3 options sized to\nhealth 1.25, built\nand simulated"],
    ["Cover", "Insure it", "signed quote,\nput spread settled\nby a devnet program"],
  ];
  const W = 290;
  const G = 50;
  jobs.forEach(([screen, job, body], i) => {
    const bx = 40 + i * (W + G);
    box(els, bx, 120, W, 76, `${screen}\n${job}`, {
      fill: i === 2 ? C.safeBg : C.lilac,
      stroke: i === 2 ? C.safe : C.primary,
      size: 20,
    });
    box(els, bx, 206, W, 120, body, { size: 18 });
    if (i < jobs.length - 1)
      arrow(
        els,
        [
          [bx + W + 4, 158],
          [bx + W + G - 4, 158],
        ],
        { strokeWidth: 3 },
      );
  });
  const lender = box(
    els,
    40,
    380,
    470,
    110,
    "Lender: Warn lenders\ndebt at risk, shortfall at -5/-10/-20%,\nstale-price borrowing",
    {
      fill: C.watchBg,
      stroke: C.watch,
      size: 18,
    },
  );
  const replay = box(
    els,
    600,
    380,
    470,
    110,
    "Replay: Prove the numbers\nNov 2026 Nvidia weekends on Solana,\ncalibration over 75 weekends",
    {
      fill: C.grey,
      size: 18,
    },
  );
  arrow(
    els,
    [
      [190, 326],
      [190, lender.y],
    ],
    { dashed: true },
  );
  arrow(
    els,
    [
      [replay.cx, replay.y],
      [530, 332],
    ],
    { dashed: true, curved: true },
  );
  box(els, 1130, 380, 270, 110, "Every number opens\na drawer: formula,\ninputs, source, time", {
    shape: "ellipse",
    size: 17,
  });
  save("five-jobs", els);
}

weekendGap();
system();
shadowPrice();
fiveJobs();
