# The plan: a canvas of our own at the level of Whimsical

Based on the teardown in [whimsical-teardown.md](whimsical-teardown.md).

---

## 0. The fork that has to be passed before the first line of code

Whimsical is ~4.2 MB of client code, a render engine of their own, a text layout of their own, a
realtime backend of their own and three fonts of their own. A team did this over years. So first an
honest choice:

| Variant | What you get | What it costs | When to take it |
|---|---|---|---|
| **A. An engine of our own from scratch** (as below) | full control, no foreign runtime, the architecture of Whimsical can be repeated exactly | 3–6 months to something that is pleasant to use | the canvas *is* the product |
| **B. The tldraw SDK** | ready shapes, selection, undo, multiplayer, bindings; a React renderer into DOM/SVG | the licence (a watermark or a commercial one), a foreign model of data, a ceiling of performance on a DOM renderer | the canvas is a means, the product is elsewhere |
| **C. Excalidraw as a base** | MIT, a canvas renderer, a living community | sharpened for sketches, not for structural diagrams; there is no mind map and no auto-layout | a drawing canvas is needed rather than a diagram one |

What follows is variant **A**, because the request was "the same canvas with the same tools".
But **B** gives a working mind map in a week, and if the goal is a product on top of a canvas, that
is more sensible.

> **The outcome: neither A nor B.** The requirements were refined — the contents in `.md`, curved
> edges, animations, a minimum of dependencies — and the task turned out to be an order of
> magnitude narrower than a clone of Whimsical. A canvas of our own was assembled on zero
> dependencies: 11 KB gzip, ~2,300 lines, a pan at 0.1 ms per frame with 3,900 nodes. See the
> [README](../README.md). The document below is kept as a teardown of variant A — it stays true if
> boards of tens of thousands of objects become necessary.
>
> **Variant B was checked** by measurements on a prototype —
> [tldraw-evaluation.md](tldraw-evaluation.md). In short: tldraw holds 2000–4000 objects and saves
> ~10 weeks out of 14, but the edges have to be drawn in a layer of our own, objects have to be
> created only in batches, and the licence for production is a negotiated yearly payment. A tiled
> renderer cannot be screwed into it: that is exactly the border between variants A and B.

---

## 1. The stack

```
TypeScript 5.x · Vite · pnpm
React 19 — only the UI chrome (the panels, the menus, the dialogs). React does not touch the canvas.
Zustand — the state of the UI chrome
Yjs + y-indexeddb + y-websocket — the model of the document, persistence, realtime, undo
elkjs — the auto-layout (in a Web Worker)
Vitest + Playwright — the tests
```

Why **Yjs instead of an op-log of our own**: Whimsical can afford a server-side order of operations
because they have a server. Yjs gives a CRDT, offline-first, `y-indexeddb` out of the box,
`awareness` for other people's cursors and an `UndoManager` scoped by origin — that saves the very
months that would otherwise go into a protocol of our own. You pay with the size of the document
and with the fact that the merge semantics are not chosen by you.

Why **not Konva / Fabric / PixiJS**: these are scene-graph libraries that hold an object per
primitive and redraw everything anew. They give neither tiling, nor a display list, nor an estimate
of the cost — that is, exactly what makes the Whimsical canvas carry large boards.

Why **not WebGL straight away**: text in WebGL means atlases of glyphs, shaping of your own and pain
with subpixel rendering. Canvas 2D with tiles carries tens of thousands of objects. It makes sense
to go to WebGL when you run up against the limit, and then the ISA of draw-ops will already be a
ready intermediate representation.

---

## 2. The structure of the repository

```
mindmap/
├─ packages/
│  ├─ engine/          # an analogue of Unicanvas. Zero knowledge of the domain.
│  │   ├─ ops.ts              # the opcodes of draw-ops plus the executor
│  │   ├─ sprite.ts           # a sprite = bounds + ops[]
│  │   ├─ layer/              # solid, pattern, draw(tiled), sprite, highlight, label, minimap
│  │   ├─ tiles.ts            # the grid of tiles, visible/warm, the cache, rebalance
│  │   ├─ calibration.ts      # the microbenchmarks of the device
│  │   ├─ viewport.ts         # scale/offset, dom↔draw, a zoom to bounds
│  │   ├─ images.ts           # a pool of ImageBitmap
│  │   └─ stats.ts
│  ├─ model/           # the schema of the document, the Yjs binding, the operations
│  │   ├─ schema.ts           # the types of objects (zod)
│  │   ├─ doc.ts              # Y.Doc, a Y.Map of objects, the indexes
│  │   ├─ geometry.ts         # bounds, transforms, intersections
│  │   ├─ spatial.ts          # an R-tree for the hit test and for queries by viewport
│  │   └─ ops/                # create/delete/move/change the style/connect
│  ├─ render/          # the model → sprites. A bridge between model and engine.
│  │   ├─ shapes/             # the drawing of every type of object into draw-ops
│  │   ├─ connectors/         # the routing and the tips
│  │   └─ text/               # the layout of text into runs, measuring, the cache
│  ├─ interact/        # the FSM of the pointer, the tools, the selection, the handles
│  │   ├─ pointer-fsm.ts
│  │   ├─ tools/              # select, pan, shape, connector, text, sticky, mindmap, freehand
│  │   └─ overlay/            # the SVG layer: the selection, hover, the handles, the cursors
│  ├─ layout/          # a wrapper over elkjs in a worker
│  └─ ui/              # the React chrome
└─ apps/
   └─ web/
```

