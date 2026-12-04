# tldraw 5.7: what to take into a canvas of our own

Read on 3 December 2026 from a clone of the sources (`tldraw/tldraw`, v5.7.0) rather than
from the documentation. This is not a second evaluation of the SDK — that one was made a
year ago and the SDK was turned down, see
[tldraw-evaluation.md](tldraw-evaluation.md). This is something else: the devices, the
calibrated numbers and the knowledge about other people's browser bugs, which can be
carried over to us without plugging anything in.

**The licence.** The repository has `NOASSERTION` — a licence of tldraw's own, not MIT.
Their code cannot be carried over word for word without going through the terms. A
device, a number and the knowledge of a breakage in someone else's browser can be: below
it is always a device that is described, not a file to be copied.

**How to read it.** The numbers of tldraw are verified against the sources of the clone
(the paths are given from the root of their repository), ours against the code of the
project with links. Where a number follows from nothing and was not measured, that is
said plainly.

---

## 1. The wheel — taken, commit `04b0a18`

There used to be two lines of decision in `app.ts`: `ctrlKey || metaKey` is a zoom,
otherwise a pan.
Now there is [`wheelStep`](../src/gesture.ts:109) — a pure function, seven tests.

What was taken from them (`packages/editor/src/lib/utils/normalizeWheel.ts`, 20 lines):

- **a limit on the step of the zoom**, `MAX_ZOOM_STEP = 10`. A touchpad sends a pinch in
  units of delta, a mouse a hundred per click. With no limit one click of the wheel with
  Ctrl gave `exp(−1) = 0.368` — the canvas bounced almost threefold. With the limit,
  0.905;
- **Alt and Cmd scale on a par with Ctrl** — that is what they do it with in neighbouring
  applications;
- bringing a non-finite delta to zero — with the caveat below.

What was done differently:

- **`deltaMode`.** Firefox with a mouse sends lines (`deltaMode: 1`, a delta of ≈ 3)
  rather than pixels, and both projects lost that: the canvas shifted by three pixels
  instead of a hundred and twenty. For us a line is now worth 40 pixels, a page 800.
  **In tldraw `deltaMode` is not parsed at all** — this is not a borrowing but a finding
  from the comparison. The 40 and the 800 themselves are taken from the common
  normalisation of the wheel that people have been copying from one another since 2013:
  it is easy to fake an event with `deltaMode: 1` on a bench, but how much a "line" is
  actually worth in Firefox cannot be measured from here;
- **Shift+wheel.** For them the swap of the vertical for the horizontal is switched off
  by `tlenv.isDarwin`/`isIos`, that is, by which system it is. For us it goes by what
  arrived: if `deltaX` is already not zero, we do not touch the system. Guessing by the
  string of the browser lies more often than a zero delta, and the function stays pure,
  with no argument saying "this is a Mac";
- **the guard against a non-number is more modest than it looks.** Their comment says
  that otherwise the value "leaks into the camera and drops the check", and that is true
  about the mechanism: `Math.min`/`Math.max` let NaN through, the clamp `[0.08, 4]` in
  [`zoomAt`](../src/view.ts:1003) does not hold it, and the camera is left with NaN until
  a reload. But a browser cannot bring NaN: `deltaY` is declared `double` in the IDL, and
  `new WheelEvent({ deltaY: NaN })` fails with a TypeError — checked in Chromium. So this
  is a contract of a pure function with our own code rather than the repair of a
  reproducible breakage.

Verified by numbers on the live demo after the deployment: nine cases, from lines and
pages to Shift on both systems, give the same values as locally.

---

## 2. Scrolling at the brim while dragging — taken

Before this, dragging a node past the edge of the screen simply butted into it. They have
an `EdgeScrollManager` for that (147 lines) with a calibrated recipe
(`packages/editor/src/lib/editor/managers/EdgeScrollManager/`, the numbers in
`packages/editor/src/lib/options.ts`):

| what | theirs | what for |
|---|---:|---|
| the band at the brim | `edgeScrollDistance: 8` | a coefficient of nearness 0…1 inside the band |
| the delay before the start | `edgeScrollDelay: 200` ms | an accidental approach to the brim does not jerk the canvas |
| the run-up | `edgeScrollEaseDuration: 200` ms, `easeInCubic` | the speed builds up rather than switching on with a jolt |
| the base speed | `edgeScrollSpeed: 25` | pixels per 60 Hz frame |
| the correction for the rate | `× elapsed / 16.7` | on a 120 Hz display it would otherwise go twice as fast |
| the correction for the zoom | `÷ zoomLevel` | the speed is constant in the coordinates of the world, not of the screen |
| a coarse pointer | `coarsePointerWidth: 12` | a finger covers the brim itself, so the edge is widened |
| a small screen | `× 0.612` at a side < 1000 | on a phone the same pixels are a much longer way |

