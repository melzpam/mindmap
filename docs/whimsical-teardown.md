# Whimsical: a teardown of the canvas

Investigated on 2026-12-01 through Chrome (kimi-webbridge) on a live board plus an analysis of the bundles handed to the browser
(`app.main`, `objects`, `menu`, `pages`, `views`, `defineProperty`, `highlight`, `notifications`, `guests` —
~22 MB of uncompressed JS in all, ~4.2 MB over the wire).

Everything below was obtained from the publicly served client code and the network traffic of a session of our own.
There are no Whimsical sources, the names of the functions are minified; what was recovered is the architecture, not the code.

---

## 1. The technological foundation

| Layer | What is used | How it was determined |
|---|---|---|
| The language of the core | **ClojureScript** + Google Closure (advanced optimizations) | the `goog` global, the arity pattern `f.$bh ? f.$bh(x) : f.call(null, x)`, the constructors `new w(null,6,5,w.EMPTY_NODE,[...])` = `PersistentVector`, `new T(null,1,[...])` = `PersistentArrayMap`, `x instanceof _l ? x.fqn : null` = `Keyword` |
| The build | **Vite** (code splitting, `modulepreload`) | the chunk names `app.main-<hash>.js`, `objects-<hash>.js` |
| The UI chrome | **React** | `getDerivedStateFromProps`, `shouldComponentUpdate` in the table of lifecycle methods |
| The data schemas | **malli** | the `malli.*` namespace in the bundle |
| The styles | atomic CSS generated at build time | classes of the form `us-29a0b051`, the registry `$(\`us-c3248181\`, <hash>, fn)` |
| The auto-layout | **elkjs** (Eclipse Layout Kernel, GWT→JS) | `org.eclipse.elk.alg.{layered,mrtree,force,radial,rectpacking,spore}`, `ElkLayered`, `CoffmanGrahamLayerer`, `MrtreeFactory` |
| The parsing of imports | an **instaparse**-like PEG engine | `grammar / start-production / output-format / fail-index / node-builder / negative-listeners` |
| The wire | **Transit** (`application/transit+json`) | the request headers, the markers `~:keyword`, `~u<uuid>`, `~#DateTime`, the backrefs `^0`, `^7` |
| Realtime | a binary **WebSocket** with automatic reconnection | `/api/realtime2.sub`, `binaryType = 'arraybuffer'`, `maxReconnectionDelay: 2e4` |
| Spelling | **Hunspell**, the dictionaries per language loaded lazily | `lazy.modules.hunspell-*.js`, `/s/dictionaries/ru/index_*.dic` (643 KB) |
| The fonts | three faces of their own: `Whimsical`, `Dinsical`, `Monsical` | the strings in the bundle, `font-family: Dinsical` in the data of a board |
| Monitoring | Sentry (browser + tracing), a `/api/perf.report` of their own | — |

Web Workers and WebAssembly are **not used** — everything is on the main thread.

---

## 2. The structure of the drawing in the DOM

```
#pane-<id>
└── .viewport
    └── #canvas-container-pane-<id>-<uuid>
        ├── <canvas>              ← the whole content of the board, a 2D context, the size = viewport × devicePixelRatio
        └── .canvas-overlay .drop-zone
            └── <svg>             ← the layer of interaction
                └── <g transform="scale(z z) translate(tx ty)">
                    ├── <g pointer-events="none">   the selection
                    ├── <g pointer-events="none">   hover
                    ├── <g>                          the handles / the interactive parts
                    └── <g pointer-events="none">   multiplayer
```

The key division:

* **the content → Canvas 2D** (fast, tiled, cached);
* **the UI chrome over the content → SVG** (crisp vector frames at any zoom, a free hit test through the DOM, easy to animate);
* **editing the text → a DOM overlay** (`contenteditable`) rather than input over the canvas.

One affine transform `scale(z) translate(tx, ty)` on the root `<g>` is kept in sync with the transform of the canvas —
the world and the screen are tied by one pair of `viewportScale` / `viewportOffset`.

The render loop is on `requestAnimationFrame`. In a background tab rAF is throttled, and the canvas physically
collapses to `1×1` — the drawing is entirely lazy.

---

## 3. The rendering engine "Unicanvas"

The name was found in the text of a warning: `Unicanvas.zoomViewportToBounds(): canvasBounds is not set`.

### 3.1. The public API of the engine

