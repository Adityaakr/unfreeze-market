import { ImageResponse } from "next/og";

export const alt = "Unfreeze: weekend risk desk for stock-backed loans on Solana";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** Social card: the mark, the wordmark and the one-line promise over the template's lavender wash, as on the homepage. */
export default function OpengraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: 72,
        background:
          "radial-gradient(90% 120% at 100% 100%, #8b8cf6 0%, #c9c4fb 38%, #f1efff 70%, #ffffff 100%)",
        color: "#0c0c0c",
        fontFamily: "sans-serif",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 22 }}>
        <svg width="84" height="84" viewBox="0 0 32 32">
          <defs>
            <linearGradient id="t" x1="3" y1="2" x2="29" y2="30" gradientUnits="userSpaceOnUse">
              <stop offset="0" stopColor="#6a5cff" />
              <stop offset="0.55" stopColor="#4d7dff" />
              <stop offset="1" stopColor="#5fd0ff" />
            </linearGradient>
          </defs>
          <rect width="32" height="32" rx="9" fill="url(#t)" />
          <path
            d="M8.5 16.5V12.2L12.2 8.5h7.6l3.7 3.7v4.3a7.5 7.5 0 0 1-15 0Z"
            fill="none"
            stroke="#fff"
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          <path
            d="M8.5 16.5h15"
            stroke="#fff"
            strokeWidth="2"
            strokeLinecap="round"
            opacity="0.7"
          />
          <path d="M16 16.5v4.6" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
        <div style={{ fontSize: 56, fontWeight: 700, letterSpacing: -2 }}>Unfreeze</div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <div
          style={{
            fontSize: 68,
            fontWeight: 700,
            letterSpacing: -2.5,
            lineHeight: 1.05,
            maxWidth: 940,
          }}
        >
          See your stock-backed loan at the unfreeze.
        </div>
        <div style={{ fontSize: 30, color: "#3d3d3d", maxWidth: 940 }}>
          Live shadow prices from CoinGecko data for Kamino and Jupiter Lend loans on Solana, while
          the oracle is frozen.
        </div>
      </div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          fontSize: 24,
          color: "#818898",
        }}
      >
        <span>unfreeze-market.vercel.app</span>
        <span>Data by CoinGecko API</span>
      </div>
    </div>,
    size,
  );
}
