import { ImageResponse } from "next/og";
import type { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

const clip = (s: string | null, n: number) => (s ?? "").slice(0, n);

/** Square Blink image: the loan's health at the shadow price against the frozen oracle. Numbers come from the query. */
export function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const h = clip(q.get("h"), 6);
  const o = clip(q.get("o"), 6);
  const t = clip(q.get("t"), 5) || "1.25";
  const s = clip(q.get("s"), 24);
  const m = clip(q.get("m"), 32);
  const done = q.get("done") === "1";
  const hv = Number(h);
  const tone = !h ? "#7350ff" : hv < 1.05 ? "#f04438" : hv < Number(t) ? "#f79009" : "#12b76a";
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 56,
          background: "linear-gradient(160deg, #0c0a1f 0%, #2a1a6e 55%, #7350ff 100%)",
          color: "white",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 16, fontSize: 34, fontWeight: 700 }}>
          <div style={{ width: 44, height: 44, borderRadius: 12, background: "white", display: "flex", alignItems: "center", justifyContent: "center", color: "#7350ff", fontSize: 30 }}>
            U
          </div>
          Unfreeze
        </div>
        {done ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ fontSize: 76, fontWeight: 700 }}>Fix sent</div>
            <div style={{ fontSize: 30, opacity: 0.8 }}>The loan is re-read from chain in Unfreeze.</div>
          </div>
        ) : h ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ fontSize: 30, opacity: 0.8 }}>{s ? `${s} · ${m}` : "Stock-backed loan"}</div>
            <div style={{ display: "flex", alignItems: "baseline", gap: 18 }}>
              <div style={{ fontSize: 150, fontWeight: 700, color: tone, lineHeight: 1 }}>{h}</div>
              <div style={{ fontSize: 30, opacity: 0.85 }}>health at shadow</div>
            </div>
            <div style={{ fontSize: 32, opacity: 0.85 }}>{`Frozen oracle says ${o || "–"} · target ${t}`}</div>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ fontSize: 68, fontWeight: 700, lineHeight: 1.05 }}>Fix your loan before the unfreeze</div>
            <div style={{ fontSize: 30, opacity: 0.8 }}>{`Sized to health ${t} at the CoinGecko shadow price`}</div>
          </div>
        )}
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 24, opacity: 0.75 }}>
          <div>Simulated on mainnet · you sign</div>
          <div>Data by CoinGecko API</div>
        </div>
      </div>
    ),
    { width: 800, height: 800, headers: { "cache-control": "public, max-age=60", "access-control-allow-origin": "*" } },
  );
}