```
setOnscreenCanvas, resizeCanvas, dispose
viewportOffset / setViewportOffset / panViewport / canPanViewport / canPanViewportDirection
viewportScale / setViewportScale / viewportMinScale / viewportMaxScale / zoomViewport
viewportRect / setViewportScaleOffset / addViewportListener
canvasBounds / setCanvasBounds / canvasBoundsPadding / contentBounds / zoomViewportToBounds
domToDrawCoord / drawToDomCoord
addLayer / removeLayer
setColorMap
loadImage / cacheImage / releaseImage
predraw / compositeNow / scheduleComposite / scheduleRedraw / scheduleTick / onNextPaint
calibrationCosts / recalibrate / measureRenderWork
stats / startStats / stopStats / statsUIConfig
toLoggableDrawOps
```

### 3.2. The layers

The factories of layers in the bundle: `createSolidLayer`, `createPatternLayer` (the dotted grid of the background),
`createDrawLayer` (the content, tiled), `createSpriteLayer`, `createHighlightRectLayer`,
`createScalingLabelLayer` (captions that do not scale with the zoom), `createMinimapLayer`.

A layer has the hooks `onViewportRectChanged`, `onPixelScaleChanged`, `onCanvasChanged`,
`onColorMapChanged`, `isHidden({viewportScale})`, `contentBounds`, `dispose`.

### 3.3. The display list: an ISA of their own out of draw-ops

The objects do **not** call the methods of the context directly. Every object is a "sprite" with a flat array
of operations `[opcode, arg1, arg2, …]`. The executor is a `Map<opcode, (ctx, args) => …>`.

The full set, 59 opcodes:

```
 0 ClearRect        15 SetFillStyle        30 Rect              45 DrawImage
 1 FillRect         16 SetStrokeStyle      31 RoundRect         46 DrawImageRect
 2 StrokeRect       17 SetShadowBlur       32 Fill              47 DrawImageSourceRect
 3 FillText         18 SetShadowColor      33 FillPath          48 DrawImageURL
 4 StrokeText       19 SetShadowOffsetX    34 Stroke            49 DrawImageURLRect
 5 SetLineWidth     20 SetShadowOffsetY    35 Clip              50 DrawImageURLSourceRect
 6 SetLineCap       21 BeginPath           36 ClipPath          51 SetImageSmoothingEnabled
 7 SetLineJoin      22 ClosePath           37 Rotate            52 SetImageSmoothingQuality
 8 SetMiterLimit    23 MoveTo              38 Scale             53 Save
 9 SetLineDash      24 LineTo              39 Translate         54 Restore
10 SetLineDashOffset 25 BezierCurveTo      40 Transform         55 DrawImageSourceSetRect
11 SetFont          26 QuadraticCurveTo    41 SetTransform      56 DrawImageSourceSetSourceRect
12 SetTextAlign     27 Arc                 42 ResetTransform    57 BeginImageSourceSetFallback
13 SetTextBaseline  28 ArcTo               43 SetGlobalAlpha    58 EndImageSourceSetFallback
14 SetDirection     29 Ellipse             44 SetGlobalCompositeOperation
```

What this gives:

* **serialisability** — `toLoggableDrawOps` writes a log of the drawing for bug reports and for reproduction;
* **an estimate of the cost** — from the list of operations the time of drawing can be predicted (see below);
* **repainting a theme with no rebuilding of the scene** — `setColorMap` / `mapColor` substitutes the colours at the level of
  `SetFillStyle` / `SetStrokeStyle`;
* **pictures by URL** — `DrawImageURL*` are resolved through a pool of images (`createImageBitmap`),
  and there is a srcset with a fallback (`BeginImageSourceSetFallback`).

A stroke of its own: `FillRect` is skipped if `shadowBlur > 0 && globalCompositeOperation === 'source-over'
&& fillStyle` ends with `, 0)` — a way round the case of "a transparent fill for the sake of a shadow alone".

### 3.4. The tiles

The content layer is cut into tiles in world coordinates (`tileSize`, there is a `minTileSize`).

```
visibleTileGrid = { minX, minY, maxX, maxY }   // the tiles that fall into the viewport
warmTileGrid                                    // visible, widened by (warmViewportRatio − 1)/2
                                                // on each side — a pre-render of a "halo" around the screen
```