The correction for the frame rate is exactly what makes reading someone else's code worth
it: it only comes to light through complaints from people with a 120 Hz display.

### How it was taken

The rule lies in [edge.ts](../src/edge.ts) — the numbers, the nearness to the brim and the
step per frame; the frames and the repetition of the movement of the pointer are in
`app.ts` next to `pointermove`. A frame does two things: it shifts the camera and
**repeats the very same movement of the pointer** with its last position. Repeats it
rather than moving the node with a second piece of code: the pointer stands still, but
the world under it has driven off, and the node is obliged to catch up with the world —
with all the snapping, the guides and the highlighting of the target that are already
written in the handler.

**The correction for the zoom was not carried over, and that is not an omission.** Their
camera lives in the coordinates of the world, and dividing by the zoom translates screen
pixels into those coordinates; on the screen the speed in the end does not depend on the
zoom. Our `panBy` takes screen pixels, so there is nothing to divide by — and our speed
is constant on the screen too. The line "the speed is constant in the coordinates of the
world" in the table above I first read the other way round; their arithmetic is
unambiguous.

The scrolling does not take two gestures: the pan (the canvas there drives after the
pointer anyway) and the selection rectangle. The rectangle is a limitation rather than an
oversight: its start lives in screen coordinates, and the scrolling would not grow the
rectangle but cart it around the diagram whole.

Measured on the live canvas (a canvas of 870 × 1262, zoom 2, a sheet under the cursor):

| what was measured | what came out |
|---|---|
| the pointer 4 px from the right brim, a coefficient of 0.5 | 224 px of camera in 300 ms — **747 px/s**, against 750 by the computation |
| the first 200 ms at the brim | the camera did not shift by a single pixel |
| the sheet on the screen while the canvas drove | 806 → 806, while `at=` in the file went 348 → 604 |
| the pointer came back to the middle | the camera stopped and drove no further |
| at the brim with nothing being dragged | 0 pixels in 700 ms |
| the button was released | the frames stopped at once |

This has to be measured with synthetic events on a sheet rather than on a node of a map:
a node of a map is dragged by the `reorder` gesture, where a ghost drives after the
cursor while the node itself stands still — and by its coordinates the scrolling is not
visible at all.

---

## 3. The limit on the size of a canvas when exporting a PNG — taken

Before this, `toPng` took `scale = 2` and clamped nothing.
Measured on 3 December in the browser on the demo document:

| | width × height | megapixels |
|---|---|---:|
| SVG, 1× | 5368 × 8508 | 45.7 |
| PNG, `scale = 2` | **10736 × 17016** | **182.7** |

They have `browserCanvasMaxSize.ts` for this case: a table of measurements by browser and
a safe fallback — a side no greater than **8192**, an area no greater than **4096²**. Our
height of 17016 goes beyond even 16384, the limit that stands in their table at the best
browsers. In the preview panel Chromium accepted a canvas of that size, that is, the
export works here; on iOS, where the limit is sometimes 4096, it used to hand back
emptiness in silence.

### How it was taken

[`toPng`](../src/export.ts) walks down a ladder of scales: `want` (2), 1, and the one
fitted to their fallback ceiling — `fitScale`, a clamp both by the side and by the area.
Every rung is checked by deed rather than by a table: the last pixel is written into the
canvas and read back (`usable`), because a refusal by the browser is visible only that
way. The first one that passes is taken; an export that was not at double scale answers
with a line in the panel rather than keeping quiet. The numbers are in five tests in
[png.test.ts](../test/png.test.ts).

Measured in Chromium in the preview panel: double scale is fit as well, 10736 × 17016 —
183 megapixels — that is, on a laptop the ladder is not needed and is not used. It is
needed where the ceiling is real: the fitted scale for the demo document is **0.61×**,
3253 × 5156, 16.8 megapixels, that is, almost the whole area of 4096² and not a pixel
beyond it.

---

## 4. Two of other people's browser bugs that they have already found

