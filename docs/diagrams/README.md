# Diagrams

Hand-drawn (Excalidraw-style) diagrams for the README and docs. Each `.excalidraw` file is the
editable source; each `.svg` next to it is the rendered copy that GitHub shows. Mermaid diagrams
(which GitHub renders from text) live in [`../architecture.md`](../architecture.md).

| Diagram      | Source                                               | Rendered                               | Shows                                                                                                                                          |
| ------------ | ---------------------------------------------------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Weekend gap  | [`weekend-gap.excalidraw`](weekend-gap.excalidraw)   | [`weekend-gap.svg`](weekend-gap.svg)   | Kamino's frozen NVDAx oracle against the token market's shadow price, 6 to 9 Nov 2026, plotted from `research/out/replay-2026-11-07-drop.json` |
| System       | [`system.excalidraw`](system.excalidraw)             | [`system.svg`](system.svg)             | Data in, recorder, engine, web app, wallets and the devnet cover program                                                                       |
| Shadow price | [`shadow-price.excalidraw`](shadow-price.excalidraw) | [`shadow-price.svg`](shadow-price.svg) | The six steps from quotes to a graded shadow price, with the recorded NVDA check                                                               |
| Five jobs    | [`five-jobs.excalidraw`](five-jobs.excalidraw)       | [`five-jobs.svg`](five-jobs.svg)       | Desk, Position, Fix, Cover, Lender, Replay                                                                                                     |
| Banner       | [`banner.mjs`](banner.mjs)                           | [`banner.svg`](banner.svg)             | README hero (Unfreeze mark, Instrument Sans wordmark, the same NVDA weekend)                                                                   |

## Edit and re-render

No install and no browser; Node 22 only.

```sh
node docs/diagrams/author.mjs    # rewrite the four .excalidraw files from their definitions
node docs/diagrams/render.mjs    # render every .excalidraw here to .svg (or: render.mjs system)
node docs/diagrams/banner.mjs    # rewrite banner.svg
```

To edit by hand instead: open a `.excalidraw` file at https://excalidraw.com (menu, Open), change
it, save it back over the file, then run `render.mjs`. `author.mjs` overwrites hand edits, so pick
one way per file.

`render.mjs` draws shapes with [roughjs](https://github.com/rough-stuff/rough) using each element's
own seed (so an unchanged file renders identically), and embeds the Latin subset of Excalifont, the
font Excalidraw uses, so the SVG looks the same in any browser. It supports what these diagrams
use: rectangles, ellipses, diamonds, lines, arrows, multi-line text, dashed strokes, and solid,
hachure and cross-hatch fills.

## Vendored files

| File                                | What                                                                   | Licence                             |
| ----------------------------------- | ---------------------------------------------------------------------- | ----------------------------------- |
| `vendor/rough.mjs`                  | roughjs 4.6.6 ESM bundle (`bundled/rough.esm.js`)                      | MIT, Copyright (c) 2019 Preet Shihn |
| `vendor/Excalifont-Latin.woff2`     | Excalifont Regular, Latin subset, from `@excalidraw/excalidraw` 0.18.1 | SIL Open Font License 1.1           |
| `vendor/InstrumentSans-Latin.woff2` | Instrument Sans variable (wght 400-700), Latin subset, Google Fonts    | SIL Open Font License 1.1           |

The banner embeds Instrument Sans from `vendor/InstrumentSans-Latin.woff2` (the web app's text
face, SIL Open Font License 1.1, Latin subset as served by next/font).