A tile is rendered into an `OffscreenCanvas` (the benchmark runs 512×512), then blitted into the composite canvas.
The counters: `cachedTileCount`, `maxCachedTiles`, `totalRedrawnWarmTiles`, `totalDownscaledTiles`
(the reuse of a tile of a lower resolution while the exact one is being prepared), the debugging is
`debugOutlineActiveTiles`, `debugShowTileSize`, `drawTileOverview`.

### 3.5. Calibrating the performance to the device

The least trivial part. At the start the engine runs microbenchmarks of the canvas:

```
fillRect · strokeRect · clearRect · fillText(5) · fillText(50) · strokeText(5)
fill(4seg) · fill(16seg) · stroke(4seg) · stroke(16seg)
drawImage · drawImageScaled · clip · fillRect+shadow
spriteOverhead · tileComposite
```

The result is the `calibrationCosts` table in microseconds per operation for **this** machine and browser.

Then for every tile `estimatedCostUs = Σ(spriteOverhead + the cost of the ops of the sprite)` is counted and a
decision is taken:

* `estimatedCostUs < calibrationCosts.tileComposite` → the tile is **drawn straight** onto the screen;
  caching is dearer than redrawing;
* otherwise → the tile is **cached** into an offscreen one and blitted.

A periodic `rebalance` (`rebalanceInterval`) sorts the tiles by descending cost and keeps in the cache
only the `maxCachedTiles` dearest ones, demoting the rest to direct-draw (in the log — `[rebalance] promote … to cached`).
Above `forceDirectDrawScaleThreshold` by zoom the tiling is switched off entirely.

That is, the strategy of caching is not hardcoded but derived from the measured performance of the hardware.

### 3.6. The rest in the engine

* A `ResizeObserver` on the composite canvas → an automatic resize; the change of `devicePixelRatio` is tracked.
* The handling of `contextlost` / `contextrestored` with a full redraw.
* A pool of images with explicit `cacheImage` / `releaseImage`.
* A built-in overlay of statistics (`statsUIConfig`, `startStats` / `stopStats`).

---

## 4. The model of input: a finite state machine of the pointer

The input is not scattered across handlers — it is an explicit FSM.

**The states:** `pending · drag-selecting · panning · delegating`

**The events:** `space-down · space-up · press · surface-press · delegate-start · move · release ·
shift · modifier · escape · blur · cancel · touch-pan · dispose`

**The commands:** `arm · disarm · pan-start · pan-to · pan-end · select-start · select-update · select-end ·
select-cancel · click-background · delegate-move · delegate-key · delegate-finish · delegate-cancel ·
take-press · take-release · auto-pan · start · stop · suppress-click · trace`

`delegating` is the mode in which a tool intercepts the stream of the pointer entirely (drawing an edge,
stretching a figure, a lasso). `take-press` / `take-release` let a tool "take over" a gesture that has already
begun. `auto-pan` is the automatic scroll when something is dragged towards an edge. `suppress-click`
quenches a click after a drag. `trace` is a tracing mode for debugging.

The input modules: `board.pointer`, `board.input.views`, `board.hover.views`, `board.selection.views`,
`board.movable.views.selection`, `board.views.keyboard`.

---

## 5. The model of the document

### 5.1. The types of objects in a scene

```
shape · sticky · text · topic (a mind map node) · line · arrow · callout · table · notation-table ·
list · section · group · container · pool · lane · image · icon · emoji · code · freehand · video ·
embed · card · milestone · timeline · legend · braces · caption · divider · stencil · mockup ·
window · lifeline (sequence) · outside-label · activity · dates · matrix · block · chart · drawing · media
```

### 5.2. The geometry of the figures

```
rect · ellipse · diamond · pill · cloud · star · parallelogram · flipped-parallelogram ·
trapezoid · triangle · hexagon · cylinder · cross · left-brace · right-brace
```

### 5.3. The edges (connector)

* the routing: `curvy · angular · straight`
* the outline: `outline · dashes`
* the tips: `arrow · circle · diamond · fork · one-many · one-one · zero-many · zero-one ·
  small-circle · filled-circle · person · text` (the "crow's foot" notation for ER)
* the anchors: `left · right · top · bottom`, plus `from` / `to`

### 5.4. The mind map

* the relations: `child · sibling · root-child · non-mindmap-parent`
* the orientations: `orientation/td · orientation/bt · orientation/lr · orientation/rl`
* the layout is ELK `mrtree`

### 5.5. The families of diagrams

`flowchart · state · sequence · er · class · mindmap`

### 5.6. The palette and the sizes