The engine (`engine`) deliberately does not know what a "sticky" or an "edge" is. It knows tiles,
sprites and draw-ops. That is exactly the division that Whimsical has, and it lets the renderer be
tested without the product and the other way round.

---

## 3. The engine: what to implement

### 3.1. Draw-ops

```ts
export const enum Op {
  ClearRect, FillRect, StrokeRect, FillText, StrokeText,
  SetLineWidth, SetLineCap, SetLineJoin, SetMiterLimit, SetLineDash, SetLineDashOffset,
  SetFont, SetTextAlign, SetTextBaseline,
  SetFillStyle, SetStrokeStyle,
  SetShadowBlur, SetShadowColor, SetShadowOffsetX, SetShadowOffsetY,
  BeginPath, ClosePath, MoveTo, LineTo, BezierCurveTo, QuadraticCurveTo,
  Arc, ArcTo, Ellipse, Rect, RoundRect,
  Fill, FillPath, Stroke, Clip, ClipPath,
  Rotate, Scale, Translate, Transform, SetTransform, ResetTransform,
  SetGlobalAlpha, SetGlobalCompositeOperation,
  DrawImage, DrawImageRect, DrawImageSourceRect, DrawImageURL, DrawImageURLRect,
  Save, Restore,
}

export type DrawOp = [Op, ...(number | string | Path2D)[]];

const EXEC: Record<Op, (ctx: CanvasRenderingContext2D, op: DrawOp, env: Env) => void> = { … };
```

The rules that are worth laying down at once:

* `SetFillStyle` / `SetStrokeStyle` take **the name of a colour from the palette**, not a hex. The
  resolution goes through `env.colorMap` at the moment of execution. A change of theme = a change
  of the map plus a redraw, with no touching of the model.
* `DrawImageURL` takes a URL; the executor takes an `ImageBitmap` from the pool, and on a miss puts
  it into the queue of loading and draws a placeholder.
* No op must depend on state outside `Save` / `Restore` — otherwise the tiles will not be
  independent.

### 3.2. A sprite

```ts
interface Sprite {
  id: string;
  bounds: Rect;        // in world coordinates
  ops: DrawOp[];
  estimatedCostUs: number;   // −1 = not estimated
  needsReestimate: boolean;
}
```

A sprite is reassembled only when its object in the model changes. This is retained mode: a frame
does not rebuild the display list, it picks the tiles and executes ready ops.

### 3.3. The tiles

```ts
const tileSize = 512;              // in world units, chosen by the calibration
const warmViewportRatio = 1.5;     // the halo of a pre-render around the screen

visibleTileGrid = tilesCovering(viewportRect)
warmTileGrid    = expand(visibleTileGrid, (warmViewportRatio - 1) / 2)
```

A tile keeps: its position, the list of sprites, `estimatedCostUs`, the flags `dirty` / `direct`, an
`OffscreenCanvas`.

A frame:
1. recount `visibleTileGrid` / `warmTileGrid` if the viewport changed;
2. for the dirty tiles: `direct` → execute the ops straight into the composite context with a clip
   by the tile; otherwise → execute into the offscreen one and mark it clean;
3. blit the cached tiles into the composite;
4. in idle time (`requestIdleCallback`) catch up on the warm tiles.

### 3.4. The calibration

```ts
const BENCH = ['fillRect','strokeRect','clearRect','fillText(5)','fillText(50)','strokeText(5)',
               'fill(4seg)','fill(16seg)','stroke(4seg)','stroke(16seg)',
               'drawImage','drawImageScaled','clip','fillRect+shadow',
               'spriteOverhead','tileComposite'] as const;
```

