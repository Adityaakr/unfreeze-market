/**
 * Illustrative values for marketing mocks ONLY. Every mock that renders these shows a
 * "Illustrative" label. Live screens read from the API, never from this file.
 */
export const SAMPLE_ASSETS = [
  {
    sym: "NVDAx",
    name: "NVIDIA",
    oracle: 181.42,
    shadow: 176.9,
    band: [175.8, 177.6],
    grade: "A",
    src: "3 pools · 2 perps",
  },
  {
    sym: "TSLAx",
    name: "Tesla",
    oracle: 402.1,
    shadow: 409.75,
    band: [406.2, 412.4],
    grade: "A",
    src: "2 pools · 2 perps",
  },
  {
    sym: "SPYx",
    name: "S&P 500 ETF",
    oracle: 671.3,
    shadow: 668.05,
    band: [667.1, 669.4],
    grade: "A",
    src: "2 pools · 1 perp",
  },
  {
    sym: "QQQx",
    name: "Nasdaq 100 ETF",
    oracle: 602.85,
    shadow: 597.2,
    band: [594.9, 599.1],
    grade: "B",
    src: "2 pools · 1 perp",
  },
  {
    sym: "AAPLx",
    name: "Apple",
    oracle: 271.6,
    shadow: 270.1,
    band: [266.8, 273.0],
    grade: "B",
    src: "2 pools",
  },
  {
    sym: "CRCLx",
    name: "Circle",
    oracle: 84.2,
    shadow: 81.0,
    band: [76.4, 86.1],
    grade: "C",
    src: "1 pool",
  },
] as const;

export type SampleAsset = (typeof SAMPLE_ASSETS)[number];