16 named colours: `white gray charcoal black red orange yellow lime green teal cyan azure
blue purple magenta` (plus transparent).
The scale of sizes: `xs · s · m · l0 · l1`.
A colour in the model is a name, not a hex; the concrete hex is given out by the theme through the `colorMap`.

### 5.7. The library of wireframe widgets

```
button · chip · textarea · avatar · button-group · input · select · checkboxes · radios · toggle · slider
breadcrumbs · bar · menu · list · tree · accordion · table · calendar
map · video · webcam · audio · keyboard · text · divider · media-controls · swatch · captcha ·
toolbar · window · device · cell
```

---

## 6. The text

A text layout of their own. The model of a run:

```
text · style · baseline · font · font-metrics · break? · whitespace? · width · marks ·
first-mark-ids · last-mark-ids · inset-left · inset-right · word-break? · no-layout · run-start · run-end
```

The measuring goes through a separate `1×1` canvas: `measureText` with `fontKerning`, and the metrics are taken from
`fontBoundingBoxAscent/Descent`. `marks` is inline formatting (bold, a link, code),
`insets` is the flow around icons inside a line.

The editing happens in a DOM overlay; the canvas draws the already laid-out result.
The units of navigation of the cursor: `character · cursor · word · forward · backward · line`.

---

## 7. The auto-layout

**elkjs** is packed in whole. The algorithms available in the bundle:

| Algorithm | Use |
|---|---|
| `layered` | flowcharts / diagrams with edges; inside it there are the Coffman–Graham, MinWidth, StretchWidth, BreadthFirst/DepthFirstModelOrder layerers, a network simplex, a greedy switch for minimising crossings, the routing of loops, compaction |
| `mrtree` | trees and mind maps |
| `force`, `stress` | force-directed layouts |
| `radial` | radial ones |
| `rectpacking` | the packing of rectangles |
| `spore` | the removal of overlaps (`RectangleStripOverlapRemover`, `ScanlineOverlapCheck`) |

In the UI this is "Auto-layout top to bottom" (`shift-alt-v`), "Auto-layout left to right" (`shift-alt-h`),
"Layout mindmap" (`shift-f12`).

---

## 8. Synchronisation and storage

### 8.1. The tree of files — HTTP, incrementally

`POST /api/items.sync`, `application/transit+json`.

The request:
```clojure
{:stag-before 3, :deleted? true, :return-log? false, :parent-id #uuid "8d0dc8eb-…"}
```

The answer:
```clojure
{:stag 3
 :parent {:item-id #uuid "…" :item-type :file :parent-id #uuid "…"
          :workspace-id #uuid "…" :access :readwrite :owned? true
          :created #inst "2026-12-01T15:01:48.494Z"
          :data {:file-type :board :title "" :version-id #uuid "…"
                 :theme-id #uuid "…" :font-family "Dinsical"
                 :order [34] :lib-refs {…} :default-style nil
                 :created-by #uuid "…" :updated-by #uuid "…"
                 :task-container-id #uuid "…"}}
 :changes ()}
```

`stag` is a monotonic counter of the version of a subtree; the client sends what it has, and the server sends the delta on top.
No CRDT at all: the order of the operations is assigned by the server.

### 8.2. The contents of a board — a WebSocket

`/api/realtime2.sub`, binary (`arraybuffer`), over a reconnecting wrapper.
A subscription is taken out **on a file**; the id of the file, the session, a mark of a first connection
and a base64 cursor (the position in the log of changes) go into the query. The modules: `file.state.ops`,
`file.state.upd`, `file.state.tree`, `file.state.multiplayer`.

### 8.3. Multiplayer

`board.multiplayer.views`, `board.multiplayer.selection.state`.
The modes of showing someone else's selection: `multiplayer-outlines · multiplayer-rect · outlines`.
The levels of access: `readwrite · comment · view`.

### 8.4. The history

Undo/redo are local (`defmod-z` / `defmod-shift-z` / `defmod-y`), plus a server-side "Time machine"
(a button in the bottom panel) and `page.debug.views.undo`.

---

## 9. The import

Converters of other people's formats are sewn in (recognised by the characteristic sets of types):