Run it on `OffscreenCanvas(64,64)` and `(512,512)`, the result in microseconds, cached in
`localStorage` with a key made of `navigator.userAgent` + `devicePixelRatio` and a TTL. Repeat on
`recalibrate()`.

The decision for a tile:
```ts
tile.direct = tile.estimatedCostUs >= 0 && tile.estimatedCostUs < costs.tileComposite;
```
Plus a rebalance once per `rebalanceInterval`: sort by descending cost, keep the `maxCachedTiles`
dearest ones in the cache.

This is not an optimisation "for later". Without it, on weak machines the cache of tiles only makes
things worse, and that is discovered as early as the second hundred objects.

### 3.5. The layers

```ts
interface Layer {
  contentBounds?: Rect;
  isHidden?(v: ViewportInfo): boolean;
  onViewportRectChanged?(v: ViewportInfo): void;
  onPixelScaleChanged?(v: ViewportInfo): void;
  onCanvasChanged?(e: { canvas, ctx, previousCanvas }): void;
  onColorMapChanged?(): void;
  draw(ctx: CanvasRenderingContext2D, v: ViewportInfo): void;
  dispose?(): void;
}
```

The order: `solid` (the background) → `pattern` (the dotted grid, drawn by `createPattern`, not by a
loop) → `draw` (the tiles of the content) → `highlight` → `scalingLabel` → `minimap`.

### 3.6. The obligatory hygiene

* a `ResizeObserver` on the canvas plus a listener on `matchMedia('(resolution: …)')` for a change
  of DPR;
* `contextlost` / `contextrestored` → a reset of all the tiles and a redraw;
* `devicePixelRatio` into the size of the backing store, the CSS size separately;
* rendering only on `requestAnimationFrame`, with the requests coalesced (`scheduleRedraw` vs
  `scheduleComposite` — a redraw of the tiles and a mere composite are different costs).

---

## 4. The model of the document

```ts
type Color = 'white'|'gray'|'charcoal'|'black'|'red'|'orange'|'yellow'|'lime'|'green'
           | 'teal'|'cyan'|'azure'|'blue'|'purple'|'magenta'|'transparent';
type Size  = 'xs'|'s'|'m'|'l0'|'l1';

interface BaseObject {
  id: string;
  type: ObjectType;
  parentId: string | null;     // groups, sections, containers
  x: number; y: number; w: number; h: number;
  rotation?: number;
  z: string;                   // a fractional index — an insertion in between with no renumbering
  style: { fill: Color; stroke: Color; strokeWidth: Size; dashed?: boolean };
  text?: RichText;
  locked?: boolean;
}

type ObjectType =
  | 'shape' | 'sticky' | 'text' | 'topic' | 'connector' | 'callout'
  | 'table' | 'list' | 'section' | 'group' | 'container' | 'lane'
  | 'image' | 'icon' | 'emoji' | 'code' | 'freehand' | 'embed'
  | 'card' | 'divider' | 'caption' | 'wireframe';

interface ShapeObject extends BaseObject {
  type: 'shape';
  geometry: 'rect'|'ellipse'|'diamond'|'pill'|'cloud'|'star'|'parallelogram'
          | 'flipped-parallelogram'|'trapezoid'|'triangle'|'hexagon'|'cylinder'
          | 'cross'|'left-brace'|'right-brace';
}

interface ConnectorObject extends BaseObject {
  type: 'connector';
  from: Endpoint; to: Endpoint;
  routing: 'straight'|'angular'|'curvy';
  startCap: Cap; endCap: Cap;
}
type Endpoint = { objectId: string; anchor: 'left'|'right'|'top'|'bottom'|'auto' }
              | { x: number; y: number };
type Cap = 'none'|'arrow'|'circle'|'diamond'|'fork'
         | 'one-many'|'one-one'|'zero-many'|'zero-one'|'filled-circle';

interface TopicObject extends BaseObject {      // a mind map node
  type: 'topic';
  mindmapId: string;
  parentTopicId: string | null;
  side: 'left'|'right';                          // for td/bt — 'top'/'bottom'
  collapsed?: boolean;
}
```

In Yjs: `Y.Map<objectId, Y.Map<field, value>>`. The text is a `Y.Text` inside an object, so that the
shared editing of a caption works character by character. The order (`z`) is a **fractional index**
as a string (`fractional-indexing`), so that an insertion between two objects does not touch the
rest.

The spatial index: `rbush` over the `bounds`, updated on a change of an object. It is needed both
for the hit test and for "which sprites fall into a tile".

The hit test is two-phase: the R-tree by bbox → an exact check by geometry
(`Path2D.isPointInPath` on the cached path of the object, and for the edges the distance to a
polyline/curve with a tolerance).

---

## 5. Input: an FSM

