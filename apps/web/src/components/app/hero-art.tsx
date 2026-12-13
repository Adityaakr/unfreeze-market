/**
 * Thin white line-art for each screen's hero banner. Original Unfreeze motifs: the ice crystal,
 * orbits that stand still then move, the price ladder, the thawing cube. Pure SVG, decorative.
 */
export type HeroArtName = "desk" | "position" | "fix" | "cover" | "lender" | "replay";

const S = {
  fill: "none",
  stroke: "currentColor",
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

function Crystal({ x, y, r, o = 0.9 }: { x: number; y: number; r: number; o?: number }) {
  const pts = Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i - Math.PI / 2;
    return `${x + r * Math.cos(a)},${y + r * Math.sin(a)}`;
  }).join(" ");
  return (
    <g opacity={o}>
      <polygon points={pts} {...S} strokeWidth={1.2} />
      {Array.from({ length: 3 }, (_, i) => {
        const a = (Math.PI / 3) * i - Math.PI / 2;
        return (
          <line
            key={i}
            x1={x + r * Math.cos(a)}
            y1={y + r * Math.sin(a)}
            x2={x - r * Math.cos(a)}
            y2={y - r * Math.sin(a)}
            {...S}
            strokeWidth={0.8}
            opacity={0.6}
          />
        );
      })}
    </g>
  );
}

function Node({ x, y, s = 4 }: { x: number; y: number; s?: number }) {
  return (
    <rect
      x={x - s / 2}
      y={y - s / 2}
      width={s}
      height={s}
      transform={`rotate(45 ${x} ${y})`}
      {...S}
      strokeWidth={1.1}
    />
  );
}

function Desk() {
  return (
    <g>
      {[150, 118, 86, 54].map((rx, i) => (
        <ellipse
          key={rx}
          cx={330}
          cy={130}
          rx={rx * 1.6}
          ry={rx * 0.62}
          {...S}
          strokeWidth={1}
          opacity={0.22 + i * 0.12}
          transform={`rotate(-14 330 130)`}
        />
      ))}
      <Crystal x={330} y={130} r={30} />
      <Crystal x={330} y={130} r={14} o={0.5} />
      <Node x={115} y={170} />
      <Node x={470} y={62} s={5} />
      <Node x={420} y={196} />
      <Node x={226} y={84} s={3} />
      <path
        d="M40 210c80-6 150-40 210-80"
        {...S}
        strokeWidth={0.8}
        strokeDasharray="2 6"
        opacity={0.5}
      />
    </g>
  );
}

function Position() {
  return (
    <g>
      <path d="M200 206a130 130 0 0 1 260 0" {...S} strokeWidth={1.2} opacity={0.9} />
      <path d="M226 206a104 104 0 0 1 208 0" {...S} strokeWidth={0.9} opacity={0.45} />
      {Array.from({ length: 13 }, (_, i) => {
        const a = Math.PI + (Math.PI / 12) * i;
        const r1 = 130;
        const r2 = i % 3 === 0 ? 116 : 122;
        return (
          <line
            key={i}
            x1={330 + r1 * Math.cos(a)}
            y1={206 + r1 * Math.sin(a)}
            x2={330 + r2 * Math.cos(a)}
            y2={206 + r2 * Math.sin(a)}
            {...S}
            strokeWidth={1}
            opacity={0.7}
          />
        );
      })}
      <line x1={330} y1={206} x2={392} y2={112} {...S} strokeWidth={1.6} />
      <Crystal x={330} y={206} r={9} />
      <line x1={60} y1={232} x2={500} y2={232} {...S} strokeWidth={1} opacity={0.5} />
      {[110, 186, 268, 410].map((x, i) => (
        <g key={x}>
          <line x1={x} y1={224} x2={x} y2={240} {...S} strokeWidth={1} opacity={0.6} />
          {i === 1 && <Node x={x} y={232} s={6} />}
        </g>
      ))}
      <ellipse
        cx={470}
        cy={70}
        rx={46}
        ry={18}
        {...S}
        strokeWidth={0.9}
        opacity={0.4}
        transform="rotate(-20 470 70)"
      />
    </g>
  );
}