* **Excalidraw** — `rectangle, diamond, ellipse, stickynote, text, freedraw, frame, magicframe, image, embeddable, line, group`
* **tldraw** — `image, video, embed, bookmark, geo, text, note, frame, group, draw, highlight, line`
* **FigJam** — `shape, sticker, image, document, note`
* **Miro** — `note, text, shape, sticker, link, loop, image, document, grid, list`
* **Mermaid** — a parser of state / class diagrams (`state, declaration, transition, composite, note, class-def, class, style`)
* **PlantUML** — a parser (`actor, systemBoundary, package, usecase, skinparam, allowmixing, newpage, …`)

The typed errors of an import:
`too-deep · too-large · invalid-envelope · invalid-data · invalid-host · unsupported-version ·
unsupported-codec · invalid-objects · invalid-hierarchy · empty-scene · no-supported-objects ·
conversion-failed · out-of-range`

---

## 10. The full catalogue of tools and shortcuts

Extracted from the tables of shortcuts in the bundle.

### The tools
| Key | Tool |
|---|---|
| `c` | an edge (connector) |
| `t` | text |
| `n` | a sticky |
| `m` | a mind map |
| `x` | an icon |
| `i` | the import of an image |
| `h` / `shift-h` | freehand: the pen / the marker |
| `w` | the wireframe mode |
| `shift-c` | the mode of cards |
| `a` | a note (in the plan mode) |
| `s` | a stack (in the plan mode) |

Freehand in full: `pen · marker · eraser · lasso`.

### The figures
`r` a rectangle · `o` an ellipse · `d` a diamond · `u` a pill · `p` a parallelogram · `g` a triangle ·
`f` a hexagon · `y` a cylinder · `j` a cloud · `v` a star · `c` a cross · `b` a left brace ·
`l` a divider · `e` a table · `a` an annotation · `s` a figure (by default)

### Creating and navigating
| | |
|---|---|
| `alt-↑/↓/←/→` | a new figure above / below / to the left / to the right |
| `tab` | a child node of a mind map |
| `shift-tab` | select the parent |
| `defmod-enter` | a neighbouring node |
| `alt-enter` | a parent node |
| `↑↓←→` | navigation / a pan |
| `shift-f12` | lay out the mind map |

### Editing
| | |
|---|---|
| `defmod-c/x/v` | copy / cut / paste |
| `defmod-alt-c` | copy the style |
| `defmod-shift-c` | copy as a picture |
| `defmod-l` | a link to the object |
| `defmod-d` | duplicate |
| `defmod-shift-d` | save the style as the default |
| `defmod-shift-g` | ungroup |
| `backspace` / `delete` | delete |
| `defmod-backspace` | delete, keeping the edges |
| `enter` / `defmod-r` | edit the object |
| `esc` | leave the context |
| `defmod-a` | select everything |
| `defmod-z` / `defmod-shift-z` / `defmod-y` | undo / redo |
| `shift-↑/↓/←/→` | a shift by a large step |
| `defmod-↑/↓/←/→` | a shift by 1 px |
| `defmod-shift-↑/↓/←/→` | a change of size |
| `shift-alt-v` / `shift-alt-h` | an auto-layout downwards / to the right |
| `shift-ctrl-c` | capture the children of a frame |
| `defmod-alt-m` | a comment |
| `shift-alt-c` | the badges of comments |
| `defmod-p` | print |

### Sequence diagrams
`defmod-enter` add an event · `shift-↑/↓` move an event · `shift-←/→` shift it ·
`alt-←/→` add a participant · `defmod-←/→` move the end of an edge · `-` a dashed line · `f` turn the ends round

---

## 11. What is worth taking from here

1. **A canvas for the content plus an SVG overlay for the UI.** The content gains from the tiling, and the
   frames of the selection from a vector DOM with a free hit test.
2. **Draw-ops as data rather than imperative calls.** That gives serialisation, logging,
   the repainting of themes and — the main thing — the prediction of the cost of drawing straight away.
3. **Calibration to the device instead of heuristics.** The decision "cache a tile or draw it straight"
   is taken by measured microseconds.
4. **A warm zone of tiles** around the viewport — a pan does not run into empty squares.
5. **An FSM for the pointer** with explicit delegation to the tools. That removes the whole class of
   "a stuck drag" bugs.
6. **A colour as a name rather than a hex.** The theme resolves it at the moment of drawing → light/dark with
   no migrations of data.
7. **ELK instead of a layout of our own.** The task of laying out a graph with no crossings is solved and
   tested.
8. **An incremental sync with a server-side order** is simpler than a CRDT, but demands a server of your own.
   For solo development that is exactly the place where it is worth stepping away from Whimsical (see the plan).