```ts
type State = 'idle' | 'armed' | 'panning' | 'dragSelecting' | 'delegating';

type Event =
  | {t:'pointerDown', …} | {t:'pointerMove', …} | {t:'pointerUp', …}
  | {t:'spaceDown'} | {t:'spaceUp'} | {t:'modifier', shift, alt, meta}
  | {t:'escape'} | {t:'blur'} | {t:'cancel'} | {t:'wheel', …} | {t:'touchPan', …};

interface ToolDelegate {
  onStart(ctx: ToolCtx): void;
  onMove(ctx: ToolCtx): void;
  onFinish(ctx: ToolCtx): void;
  onCancel(): void;
  onKey?(e: KeyboardEvent): boolean;
  wantsAutoPan?: boolean;
}
```

The transitions that have to be laid down at once, or else they will have to be rewritten later:

* `space` held down → `panning` regardless of the active tool, with the previous state restored;
* `escape` / `blur` / `pointercancel` → always the delegate's `onCancel()` and a return to `idle`.
  The loss of the window's focus in the middle of a drag is the most frequent source of "sticking";
* a movement smaller than the threshold (~4 px) after a `pointerDown` does not begin a drag → that
  is a click;
* after a drag — a `suppressClick` for one click;
* `autoPan`: when the pointer is closer than N px to an edge during delegation, the viewport drives
  on its own, while the delegate keeps receiving `onMove` with recomputed world coordinates;
* a `setPointerCapture` on the element of the canvas for the duration of a gesture.

The tools as delegates: `select`, `pan`, `shape(geometry)`, `connector`, `text`, `sticky`,
`mindmap`, `freehand(pen|marker|eraser|lasso)`, `icon`, `image`, `comment`.

---

## 6. The overlay of interaction

A separate `<svg>` over the canvas, absolutely positioned, with one root
`<g transform="scale(z) translate(tx ty)">` in sync with the viewport of the engine. Inside the
group:

1. `hover` (`pointer-events: none`) — the highlighting of the object under the cursor, the anchor
   points of the edges;
2. `selection` (`pointer-events: none`) — the frames of the selection, the bbox of a group;
3. `handles` — the handles of resizing/rotation, the points of the route of an edge (the **only**
   group with `pointer-events`, thanks to which the handles are hit-tested by the browser for free);
4. `multiplayer` (`pointer-events: none`) — other people's cursors and selections from the Yjs
   awareness.

Draw the handles with `vector-effect="non-scaling-stroke"` and counter-scale their size
(`transform: scale(1/z)` on the handle itself), so that they do not grow with the zoom.

The editing of text is a separate `contenteditable` div positioned over the object, with a font and
metrics that coincide with the canvas rendering. The sprite of the object is drawn without the text
for the duration of the editing.

---

## 7. The text

The most underestimated piece in terms of effort. The order of actions:

1. **Measuring.** One hidden `1×1` canvas, `ctx.font` out of `{family, size, weight, style}`,
   `measureText` + `fontBoundingBoxAscent/Descent` for the baseline. A cache of widths by
   `(font, string)` in a `Map` with an LRU — with no cache a redraw of the text will eat a frame.
2. **Segmentation.** `Intl.Segmenter(locale, {granularity:'word'})` for the break points and
   `'grapheme'` for the positions of the cursor. A table of hyphenation rules of our own is not
   needed.
3. **The layout into runs.** A run is a continuous piece with one and the same style:
   `{text, font, width, ascent, descent, marks, runStart, runEnd}`. A line is an array of runs.
   To be supported: breaking by words, `word-break` for long tokens, vertical alignment, the insets
   (room for inline icons).
4. **The drawing.** A `FillText` per run with the baseline already computed. Do not put a whole line
   into the ops — the styles break at the borders of the runs.
5. **The automatic fitting of the size** of an object to the text (as at the stickies of Whimsical)
   — a binary search over the size of the font until it fits.

Load the fonts through `FontFace` + `document.fonts.ready` **before** the first layout, otherwise all
the measurements will have to be invalidated after the fallback is substituted.

---

## 8. The auto-layout

`elkjs` in a Web Worker (for Whimsical it is on the main thread — that is the place where it is
worth doing better).

```ts
// flowchart
{ algorithm: 'layered', 'elk.direction': 'DOWN',
  'elk.layered.spacing.nodeNodeBetweenLayers': 60,
  'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP' }

// mind map
{ algorithm: 'mrtree', 'elk.direction': 'RIGHT', 'elk.spacing.nodeNode': 24 }
```

Apply the result in one Yjs transaction, so that undo rolls the layout back whole, and animate the
transition of the positions (300 ms, ease-out) — with no animation an auto-layout looks like a
failure.

