# tldraw probe

The prototype on which it was checked whether tldraw is fit for a canvas in the spirit of Whimsical.
The conclusions and the figures are in [`docs/tldraw-evaluation.md`](../../docs/tldraw-evaluation.md).

This is not the beginning of a product but a measuring bench. There is no sense in
touching it further, other than to recheck the measurements.

## Running it

```bash
npm install
```

Development:

```bash
npm run dev
```

Measurements only in a production build, otherwise the figures come out too low:

```bash
npm run build && npx vite preview --port 5182
```

## What is inside

| File | What it does |
|---|---|
| `src/TopicShape.tsx` | a shape of its own for a mind map node: `ShapeUtil`, geometry, resizing, the indicator |
| `src/mindmap.ts` | creating nodes and edges, the Tab/Enter keyboard, auto-layout through ELK mrtree |
| `src/main.tsx` | the panel with the stress generator and the camera bench |

## The panel

- **~85 / ~780 / ~2800 / ~5460 nodes** — generate a tree (in one batch)
- **ELK layout** — mrtree, shows the time of the layout and of applying it
- **Camera bench, 4s** — a circular pan with frames measured
- **Reset** — a single root node

On the canvas: `Tab` — a child node, `Enter` — a neighbouring one.

## The two traps for whose sake all of this was started

1. **Create only in a batch.** `createShapes([...])` in one call — 4000 shapes in 73 ms.
   The same 4000 one by one in a loop — 9,100 ms. A difference of 125 times, the growth is superlinear.

2. **The built-in `arrow`s are expensive.** At an equal number of objects: 2000 ordinary shapes — 0.7 ms/frame,
   1000 shapes + 999 arrows — 4.7 ms/frame. For a mind map the edges are cheaper to draw in a layer
   of your own (one `<svg>`, N `<path>`, a common transform): 2.0 ms/frame and half as many objects in the store.

A third one, smaller: `maxShapesPerPage` (4000 by default) cuts things off in silence — no exception, no sign.

## How to measure honestly

The frames in the preview panel are pinned to 30 Hz even on an empty document, so fps are meaningless.
What has to be measured is the synchronous work of JS per frame (`setCamera` + a forced layout), the budget is 16.7 ms.
The tab must be visible: in the background rAF is throttled and everything lies.
