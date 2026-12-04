# tldraw 5.6: an evaluation for the task "a canvas like Whimsical's"

Checked on 2026-12-01. Not from the documentation but by measurements on a working
prototype — [`experiments/tldraw-probe`](../experiments/tldraw-probe).

The bench: Apple M2, 8 cores, 24 GB, macOS 27.2.1, Chrome, a **production build**
(`vite build` + `vite preview`).
The versions: `tldraw@5.6.2`, `react@19.3.1`, `elkjs@0.12.2`.

---

## 0. How to read the figures

The frames in the preview panel are pinned to 30 Hz: an **empty** document in the same
loop gives exactly 33.3 ms per frame at 0.5 ms of real JS work. So "fps" means nothing
here.

Everywhere below what is measured is the **synchronous work of JS per frame** —
`editor.setCamera()` plus a forced layout, during a continuous pan. The budget for
60 fps is **16.7 ms**.

---

## 1. The architecture: how it differs from Whimsical

| | Whimsical | tldraw 5.6 |
|---|---|---|
| The content | one `<canvas>`, 512×512 tiles in an `OffscreenCanvas` | **a DOM element per object** (a React component per shape) |
| The invisible | a tile is not rendered | culling: `display: none` on the shape |
| The cut-off | a grid of tiles plus a "warm" halo | a spatial index by the viewport |
| What a frame depends on | the number of **tiles** on the screen | the number of **visible shapes** |
| The level of detail | an estimate of the cost of draw-ops, calibrated to the device | LOD by `getEfficientZoomLevel`, the zoom debounced above 500 shapes |
| The ceiling | soft | **hard: `maxShapesPerPage` = 4000** |

The main consequence: for Whimsical the cost of a frame grows with the area of the
screen, for tldraw with the number of objects in the frame. On a dense board opened
whole those are different regimes.

---

## 2. Performance: the measurements

### 2.1. A pan, the JS work per frame

| The scenario | Shapes | Visible | Median | p95 |
|---|---:|---:|---:|---:|
| empty (the control) | 0 | 0 | **0.5 ms** | 0.8 |
| 500 nodes + 499 arrows, zoom 100% | 999 | 73 | 4.0 | 6.4 |
| 500 nodes + 499 arrows, the whole board in frame | 999 | 823 | 2.1 | 4.3 |
| 1000 nodes + 999 arrows, the whole board in frame | 1999 | 1679 | 4.7 | 9.2 |
| **2000 nodes, no arrows**, the whole board in frame | 2000 | 1820 | **0.7** | 1.2 |
| 2000 nodes + 1999 arrows, zoom 100% | 3999 | 158 | 8.9 | 12.7 |
| 2000 nodes + 1999 arrows, the whole board in frame | 3999 | 3909 | 9.1 | **20.1** |
| **4000 nodes, no arrows**, zoom 100% | 4000 | 108 | 2.1 | 2.8 |
| **4000 nodes, no arrows**, the whole board in frame | 4000 | 3874 | **1.6** | 2.6 |

### 2.2. The main discovery: the arrows are ~7 times dearer than the nodes

A comparison at an **equal** number of objects:

| | Shapes | Median | p95 |
|---|---:|---:|---:|
| 2000 shapes of our own, no edges | 2000 | **0.7 ms** | 1.2 |
| 1000 shapes + 999 built-in `arrow`s | 1999 | **4.7 ms** | 9.2 |

A built-in arrow is a shape with a complex geometry plus two bindings that are
recomputed when the camera moves. In a mind map every node has an edge, so the arrows
eat up almost the whole budget of a frame.

**A check of the alternative.** The same 999 edges drawn in one `<svg>` with 999 `<path>`
and a single `transform` per frame (the way the Whimsical overlay does it):

| | Shapes in the store | Median | p95 |
|---|---:|---:|---:|
| 1000 nodes + 999 edges in a layer of our own | 1000 | **2.0 ms** | 3.0 |
| 1000 nodes + 999 arrow shapes | 1999 | 4.7 ms | 9.2 |

A layer of edges of our own is **twice as cheap by the median, three times by the p95**
and on top of that does not spend the budget of `maxShapesPerPage`.

### 2.3. Creating objects: a difference of 125 times

One-by-one `createShape` calls in a loop behave **superlinearly**:

| Nodes | The way | Time | Per shape |
|---:|---|---:|---:|
| 500 | one at a time | 80 ms | 0.16 ms |
| 1000 | one at a time | 287 ms | 0.29 ms |
| 2000 | one at a time | 1,058 ms | 0.53 ms |
| 1000 + the arrows | one at a time | 2,283 ms | 1.14 ms |
| 2000 + the arrows | one at a time | **9,144 ms** | 2.29 ms |
| 1000 | **in a batch** | **23 ms** | 0.023 ms |
| 2000 | **in a batch** | **34 ms** | 0.017 ms |
| 4000 | **in a batch** | **73 ms** | 0.018 ms |

A batched `createShapes([...])` is linear and fast. One at a time is not. This is a trap
you step into exactly once, but painfully: an import, a paste, a generation from an LLM
all go exactly that way.

`updateShapes` on 1000 objects is **12 ms**, that is, applying an auto-layout is cheap.