---

## 9. Synchronisation

```
Y.Doc
 ├─ objects:  Y.Map<id, Y.Map>
 ├─ meta:     Y.Map          (title, theme, fontFamily)
 └─ awareness: the cursor, the selection, the name, the colour of the user
```

* persistence locally — `y-indexeddb` (offline-first for free);
* the network — `y-websocket` (a server of our own on `ws` plus `y-leveldb`/Postgres) or a managed
  provider;
* undo — `Y.UndoManager` with `trackedOrigins = {local}`, so as not to roll back other people's
  edits;
* the cursors — `awareness`, throttled at 50 ms, and our own position is not sent while idle.

At the start (phases 1–3) the network is not needed at all: `Y.Doc` + `y-indexeddb` give undo and
persistence, and `y-websocket` is plugged in with one line later.

---

## 10. The road map

| Phase | Term* | The result | The criterion of readiness |
|---|---|---|---|
| **1. The engine** | 2–3 wk | draw-ops, sprites, layers, the viewport, the pattern layer, the calibration, the tiles | 20,000 rectangles, a pan and a zoom hold 60 fps; the stats overlay shows the share of cached tiles |
| **2. The model and the hit test** | 1–2 wk | Y.Doc, the schema, the R-tree, the two-phase hit test, the fractional index | adding/deleting/moving an object redraws only the tiles that were touched |
| **3. Input and selection** | 2 wk | the pointer FSM, the SVG overlay, select/pan, the selection rectangle, the resize handles, undo | selection, dragging, resizing, multi-select, undo/redo; a gesture does not stick on alt-tab |
| **4. The figures and the text** | 3–4 wk | 15 geometries, stickies, text, the text layout, a palette of 16 colours, themes through the colorMap | a double click → entering text; a change of theme with no reload |
| **5. The edges** | 2 wk | the connectors, the anchors, 3 modes of routing, the tips, rebinding when something moves | an edge between two figures survives the moving and the resizing of both |
| **6. The mind map** | 2 wk | topic nodes, `tab` / `enter` / `shift-tab`, 4 orientations, the folding of a branch, ELK mrtree | a mind map of 200 nodes is built from the keyboard with no mouse |
| **7. The auto-layout and the minimap** | 1 wk | elkjs in a worker, the animation, the minimap layer | `shift-alt-v` lays out a flowchart with no crossings |
| **8. Multiplayer** | 2 wk | y-websocket, awareness, other people's cursors and selections | two windows edit one board with no divergence |
| **9. The export and the import** | 2 wk | a PNG/SVG/PDF export, a Mermaid import, pasting from the clipboard | — |
| **10. The remaining tools** | as needed | freehand, icons, images, tables, sections, comments, a wireframe kit | — |

\* the estimates are for one developer fully immersed. Phases 1–6 are the minimal "same canvas":
~12–14 weeks.

---

## 11. Where it usually breaks

1. **The hit test of edges.** A Bézier curve has no cheap exact check. The solution: cache an
   approximating polyline (16 segments) and count the distance to the segments.
2. **Text at different DPRs.** Metrics counted at DPR 1 do not coincide at DPR 2 on an external
   monitor. The cache of measurements must have the DPR in the key; on a change of DPR invalidate
   both the tiles and the cache of the text.
3. **Groups and nesting.** Decide in advance: the coordinates of the children are **absolute**
   (everything is simpler except moving a group) or **relative** (the group is simpler, everything
   else is harder). The recommendation is absolute, with a recount on the moving of a group: the
   tiling and the hit test are much simpler.
4. **The z-order.** An integer index will force a renumbering on every "bring to front". A
   fractional index from the very beginning.
5. **The tiles and the shadows.** `shadowBlur` goes beyond the `bounds` of a sprite. Widen the
   bounds by the radius of the shadow, otherwise a seam will appear at the joint of the tiles.
6. **A gesture that survived a change of tab.** `blur`, `visibilitychange`, `pointercancel` → cancel
   the delegate.
7. **A zoom to fit on an empty board.** `contentBounds === null` is a branch of its own, otherwise a
   NaN gets into the transform.
8. **Undo of an auto-layout.** One Yjs transaction for the whole layout, otherwise undo will bring
   the nodes back one at a time.

---

## 12. The first step

Phase 1 is entirely self-sufficient and checkable without the product: an engine that can draw N
random rectangles with text, pan, zoom and show its own statistics. If 20,000 objects run at 60 fps
on it, the architecture is right and everything else is built up on top. If not, the fixing has to
happen here rather than after six phases of the product have been laid over it.