function Fix() {
  return (
    <g>
      <path d="M300 70 380 40l80 30-80 30z" {...S} strokeWidth={1.2} />
      <path d="M300 70v90l80 30V100M460 70v90l-80 30" {...S} strokeWidth={1.2} />
      <path d="M330 96l18 26-10 22M420 108l-12 30 14 20" {...S} strokeWidth={0.9} opacity={0.55} />
      <path
        d="M380 214c0 0 14 16 14 26a14 14 0 0 1-28 0c0-10 14-26 14-26Z"
        {...S}
        strokeWidth={1.2}
      />
      <ellipse
        cx={380}
        cy={118}
        rx={170}
        ry={58}
        {...S}
        strokeWidth={0.9}
        opacity={0.3}
        transform="rotate(-8 380 118)"
      />
      <ellipse
        cx={380}
        cy={118}
        rx={210}
        ry={84}
        {...S}
        strokeWidth={0.8}
        opacity={0.18}
        transform="rotate(-8 380 118)"
      />
      <Node x={180} y={150} />
      <Node x={500} y={180} s={5} />
    </g>
  );
}

function Cover() {
  return (
    <g>
      {[0, 1, 2, 3].map((i) => (
        <path
          key={i}
          d={`M${250 - i * 34} 196a${100 + i * 34} ${100 + i * 34} 0 0 1 ${200 + i * 68} 0`}
          {...S}
          strokeWidth={1.1 - i * 0.15}
          opacity={0.95 - i * 0.2}
        />
      ))}
      <path
        d="M350 92 312 108v30c0 24 17 43 38 52 21-9 38-28 38-52v-30z"
        {...S}
        strokeWidth={1.3}
      />
      <path d="M335 142l11 11 20-22" {...S} strokeWidth={1.3} />
      <line x1={70} y1={196} x2={500} y2={196} {...S} strokeWidth={1} opacity={0.45} />
      <path
        d="M90 230c50-14 90-14 140 0s90 14 140 0 90-14 130 0"
        {...S}
        strokeWidth={0.9}
        opacity={0.35}
      />
      <Node x={150} y={120} />
      <Node x={480} y={110} s={5} />
    </g>
  );
}

function Lender() {
  return (
    <g>
      {[0, 1, 2, 3, 4].map((i) => (
        <ellipse
          key={i}
          cx={360}
          cy={70 + i * 34}
          rx={110}
          ry={26}
          {...S}
          strokeWidth={1}
          opacity={i === 0 ? 0.95 : 0.3 + i * 0.1}
        />
      ))}
      <line x1={250} y1={70} x2={250} y2={206} {...S} strokeWidth={1} opacity={0.7} />
      <line x1={470} y1={70} x2={470} y2={206} {...S} strokeWidth={1} opacity={0.7} />
      <ellipse
        cx={360}
        cy={138}
        rx={200}
        ry={70}
        {...S}
        strokeWidth={0.8}
        opacity={0.22}
        transform="rotate(10 360 138)"
      />
      <Crystal x={360} y={70} r={12} />
      <Node x={130} y={190} />
      <Node x={180} y={70} s={3} />
    </g>
  );
}

function Replay() {
  return (
    <g>
      {[120, 96, 72, 48].map((r, i) => (
        <circle
          key={r}
          cx={350}
          cy={130}
          r={r}
          {...S}
          strokeWidth={1}
          opacity={0.25 + i * 0.17}
          strokeDasharray={i === 0 ? "3 7" : undefined}
        />
      ))}
      <path d="M350 130V92M350 130l28 16" {...S} strokeWidth={1.5} />
      <path d="M232 92a126 126 0 0 1 64-66" {...S} strokeWidth={1.3} />
      <path d="M290 18l8 10-12 4" {...S} strokeWidth={1.3} />
      <Crystal x={350} y={130} r={6} />
      <ellipse
        cx={350}
        cy={130}
        rx={190}
        ry={60}
        {...S}
        strokeWidth={0.8}
        opacity={0.2}
        transform="rotate(-18 350 130)"
      />
      <Node x={500} y={70} />
      <Node x={150} y={200} s={5} />
    </g>
  );
}

const ART: Record<HeroArtName, () => React.ReactElement> = {
  desk: Desk,
  position: Position,
  fix: Fix,
  cover: Cover,
  lender: Lender,
  replay: Replay,
};

export function HeroArt({ name, className }: { name: HeroArtName; className?: string }) {
  const Art = ART[name];
  return (
    <svg
      viewBox="0 0 520 260"
      className={className}
      aria-hidden
      preserveAspectRatio="xMaxYMid meet"
    >
      <Art />
    </svg>
  );
}
