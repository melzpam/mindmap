# The types of diagrams and the styling: what to take from diagram-design — PARTLY

> **Verified against the code on 2026-12-03.** Item 1 is done: the colours are named by
> role, `style.css` holds `--paper`, `--paper-2`, `--ink`, `--muted`, `--soft`, `--rule`,
> `--rule-solid`, `--accent`, `--accent-tint`, `--link` — the whole table below except
> `ink-strong`, which for us is called `--sticky-ink` after the place where it was
> needed; the contrast contract is checked by `scripts/check-contrast.mjs` inside
> `npm run check`. Item 2 is done: the grid of rows and columns is
> [board.ts](../src/layout/board.ts), and `board`, `kanban`, `swimlane` and `table`
> stand on it.
>
> **Item 3 is open** — the only place left unclosed in all the plans of the project: the
> mermaid parsing knows `sequenceDiagram` and flowchart (`LR`/`TB`/`TD`), while
> `stateDiagram-v2`, `erDiagram` and `classDiagram` are not known. Item 4 (charts and
> isometry) stays "on request" as it was.

Extracted from [cathrynlavery/diagram-design](https://github.com/cathrynlavery/diagram-design)
(77k stars, 50 types, "self-contained HTML + SVG, no shadows, no Mermaid slop").
The skill is already installed locally: `~/.claude/skills/diagram-design/`, the types lie
in `references/type-*.md`, the styling in `references/style-guide.md`.

An important caveat: the repository generates **static HTML+SVG** from a description. We
have an interactive canvas with markdown as the source. So its code cannot be reused
directly — we take two things from it: the system of styling and the specifications of
the layouts, one per type.

---

## The styling: semantic tokens

The colours are named by role, not by value. This is what is worth carrying over to us
whole — our colours are now scattered across the CSS and `palette.ts`.

| Role | Purpose | Light | Dark |
|---|---|---|---|
| `paper` | the background of the page, the fill of a node by default | `#f5f5f5` | `#2d3142` |
| `paper-2` | the background of a container, a secondary fill | `#ececec` | `#393e53` |
| `ink` | the main text and the outline | `#2d3142` | `#f5f5f5` |
| `ink-strong` | text on a warm accent fill | `#111111` | `#111111` |
| `muted` | secondary text, the outline of arrows | `#4f5d75` | `#bfc0c0` |
| `soft` | captions, borders | `#5a6580` | `#949eb2` |
| `rule` | hairlines | `rgba(45,49,66,.12)` | `rgba(245,245,245,.12)` |
| `rule-solid` | stronger lines, the basic ones | `#bfc0c0` | `rgba(191,192,192,.25)` |
| `accent` | the focus, 1–2 per diagram | `#bf4520` | `#f08a59` |
| `accent-tint` | the fill of accented blocks | `rgba(191,69,32,.08)` | `rgba(240,138,89,.10)` |
| `link` | API calls, outward arrows | `#2e5aa8` | `#739fdf` |

The rule of inversion: any `rgba(45,49,66, X)` in the light theme becomes
`rgba(245,245,245, X)` in the dark one — the same transparencies, the RGB the other way
round.

### The contrast contract

For them it is checked by a script and drops the CI. The threshold is counted against
the background on which the sign actually lies:

| What | Minimum |
|---|---|
| ordinary text, `soft`, `link` and `accent` in the role of text included | 4.5:1 |
| large text (24px+, or 18.7px+ at a weight of 600+) | 3:1 |
| meaningful non-text signs: lines, arrows, frames, data points | 3:1 to the neighbouring colour |
| decorative lines and semi-transparent underlays | no minimum, but not the only carrier of meaning |

Two traps worth remembering: a token that works both as an outline and as a caption is
held to the strict threshold of a caption; a semi-transparent colour is first mixed with
the background, and only then measured.

### Typography

| Role | Font | Size | Weight |
|---|---|---|---|
| the heading | Instrument Serif | 1.75rem | 400 |
| the name of a node | Geist | 12px | 600 |
| a clarifying caption | Geist Mono | 9px | 400 |
| a superscript (tags, axes) | Geist Mono | 7–8px | 500, tracking .18em, caps |
| the caption of an arrow | Geist Mono | 8px | 400, tracking .06em |
| a callout | Instrument Serif *italic* | 14px | 400 |

The load-bearing rule: **monospace is only for the technical** (ports, commands, URLs,
the types of fields). Names in a sans. The heading in a serif.

### The remaining rules

- **There are no shadows.** Depth is conveyed by lines and underlays, not by blur.
- **One accent**, two per diagram at most.
- A separate palette of series (`series-1..5`) only for the types where several
  overlapping entities have to be told apart — not a reason to paint everything in sight.

---

## The catalogue: 50 types and what they cost us

Grouped by how a type fits our model.

### Already there

`flowchart` · `sequence` · `gantt` · `tree` (as a mindmap)

### A graph of nodes and edges — fits what is ready

Only a parsing scheme of its own and small drawing rules are needed; the layout is the
existing layered or tree one.

`architecture` · `state` · `er` · `uml-class` · `db-schema` · `dependency` ·
`data-flow` · `deployment` · `event-modeling` · `dp-integration` · `high-level` ·
`medallion` · `process` · `requirement-traceability` · `org-chart` · `sbgn` ·
`fishbone` · `loop`

Dearer than the rest: `er` and `uml-class` (the notation of cardinality and the
compartments of a class), `fishbone` and `loop` (a geometry of their own).

### A grid of rows and columns — one new layout engine is needed

One "rows × columns" layouter closes the whole group at once.

`swimlane` · `kanban` · `story-map` · `journey` · `service-blueprint` ·
`heatmap` · `dp-security-matrix` · `quadrant` · `unit-grid`

### A time axis — there, and extensible

`timeline` · `it-state` · `architecture-delta` (two panels in sync)

### Charts over data — a branch of their own

The data here are not nodes but series; a parsing of numbers, scales and axes is needed.

`bar` · `line` · `scatter` · `radar` · `polar` · `treemap` · `waterfall` ·
`sankey` · `pyramid` · `venn`

### A geometry of its own, one engine per type

The dearest and the least reusable.

`axonometric-plan` · `exploded` · `nested` · `layers` · `steps` · `wardley`

---

## What I would do next

1. **Move the styling onto semantic tokens** — rewrite `style.css` and `palette.ts` to
   the table above, the light one and the dark one. That is half a day and it lifts the
   look of everything that is already there at once.
2. **The grid of rows and columns** — one layouter opens nine types, `swimlane` and
   `kanban` among them, which are asked for more often than the rest.
3. **The mermaid parsing for `stateDiagram-v2`, `erDiagram`, `classDiagram`** — this is
   a ready syntax that people already write, and it fits our graph.
4. Charts and isometry — on request, they are dear and needed more rarely.

There is no sense in bringing all 50 types into an interactive editor whole: half of them
are illustrations that are drawn once and never touched again. For those it is more
logical to call the `diagram-design` skill itself and get a ready SVG, and to keep on our
canvas what really gets edited by hand.