### 2.4. The hard ceiling of 4000

On an attempt to create objects beyond `maxShapesPerPage` (4000 by default) they **are
silently not created**: there is no exception, there is no returned sign, 4000 are left in
the store. It is raised by an option, but the silence is worth remembering.

For a mind map on the built-in arrows that means a ceiling of ~**2000 nodes**. With a
layer of edges of our own — ~4000 nodes and above.

---

## 3. What was checked by hand

* **A shape of our own** (`ShapeUtil` + `TLGlobalShapePropsMap`) — a mind map node with
  text, a colour by depth, resizing, an indicator of selection. It works, the API is
  understandable.
* **The mind map keyboard** — `Tab` creates a child node, `Enter` a neighbouring one.
  It works.
* **The built-in arrows with bindings** between nodes — they hold on to the nodes when
  one is moved, and are deleted correctly together with a node.
* **ELK mrtree** — the layout is applied through `updateShapes`:

  | Nodes | ELK | Applying |
  |---:|---:|---:|
  | 5 | 20 ms | 1 ms |
  | 85 | 62 ms | 7 ms |
  | 781 | 197 ms | 65 ms |

  On the main thread 197 ms is a noticeable freeze, a Web Worker is needed. ELK itself
  starts up with tldraw with no friction.

* **The size of the bundle**: 3.49 MB uncompressed, **1.06 MB gzip** (tldraw + elkjs +
  React). Whimsical has ~4.2 MB gzip, but there is an order of magnitude more
  functionality there.

---

## 4. What is in the box and what is not

### There, and works straight away
Selection, transforms, groups, frames, bindings, arrows, snapping, undo/redo, pages, the
camera, culling, export to PNG/SVG, the clipboard, rich text, comments, multiplayer
(tldraw sync), presence and cursors, i18n, accessibility, themes, a Mermaid import, a
ready toolbar and menus.

### Not there — will have to be written
* **A mind map** as an entity: the nodes, parent/child, folding branches, navigation from
  the keyboard.
* **An auto-layout**: ELK is not included, the integration and the worker are on you.
* **The families of diagrams** of Whimsical: sequence, ER with a crow's foot, state,
  class.
* **A wireframe kit** (~30 widgets).
* **A layer of edges of our own**, if performance above the built-in arrows is needed.
* **A tiled renderer** — not provided for architecturally, this is not "write on top of"
  but "replace".

---

## 5. The licence

* The SDK **requires a key for production**. With no key it works only in dev mode.
* The key is a client one, public, checked locally; it encodes the domains, the type and
  the term.
* The types: **Trial** — 100 days, with no watermark; **Commercial** — yearly, with no
  watermark; **Hobby** — **with a watermark**, non-commercial only, on application.
* The price is not public: "value-based pricing", through the sales department. There is a
  discount for early startups.

That is, on a commercial product this is a negotiated yearly payment of an unknown size.
For a personal project — a watermark, or 100 days without one.

---

## 6. The conclusion

**tldraw is fit if:**
* the boards go up to ~2000–4000 objects;
* the edges are drawn in a layer of your own rather than with the built-in arrows;
* all mass creation goes in batches;
* ELK is moved into a worker;
* the question of the licence is settled.

For that you get phases 3–5 and 8–9 of the [plan](plan.md) — input, selection,
transforms, undo, text, multiplayer, export — practically for free. That is 8–10 weeks of
work out of 12–14. What is left is to write the mind map, the layout and the needed types
of diagrams: ~3–4 weeks instead of ~14.

**tldraw is not fit if:**
* boards of tens of thousands of objects are needed (a DOM-per-object does not scale
  there, and tiles cannot be screwed into tldraw);
* full control over the rendering is needed (a text layout of your own, fonts of your
  own, draw-ops);
* a yearly payment of an unknown size is unacceptable.

### The recommendation

If this is a product that has to be brought to users — **take tldraw** and spend the 10
weeks saved on the mind map, the layout and the UX rather than on a tile compositor. A
ceiling of 4000 objects for mind maps and diagrams is a great deal; a Whimsical board of
that size is already unreadable by a person.

If the canvas **is** the product, and the goal is to compete with Whimsical on the size of
a board and the quality of the rendering, then tldraw will run up against exactly what
Whimsical wrote Unicanvas for. Then an engine of our own, by the [plan](plan.md).

**The intermediate option, which is the one I would propose:** start on tldraw, but keep
the model of the document (Yjs plus a scheme of our own) **apart** from the tldraw store,
and use tldraw as a layer of presentation. Then replacing the renderer with one of our own
is the replacement of one package rather than a rewrite of the product. The price is a
bridge between two stores and giving up part of the ready UI pieces.

---

## 7. How to reproduce it

```bash
cd experiments/tldraw-probe && npm install && npm run build && npx vite preview --port 5182
```

The buttons in the panel: generating a tree, the ELK layout, the camera bench. `Tab` — a
child node, `Enter` — a neighbouring one. The measurements of the JS work per frame were
made from the console; the harness is in
[`src/main.tsx`](../experiments/tldraw-probe/src/main.tsx) (`runCameraBenchmark`).

Measure in a **production** build and with the tab **visible** — otherwise the figures lie
in both directions.