**Safari calls `img.onload` before the fonts inside an SVG have loaded**
([webkit 219770](https://bugs.webkit.org/show_bug.cgi?id=219770)). Their cure is
`await sleep(250)` before drawing, with an honest comment that it is fragile and that
there is nothing better. **Taken**: `toPng` waits those 250 ms before drawing, and waits
only in WebKit (`/Apple/.test(navigator.vendor)`) — in the other browsers there is no bug,
and there is no reason to hold up the export. There is nothing to check this with by
measurement: the bug lives in someone else's engine, and it does not reproduce at home —
so the code carries a link to their report rather than a measurement of ours.

**Chrome "taints" a canvas if an SVG with a `<foreignObject>` came through a `blob:` link,
while through `data:` it does not**
([chromium 41054640](https://issues.chromium.org/issues/41054640)). We use
`createObjectURL` and do not write a `<foreignObject>`, so it is not urgent yet. We will
run into exactly this if we ever put a piece of DOM into an SVG.

**The fonts are not a bug but a decision.** It was checked and turned out not to be what
it looks like: in [`style.css`](../src/style.css:64) the stacks begin with "Geist" and
"Instrument Serif", which are not in the project — but that is written deliberately, web
fonts are not loaded because the application works with no network, and every stack ends
with a system face. What is left is a narrow consequence: the export writes `font-family`
into the SVG — the **names**, not the fonts themselves
([export.ts:151](../src/export.ts:151)) — so at home the picture is one thing and for the
person who was given the `.svg` it is another. Their `FontEmbedder` sews a font in as a
`data:` string — a device for the day when this becomes important.

---

## 5. A table of their calibrated numbers

Useful in itself: these are years of corrections following complaints
(`packages/editor/src/lib/options.ts`, `ClickManager.ts`).

| | tldraw | ours |
|---|---:|---:|
| the drag threshold, a mouse | 4 px | 5 px ([drag.ts](../src/drag.ts)) |
| the drag threshold, a finger | 6 px | 12 px ([gesture.ts:23](../src/gesture.ts:23)) |
| the drag threshold on buttons, a finger | **25 px** | **25 px** — taken |
| a double click | 450 ms | 300 ms ([gesture.ts:27](../src/gesture.ts:27)) |
| a triple one and beyond | 200 ms | — |
| the second click no further than | 40 px | 24 px |
| a long press | 500 ms | 450 ms ([gesture.ts:25](../src/gesture.ts:25)) |
| the snapping threshold | 8 px | — |
| the tolerance of a hit | ±4.5 px, ±4 px for a finger | ±8 px, ±14 for a coarse pointer ([style.css:252](../src/style.css:252)) |
| the ceiling of objects | 4000 per page | none |

They measure differently, and that matters more than it looks: they use the square of the
distance (a circle), we use the sum of the moduli along the axes
([drag.ts:30](../src/drag.ts:30)) — that is, a rhombus that fires earlier along the
diagonal — while a double tap is a box along each axis altogether
([app.ts:1387](../src/app.ts:1387)). The columns are comparable in order of magnitude but
not to the millimetre.

The thresholds themselves are comparable for us — the area is thought through, there is
nothing to redo. One thing was worth a look: **their drag threshold on the buttons of the
interface is four times greater than on the canvas** (25 against 6), with a comment in the
code saying that on a phone people drag off a panel by accident.

**Taken.** `dragSlop` in [drag.ts](../src/drag.ts) gives three numbers instead of two: a
mouse 5, a finger 12, a finger on a small button of the canvas 25. The buttons are the
"pluses" at the brim of a node, the bend points of an edge, the handles of messages; for
us the cost of a mistake is even higher than for them, because the "plus" of a map and of
a sheet does nothing on a drag, and a tap that slid off simply vanished.

Measured on the live canvas with synthetic events: a finger that slid 15 pixels on a
"plus" adds a node (it used to add nothing); at 30 it does not add — that is a drag
already; a mouse at 4 adds, at 15 it does not, its threshold has not changed.

---

## 6. A way of measuring that we did not know

`PerformanceManager` subscribes to a `PerformanceObserver` with the type
**`long-animation-frame`** — the browser itself reports which script blocked a frame and
by how much. They count the median, the p95 and the p99 by interactions — exactly the
shape that is in our plan of measurements. This would replace the handmade wrappers
around `performance.now()`.

---

## What is not worth taking

Everything that was the reason for turning it down a year ago has stayed the reason: a DOM
element per object, React, a signals library of their own, shapes as records in a store,
the ceiling of 4000 objects. The details are in
[tldraw-evaluation.md](tldraw-evaluation.md).

---

## What else is still open from here

Four of the items that stood here are taken: the scrolling at the brim (§2), the clamp of
the canvas and the Safari pause when exporting a PNG (§3, §4), a separate drag threshold
on the buttons for a finger (§5). What is left:

1. **`long-animation-frame`** instead of the handmade wrappers around `performance.now()`
   (§6) — the browser itself says which script ate a frame.
2. **The selection rectangle does not drive at the brim** along with the other gestures:
   its start lives in screen coordinates. To switch it on too, the start has to be kept in
   world coordinates and translated into screen ones every frame.
