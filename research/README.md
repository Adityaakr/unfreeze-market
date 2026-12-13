# research

Replays, gap distributions and calibration behind every historical number in Unfreeze. Methods,
datasets and findings: [docs/research.md](../docs/research.md).

- `scripts/` one script per dataset; each writes `out/<name>.json` and `charts/<name>.svg` and
  names itself in the output.
- `lib/` shared helpers (cached HTTP, CoinGecko client, daily bars, pools, Kamino, stats, SVG).
- `out/` derived datasets consumed by the engine and the Replay screen. Raw API responses stay in
  `.cache/` (gitignored); only derived numbers are committed.

Node 22, no dependencies (Node runs the TypeScript directly). From the repo root:

```sh
node research/scripts/gaps.ts                                    # daily bars, no key
node --env-file=.env research/scripts/calibration.ts             # needs COINGECKO_API_KEY
node --env-file=.env research/scripts/replay.ts
node research/scripts/kamino-loans.ts
node --env-file=.env research/scripts/live-weekend.ts            # after T2
node --env-file=.env research/scripts/track-record.ts            # track record (docs/track-record.md)
```

Daily bars: Yahoo Finance chart API. Prices and pools: CoinGecko API. Loans and oracle history:
Kamino public API and Solana RPC. Typecheck: `tsc -p research` with `typescript` and
`@types/node` available.
