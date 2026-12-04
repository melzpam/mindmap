# The sticky of Whimsical: a teardown and a plan to "do the same"

Measured on 4 December 2026 on a live board in a real browser (Kimi WebBridge,
the user's session) rather than by the documentation and not by screenshots. The
numbers were taken in four ways: out of the answers of their own API, out of the
pixels of their canvas, out of the DOM layer they edit the text with, and — on the
second pass (sections 6–10) — out of their own code: `app.main`, `objects`,
`pages` from their CDN. Where a conclusion is not measured, that is said.

Their code is not carried over: below are the model, the numbers and the
behaviour. The same rule as in [tldraw-canvas.md](tldraw-canvas.md). The bundles
have no source maps (`mapmaker.whimsical.net` is not resolved from outside), so
the names of the variables below are the minified ones, and are given only so that
a number can be found again.

---

## 1. What a sticky is in their model

A sticky at theirs is called a **`simple-note`**. Here is its record whole — out
of the answer of `POST /api/items.sync`, the format `transit+json`
(ClojureScript), decoded by their own cache of keys:

```clojure
:simple-note {:style {:color :yellow
                      :autosize-text? true
                      :show-author?   false
                      :font-size      :l1}
              :rect  {:x 360, :y 156, :width 240, :height 240}
              :marks #{}
              :autosize true}
```

What follows from this:

- **the colour is a name rather than a value** (`:yellow`, `:green`, `:purple`),
  and the value is picked by the theme;
- **the size of the type is also the name of a level** (`:l1`) rather than pixels;
- **two different automatic fittings**: `:autosize-text?` is fitting the type to
  the box, `:autosize` is fitting the box to the text. Those are different flags;
- `:marks` is a set (reactions, stamps);
- `:show-author?` is showing the avatar and the name inside the sheet.

This record lies in the field `default-style` **at a folder and at every board**:
they remember the last used style of a sticky for each file separately, and a new
sticky inherits it. On different boards of the same user different colours stand
there (`:yellow`, `:green`) and an identical 240×240.

---

## 2. How it is drawn

A board is **one `<canvas>` with a `2d` context** (3556×2334 at a DPR of 2, that
is, 1778×1167 CSS). No tiles in the DOM, no WebGL: checked by a call of
`getContext("2d")` and a reading of the pixels.

The measurements by the pixels of the canvas, a scale of 100 %, the dark theme:

| what | the value |
|---|---|
| the default size | **240 × 240 CSS px** (480 × 480 device) |
| the fill | solid, `#5a367d` |
| the border | `#6b4a8a` — of one device px, that is, half a pixel of CSS, and **lighter than the fill** |
| the rounding | **none**: the corner is cut by 2 device px, which is antialiasing rather than a radius |
| the shadow | one device px of `#26243a` **only underneath**; on the right there is no shadow |
| the font | their own Dinsical (variable), the mono one Monsical |

The palette is 11 names, and each has **a value of its own for the dark and for
the light theme**, set in `oklch` rather than derived by a formula. The values of
the dark theme (`--us-bg-theme-<name>-strong`), converted into sRGB by their own
canvas:

| the name | hex | oklch |
|---|---|---|
| purple | `#8013d9` | `oklch(50% .2557 301)` |
| violet | `#5539e8` | `oklch(50% .245 280)` |
| blue | `#0066ae` | `oklch(50% .1399 249)` |
| green | `#017369` | `oklch(50% .0883 184)` |
| yellow | `#c0991f` | `oklch(70% .1353 89)` |
| orange | `#b76a34` | `oklch(60% .1198 53)` |
| red | `#b1223f` | `oklch(50% .177 16)` |
| crimson | `#8a5051` | `oklch(50% .0782 20)` |
| pink | `#9c00b0` | `oklch(50% .2373 322)` |
| brown | `#706147` | `oklch(50% .0433 81)` |
| gray | `#475767` | `oklch(45% .032666 248)` |

The main thing in this table is not the colours but **the lightness**: nine names
out of eleven have `L = 50 %`, and only the yellow and the orange are raised to 70
and 60. That is, the colours keep an identical lightness, and the exceptions are
made where the hue would not read otherwise. White text over any of them gives one
and the same contrast.

The measured fill of a sheet (`#5a367d`) **matches no token out of the table**: the
canvas has a set of values of its own, darker than the one of the interface.
Checked by a search over their CSS and over two of their JS packages (5.5 MB and
2.8 MB) — the literal is not there, so the value is assembled at runtime. We did
not dig further.

---

## 3. How the text is edited

The most useful observation: **the text is not edited on the canvas**. At the
moment of an edit an ordinary DOM element appears over the canvas:

```
<div contenteditable="true">   box: [850, 616, 240, 240]
                               font: 27px / 36px Dinsical
                               color: rgb(255,255,255)
                               padding: 15px 15px 189px
```

It stands **exactly by the border of the sheet** and has the same 240×240. The
padding is 15 px at the top and at the sides; the bottom padding is computed so
that the editable area covers the whole sheet (240 − 15 − 36 = 189 at one line),
that is, a click anywhere on the sheet puts the caret in. Both numbers were later
found in their code (section 10): 15 is a fraction of the size, `w × 0.06`, and 36
is a separate constant of the bottom padding. The text is pressed **to the upper
left**, in white.

That is exactly the hybrid scheme every canvas editor arrives at: draw yourself,
and give the editing to the browser.

---

## 4. The automatic fitting of the type — a measured ladder

I typed text into a sheet and measured after every paste:

| characters | the type / the leading | lines that fit | the size of the sheet |
|---:|---|---:|---|
| 6 | 27 / 36 | 1 | 240 × 240 |
| 84 | 21 / 28 | 5 | 240 × 240 |
| 296 | 13 / 16 | 10 | 240 × 240 |
| 584 | 13 / 16 | — | 240 × **355** |
| 876 | 13 / 16 | — | 240 × **499** |

The rule reads with no guesswork:

1. the width **never** changes — only the height;
2. the type goes down the ladder until the wrapped text fits the box;
3. at `13 / 16` the ladder ends — that is the floor;
4. after that **the box itself grows**, downwards, and the type stays on the floor.

The intermediate steps between 27 and 13 I did not catch: the step of the paste was
too large. Three are measured — 27/36, 21/28, 13/16; the ratio of the leading to
the type holds at about 1.33.

On the second pass the ladder was found in their code whole — it is the common
scale of type of the whole board rather than anything of the sticky (the table
`HSe` in `pages`, and the same scale in words in their own built-in help, "Font
Sizes"):

| the level | `xs` | `s` | `m` | `l0` | `l1` | `l2` | `l3` | `l4` |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| the type | 13 | 15 | 18 | 21 | **27** | 36 | 60 | 90 |
| the leading | 16 | 20 | 24 | 28 | **36** | 48 | — | — |

The leading is `4/3` of the type, rounded to a multiple of four. By default the
board has `m` = 18; a sticky begins with `l1` = 27 and goes down. The step
`18 / 24` between 21 and 13 did not turn up in my measurements, but it is in the
scale, and there is no reason to skip it.

---

## 5. The controls and the composition of the panel

- **Creating**: the "Sticky note" icon in the left rail or the key **N**, then a
  click on the canvas — the sheet appears at the place of the click and at once in
  an edit.
- **Selecting**: a thin border, **square handles at the corners** and **round dots
  at the middles of the sides**.
- **The panel above the sheet** from left to right: − `Auto` + (the type), **B**,
  *I*, more-about-text (the strikethrough is there too), a list, the settings of
  the list, a link, an `@` mention, the colour, "show the author", a duplicate, a
  comment, a "…".
- **The author**: when it is on, an avatar and a name are drawn at the bottom of
  the sheet — inside the sheet rather than beside it.
- The browser's context menu on a sheet in an edit gives, besides the usual,
  **"Copy as Markdown"**.

The blue "+" at the brim of a selected sheet, which is visible on the screenshot
that was sent, was caught and measured on the second pass — section 9.

---

## 6. The three states of a sheet and what is visible in them

Taken by a pixel measurement: the cursor is put through
`Input.dispatchMouseEvent`, the snapshot is cut up and every brim is read by its
colour. The sheet is 240 × 240, the scale 1.

| | what is drawn |
|---|---|
| at rest | only the fill, neither a border nor handles |
| **a hover** | a border of **1 px** of the colour `#84A1DD` outside the fill — and **nothing** more |
| **a selection** | the same border, **square handles at the four corners** and **round dots at the middles of the sides**, and above the sheet a panel |
| **an edit of the text** | the border and the dots are in place, **there are no corner handles**, and in an empty sheet there is the hint "Add text" |

The transitions worth knowing, because they are not obvious:

- one click on an unselected sheet selects it;
- another click on an already selected one is **an edit of the text** (rather than
  "deselect");
- `Escape` out of an edit is not "return to the selection" but **deselect
  altogether**. Because of that `Escape`+`Backspace` does not delete the sheet:
  one has to delete a selected one, with a single `Backspace`;
- during a drag the border, the handles and the panel **hide**. The sheet itself
  travels as it is: no ghost, no translucency, no shadow.

---

## 7. The moving: a grid of 12 and snapping to objects

**The grid.** The background is marked out with dots every **12 px**, every second
one larger — that is, the large step is 24. A dragged sheet sits down on that grid:
in a series of measurements it landed on positions differing by exactly 12. The
whole of their geometry is strung on that twelve: 240 = 20 × 12, and the gap
between neighbours 24 = 2 × 12.

**Snapping to objects.** When the brim of a travelling sheet comes up to the brim
of somebody else's object, it is pulled to it, and guides are drawn along the brims
that coincided: a line of **1 px** of the colour `#9E6067` (a muted red), from the
left edge of one object to the right edge of the other. If both the top and the
bottom coincided, both lines are drawn.

The tolerance I measured by a stepped drag: at 11 px the snapping still fires, at
12–13 it no longer does and the sheet sits down on the grid. So **the threshold is
about 10–11 px**; I cannot honestly say more precisely — the drag is synthetic, and
a systematic error of a pixel is there.

In the interface they have this as two independent toggles: **"Snap to grid"** and
**"Snap to objects"** (the strings are in `app.main`). Snapping to objects has
priority: it takes one off the grid.

**We have all of this already** — [`src/layout/snap.ts`](../src/layout/snap.ts),
six lines per rectangle, the markers of equal gaps, and `Alt` switches it off. The
difference is only in the numbers and in how it looks:

| | Whimsical | at ours |
|---|---:|---:|
| the step of the grid | **12** (a large dot every second one, 24) | **24** — step 8 ([view.ts:61](../src/view.ts:61)) |
| the tolerance to an object | **≈ 10** | 7 ([app.ts:1295](../src/app.ts:1295)) |
| the tolerance to the grid | not measured | 4 ([app.ts:1334](../src/app.ts:1334)) |
| a guide | solid 1 px, a muted red | dashed `4 4`, the colour of the accent ([style.css:276](../src/style.css:276)) |
| the marker of a gap | did not see one | there is one, `.mm-space` |
| the toggles | two: the grid and the objects | one: the grid |

What is interesting is not the difference in the tolerance but **the twelve**. At
theirs 240 = 20 × 12, the gap 24 = 2 × 12, a large dot every 24 — one number holds
the whole board. The same instinct had fired at ours already, but around a
different number: 260 = 10 × 26. With a sticky of 240 it stopped adding up — and
that is what the plan ends with, step 8: the step of the grid became 24, and the
size of a sheet, the gap to a neighbour and the step of the buttons of the width
all stood on it at once.

---

## 8. The size: the corners only, free proportions, a floor of 48 — **done**

- The size is changed by **the four corner handles only**. The dots at the middles
  of the sides are not a resize, they are the "+" out of section 9. (The measurement
  stays as it is; at ours an edge is pulled too — that is our deliberate departure
  from it, step 11 of the plan.)
- The proportions **are not fixed**: I pulled a corner by `+100, +40` and got
  336 × 276. The squareness of a sticky is only a default value.
- The opposite corner stays in place.
- **The floor is exactly 48 × 48.** I pulled a corner far past the opposite one:
  the box stood at 48 × 48 and went no further, and the upper left corner did not
  move. In their code it is exactly the same number: for a sticky the method
  "minimum size" returns `{w 48, h 48}` (`Qjt=48` in `objects`).

What happens to the text at a manual size I did not measure: the sheet on this pass
was empty. From section 4 it follows that the type ought to be recomputed for the
new box, but that is a conclusion rather than a measurement. **At ours it is now
measured:** a sheet with text, squeezed by a corner down to 48 × 48, is set in a
type of 15 instead of 27 — the fitting counts by the new box, because it counts by
the `h=` that its own handle rewrites (step 9 of the plan).

---

## 9. The "+" at the brim: a neighbouring sheet — **done**

This is the answer to the question "how do identical ones get built next door".

1. At a selected sheet the middle of every side is a small round dot.
2. **On a hover over the dot** it grows into a blue circle of **⌀ 24** with a dark
   "+" inside, and at the same time **a preview of the future sheet** appears on the
   canvas — at full strength, of the same fill and the same size, in its own future
   place. Take the cursor away and the preview vanishes. It is not a ghost and not a
   translucent hint: it looks like a real object, and for a while I took it for one
   already created.
3. **A click on the "+"** creates a sheet: the same colour, the same size of
   240 × 240, **a gap of 24**, aligned on the axis. No link between the sheets
   appears — this is not a tree but a flat board.
4. The new sheet is at once **in an edit of the text**, with the hint "Add text".

Their code says the same and adds what cannot be seen on an empty board (`app.main`,
the functions around `E6n`):

- the gap is that very constant `kpt = 24`, declared next to the string
  `Sticky note` and the default size `iH = 240`;
- the direction is `left` / `right` / `up` / `down`;
- **if the place is taken, the candidate is shifted one more step and checked
  again**, and so on for up to 45 attempts. That is, the "+" never puts a sheet
  over somebody else's.

A sticky has no keyboard "create a neighbour": `Cmd+Enter` ("Add sibling node") and
`Shift+Tab` are the commands of *mindmap* nodes, a different type of object. For a
sticky what is left is `Cmd+D` — a duplicate.

---

## 10. The numbers that were found right in their code

All out of the public bundles `whimsical.com/s/app/assets/*.js`. The names are
minified, and are given as an address rather than as code to carry over.

| what | at theirs | where |
|---|---|---|
| the default size | **240** | `iH` next to the string `Sticky note` |
| the gap to a neighbour | **24** | `kpt` there too |
| the minimum size | **48 × 48** | the "min size" method for a sticky |
| the padding | **`clamp(w × 0.06, 4, 20)`** | `Wjt=.06, Gjt=4, Kjt=20` |
| the bottom padding with an author | **36** | `qjt`, instead of the usual one |
| the width of the text wrapping | `240 − 2 × the padding` | `Xjt` |
| the scale of the type | 13·15·18·21·27·36·60·90·126·180·360·675 | the table `bZ` |
| the leading | `4/3` of the type, a multiple of 4 | the table `HSe` |

The most useful thing here is that **the padding is not a constant but a fraction of
the size**: 6 % of the width, no less than 4 and no more than 20. At 240 that is
14–15 px (the rounding is not readable in the minified form; measured at ≈ 15), at
the minimum 48 it is 4, and at everything wider than ≈ 333 it is 20. A sheet is not
"eaten up by its padding" as it shrinks, and does not sprawl as it grows.

**Their palette is three-layered.** Their own help describes this directly: every
name of a colour gives a `Base Fill` (a saturated fill — a sticky is filled with
it), an `Outline Fill` (a light background for the outline mode) and an `Outline
Stroke` (the border). Our `tint()` is their second and third layers; of the first,
the solid one, we have none at all. That is why their sticky looks different from
ours at similar hues.

**The format of the text in a sheet** is hiccup with a limited set of blocks:
`:p`, `:h1`–`:h3`, `:ul`, `:ol`, `:checklist` (with `:checked?`), indents through
`:indent`; inside the blocks `[:b] [:i] [:s] [:code] [:highlight] [:a {:href}]
[:soft-return]`. The blocks `:code`, `:divider`, `:togglelist`, `:embed` are not in
a sheet — they are only in documents. A set of exactly the size our markdown can
do anyway.

---

### How this was measured, so as not to repeat the mistake

A board is drawn only in a tab in the foreground. While the tab was in the
background, `requestAnimationFrame` was throttled, and the snapshots showed frames
lagging behind the cursor: the first series of measurements of the snapping gave
senseless numbers ("it snapped at 4, it did not snap at 16"). It is cured by
`Page.bringToFront` plus `Emulation.setFocusEmulationEnabled` before a series; after
that the positions agree to within a pixel. That is the same rule as the one we have
written down about measurements on a live canvas.

---

## 11. How it is done at ours

| | Whimsical | at ours |
|---|---|---|
| where it lives | a record in their document | a quote with the marker `<!-- mm: kind=sticky … -->` ([md.ts:1294](../src/md.ts:1294)) |
| the size | 240 × 240 by default, a corner pulls freely, a floor of 48 × 48 | `w=` and `h=`, by default 240 × 240, a floor of 48 × 48, a ceiling of the height of 1600; a corner pulls just as freely (step 9), and the width is moved by ±48 buttons too |
| the fill | solid, white text | solid, light ink `#f5f5f5`; the hue is brought to 4.5 against theirs ([palette.ts](../src/palette.ts)) |
| the palette | 11 names, oklch, by the theme | 10 names, hex, one set for both skins — and that is measured, see step 2 |
| the corners | square | square |
| the padding | a fraction of the width: 6 %, no less than 4 and no more than 20 | the same fraction, a `clamp` right in the styles — the browser counts it |
| the type | the scale 13·15·18·21·27·36…, a sticky begins with 27 and goes down | the same scale; with a box (`h=`) it is fitted by itself from 27 down to 13, with no box it is 13; the headings differ by their weight |
| the overflow | grows downwards | grows downwards in steps of a line up to 1600; an embedded document up to 400, the rest in a popup window |
| the editing | a `contenteditable` over the canvas | a `contenteditable` on the node itself — we are in the DOM anyway |
| the panel | 14 buttons | `edit · − Auto + · colour · narrower · wider · duplicate · delete` ([panel.ts:42](../src/panel.ts:42)) |
| the creating | the rail or an `N`, then a click on the canvas | the rail or an `N` — the sheet is at once under the cursor, with no mode and no second click |
| a neighbour | a "+" at the brim: the same colour and size, a gap of 24, up to 45 attempts to find a place, a showing of the future sheet on a hover | the same, and "taken" is counted with the gap — a row of presses stays even; the showing on a hover is there, with a mouse (step 10) |
| the author, the reactions, the comments | there are | there are not, and none is planned |

Two conclusions out of this table. The first: **we already do the editing of the
text the same way** they do, and more cheaply, because a node is DOM anyway. The
second: all the rest of the difference is not architecture but numbers and styles,
that is, work one can take in at a glance.

---

## 12. The plan: how to make it similar

The order is chosen so that every step is visible on the screen by itself and
breaks no format.

### Step 1. The format: the height and the level of the type — **done**

Two new properties in the marker, both optional:

```
> <!-- mm: kind=sticky color=plum at=1240,-320 w=240 h=240 size=21 -->
```

- `h=` is the height in pixels. It is clamped by the same limits the layout stops
  the height with (48…1600, at an embedded document 48…400): a record the layout
  would trim at once would be an untruth in the file. It is **a lower boundary**
  rather than an exact size: text that did not fit it pushes the sheet apart, as
  before. An exact size will appear together with the automatic fitting (step 3) —
  for now it has nothing to grow upwards with.
- `size=` is the type as **a number of pixels**, and only a step of the scale:
  `13 · 15 · 18 · 21 · 27 · 36`. The word `auto` is accepted and means the same as
  the absence of a record.

Writing the type as a number rather than as the name of a step (`l1`, `l2`) was
decided on the spot: next to it stand `w=240 h=240`, also pixels, and `size=21`
reads with no table. The names of the steps stayed in
[`STICKY_SIZES`](../src/layout/sticky.ts) — in the same place as the leading for
each.

A type fitted automatically **does not get into the file**: it is computed out of
the text and the box. In the file there is only what the person chose. That is the
same rule by which we do not write the layout into the file.

Done: the scale and `stickySize` in `layout/sticky.ts`, the parsing and the writing
in `md.ts`, `height`/`size` in `types.ts`, the variables `--sh`/`--sfs`/`--slh` in
`view.ts` and `style.css`. The tests in `test/sticky.test.ts` became 17.

### Step 2. A square by default and a solid fill — **done**

- a new sticky is **240 × 240** rather than 260 in width and whatever comes out in
  height;
- `Swatch` gets a third field — `ink`, and the palette is set **by the skins**: a
  solid fill and ink that reads on it;
- `border-radius: 0` for `[data-kind="sticky"]`, and the shadow is one line
  underneath;
- the lower limit of the size is **48 × 48**, as at theirs, instead of the present
  `STICKY_W.min = 120`.

The price is honest and has to be named: `scripts/check-contrast.mjs` right now
checks `--sticky-ink` against a mixture of the hue with the paper
([line 78](../scripts/check-contrast.mjs:78)). After the move to a solid fill the
check has to be rewritten onto the pair "the fill ↔ the ink" for each of the ten
colours in both skins. That is not an add-on but the very thing the check exists
for: ten new pairs are ten new ways of getting unreadable text.

**Done, and in two places not as it is written above.**

The first: the palette is **not** set by the skins. The plan said "by the skins"
after their example, but the numbers said otherwise. At theirs the set depends on
the theme (the light one 60 % lightness, the dark one 50 %) because their dark
canvas is almost black and a sheet at full lightness glows on it. Our dark canvas
is `#2d3142`, noticeably lighter, and the counting had to be done from it:

| the paper | against the letters | against the light canvas | against the dark one |
|---|---|---|---|
| taken at 4.5 against the letters (done) | 4.5 | 4.5 | 2.6 |
| darkened "as at theirs" | 7.0 | 7.0 | 1.7 |
| lightened to a pastel | 2.6 | 2.6 | 4.5 |

The second row we do not want: the sheet drowns in the dark canvas. The third we do
not want either: a letter does not hold on it. The first passes everywhere — so the
set is one for both skins, and the ink is light in both.

How the paper was got: the hue is multiplied by the fraction at which the contrast
with the ink is **exactly 4.5**. The fraction is its own for every hue — the mustard
darkens (0.74), the slate lightens (1.08) — and what comes out is a family where all
ten papers hold a letter equally and differ only in their hue. That is the same
device as at theirs: `oklch` with one lightness for the whole theme and a different
saturation, only counted in sRGB. The fraction is looked for by a bisection of the
interval and butts into 255 from above; if it has butted in, the paper stayed darker
than needed, that is, the contrast is only above the threshold. So the threshold
holds for any colour rather than only for our ten: `color=#ffffff` will become grey.

The second: the third field appeared not in `Swatch` but as a separate type
`Paper extends Swatch`. The colour of a node of a diagram has no ink — there the
text lies on the paper of the canvas rather than on a fill, and an optional field
"only for a sticky" in the common type would be a lie about half of its uses.

Found along the way: a link inside a sheet took its colour from the canvas
(`--link`) and on a solid paper gave **1.4** in the light skin and **1.8** in the
dark — that is, it was unreadable. Now a link inside a sticky takes the colour of
the paper, and what tells it apart is the underline, which was there anyway. The
backing of `code` and the fences of code are a translucent black not depending on
the skin.

Done: `Paper`, `STICKY_INK`, `STICKY_CONTRAST` and the counting of the paper in
[`palette.ts`](../src/palette.ts); `--sfill`/`--sink` in `view.ts`; the square
corners, the shadow of one line and `--sticky-shade`/`--sticky-code` in `style.css`;
`STICKY_W = { min: 48, def: 240, max: 720 }` in `md.ts`; `w=240 h=240` in the
template of a new sticky. The check of the contrast is rewritten onto the pair "the
paper ↔ the ink" and calls that very `stickySwatch` the application paints the
sheets with. The tests became 376.

### Step 3. The automatic fitting of the type — **done**

A new module `src/layout/fit.ts` — pure arithmetic, like `gesture.ts`:

```ts
/** The ladder of the types of a sticky: the type and the leading. */
export const STEPS = [
	{ fs: 27, lh: 36 },
	{ fs: 21, lh: 28 },
	{ fs: 17, lh: 22 },
	{ fs: 13, lh: 16 },
]
```

The first, the second and the fourth steps are measured at theirs; the third is
ours, inserted by the same ratio of 1.33, because a step from 21 straight to 13 is
too large to the eye. That has to be marked in the code by a comment rather than
passed off as a measurement.

The function chooses **the largest step at which the wrapped text fits the box**.
The wrapping is not counted by it: how many lines the text will take is known only
by the browser, and we have a measurement in `view` for that already. So `fit.ts`
gets the measurer as a parameter — and stays checkable by numbers with no browser,
while `view` stays the only place that touches the DOM.

**Done, and a ladder of our own was not needed.** Step 1 brought the whole scale out
of their code, so `fit.ts` does not start a `STEPS` but takes the steps out of
`STICKY_SIZES`: 27 · 21 · 18 · 15 · 13. The invented step 17/22 out of the plan
above is not needed — in its place stands the measured 18/24, and between 21 and 13
there is a 15/20 too.

The ceiling of the fitting is 27 rather than 36: at theirs a new sheet is set in
`l1`, and it goes down from there. Larger is only by hand, by a record `size=`.

The fitting switches on only if the sheet **has a box** (`h=`) and the type is not
chosen by hand. With no box there is nothing to fit out of: the height of such a
sheet is by its text anyway, any step "will fit", and a sheet of one word would be
set as a heading. A new sticky always gets a box (step 2), so the rule concerns only
sheets written by hand with no `h=`.

The run goes from the top down rather than by a bisection: there are five steps, the
first one that suits ends the search, and a short text is enough with one
measurement — a bisection would cost three always. The floor is not measured at all:
if not one step above it suited, then it is the one.

A check on a live canvas by their own table out of section 4, the same box of
240 × 240:

| characters | at theirs | at ours |
|---:|---|---|
| 6 | 27 / 36, 240 × 240 | **27 / 36**, 240 × 240 |
| 84 | 21 / 28, 240 × 240 | **21 / 28**, 240 × 240 |
| 296 | 13 / 16, 240 × 240 | **13 / 16**, 240 × 240 |
| 584 | 13 / 16, 240 × 355 | 13 / 16, 240 × **344** |
| 876 | 13 / 16, 240 × 499 | 13 / 16, 240 × **504** (after step 4) |

The first three rows agreed to the character. The fourth diverges by 11 pixels, the
fifth by 5 — that is our padding of 12 against their 14 and a different typeface
rather than a different rule. (The fifth row was measured after step 4 already:
before it the box butted into the ceiling of 400 and the text was cut off.)

**The editing.** The type is recomputed at the exit from an edit rather than at
every letter: to relay the canvas at every press would mean moving the node under
the cursor. But while one is editing, the sheet must not hide what is typed — the
height is set on the nodes by the measurement inline, and at a sheet there is an
`overflow: hidden` on top of that, and together they would cut the text off right
under one's fingers. So in an edit the height is held by the text itself, and the box
out of the file stays a lower boundary; at the exit the type goes down to the step
that suits.

**Found along the way, and that was fixed separately.** An edit appended the captions
of the buttons into the file. Inside a node, besides the text, lie real elements —
the circle of the folding at a parent of a map and the "show it whole" at a sheet —
and both are marked `contenteditable=false` and must not be edited. But the text was
taken into the model through `el.textContent`, and that takes them too: the CSS that
hides the "show it whole" does not affect `textContent` in any way. Measured on a
live canvas: an edit of a parent of a map gave `"Another root−"`, an edit of a sheet
`"The new text of a sheetshow it whole"`. Now the text is gathered bypassing
everything marked "must not be edited" — by the same rule those elements are marked
by. The error is not out of this step and not out of the two previous ones:
`endEdit` read `textContent` before them too — but running into it happened exactly
here, when a sheet became a box with a cut-off.

Done: [`src/layout/fit.ts`](../src/layout/fit.ts) (pure arithmetic, the measurer as
a parameter), `fitStickies` in `view.ts` between the reset of the sizes and the
measurement, the rule of the editing in `style.css`, `editedText` in `app.ts`,
[`test/fit.test.ts`](../test/fit.test.ts) on a fake measurer. The tests became 381;
the editing was checked on the canvas — there are no tests for it, because there are
no tests with a DOM in the project at all.

### Step 4. The growth downwards past the floor — **done**

When the text has not fitted even at `13 / 16`, the height grows — by their rule, in
steps of a line. That replaces the present cut-off at 400 and the popup window; a
limit is needed anyway, but its role changes: not "cut off" but "we grow no
further". I propose leaving 400 × 4 = 1600 as the ceiling and saying so in
`STICKY_MAX_H`.

**Done, and the steps of a line turned out to be not code but arithmetic.** The
height of a sheet is the padding plus a whole number of lines, and it cannot be
anything else: nothing had to be rounded, and the growth goes by 16 pixels by itself.
Measured on the canvas at 13 / 16 and a box of 240 × 240:

| characters | the height | that is the padding + lines |
|---:|---:|---|
| 300 | 240 | the box, the text fitted it |
| 400 | 248 | 24 + 14 × 16 |
| 500 | 296 | 24 + 17 × 16 |
| 700 | 408 | 24 + 24 × 16 — the former ceiling is passed |
| 1200 | 664 | 24 + 40 × 16 |
| 3000 | 1600 | the ceiling, further on in a popup window |

**There came to be two ceilings, and that is not an oversight.** 1600 is for the
text of the sheet itself; for a sheet with an embedded document the former 400 stayed
(`STICKY_EMBED_MAX_H`). An embedded document is not the text of the sheet but its
preview: it lives in a file of its own, opens at a press and is sometimes a hundred
lines long. That is exactly what the limit was justified by from the very beginning —
"one sticky would cover the whole board" — and for a preview that reasoning has not
gone anywhere, while for its own text it fell away: there is nowhere else to read the
text of a sheet. Checked on the canvas: an embedded document of 60 lines stands at
400 with a cut-off, with contents of 2024 pixels.

The ceiling depends on `embed=`, and the order of the records in a marker is free, so
the height is clamped **after** the parsing of the whole marker rather than in the
`h=` branch: `h=900 embed=yes` and `embed=yes h=900` are obliged to mean one and the
same thing.

Done: `STICKY_MAX_H` = 1600 and `STICKY_EMBED_MAX_H` = 400 in
[`layout/sticky.ts`](../src/layout/sticky.ts), `STICKY_H.embed` and
`clampH(n, embed)` in `md.ts`. The tests became 382.

### Step 5. The controls — **done**

- the key **N** and a click on the canvas — create a sticky at the place of the
  click, at once in an edit (we have both the rail and the editing in place already:
  this is a binding);
- the panel of a sticky gets **a step of the type** (− `Auto` +) and **a duplicate**;
- `narrower`/`wider` stay, but change the width by a step of 48 from 240 rather than
  40 from 260 (48 so that the step lands on the grid out of step 8; if the grid is
  left alone, then 40).

**There will be no click on the canvas, and that is not a simplification.** "A key,
then a click" is a mode: between the press and the click the application lives in the
state of "we are about to put a sheet down". We once rejected a rail of tools
precisely for its modes (the header of [`rail.ts`](../src/rail.ts)), and to start
them up again for the sake of one type of block would be dishonest. A key needs no
mode: the cursor on the canvas is known anyway, and the sheet is born under it at one
press. The second click in their scheme is needed because the tool is chosen **with
the mouse in the rail** — at that moment the cursor is not over the canvas, and there
is nowhere for the place to come from.

The sheet lands **with its middle under the cursor**: by a corner a sheet of
240 × 240 would drive off to the right and down, past the place one is looking at.
Measured on the canvas — the middle of a new sheet coincides with the point of the
world under the cursor to the character (271, 333 at a cursor of 400, 300 and a zoom
of 0.71). With the grid on the place is rounded to its step, as at a drag:
`at=338,390` is 13 × 26 and 15 × 26 (the step of the grid then was 26; it was changed
by step 8). If the mouse has not been moved once since the loading, the sheet stands
in the middle of the canvas (the measurement: the middle of the sheet 681, 800 = the
middle of the canvas in the units of the world).

**The type is a step rather than a menu with a scale.** Three slots `− Auto +`, as at
theirs. It steps from the type that is **on the screen**: it could have been put by a
`size=` and it could have been fitted by the automatic fitting, and "a step larger"
means larger than what is visible. The button in the middle shows the present type
and at a press returns the fitting. A run on the canvas:

| the press | the `size=` in the file | the type on the screen |
|---|---|---|
| — | none | 27 (the fitting) |
| − | 21 | 21 |
| − − | 15 | 15 |
| + | 18 | 18 |
| `Auto` | none | 27 (the fitting again) |
| + | 36 | 36 |
| + + | 36 | 36 — the scale has ended, the button does not spoil it |

**A width in steps of 48 lands on the floor exactly.** The run: 240 → `wider` 288 →
`narrower` 240 → 192 → 144 → 96 → **48**. The former 40 did not land on the floor at
all: 80 butted into the 48 of the clamp, that is, the button was pressed but the
number that arrived was not its own. Buttons pressed in a row — both of the width and
of the type — merge into one step of the history: three presses, one `⌘Z`, and the
width is 240 again.

**A duplicate is a copy of the block rather than of the node.** A sheet has one node
and it is the whole block; the copy is written as markup and moved aside by their gap
of 24 along both axes (the measurement: `at` 151,213 → 175,237, and the colour, the
size, the type and the text the same). Along the way `⌘D` got fixed: it was tied to
"duplicate" with the condition "there is a selection", and on a sheet it did nothing.

**Two defects found by this check are not out of step 5, but they had to be fixed
here.**

1. **An edit of the text did not reach the disk.** `endEdit` put the new text into
   the model and ended at that: no `syncTextFromDoc`, no `touch`. The text lived only
   in the memory — until the next edit of anything else at all, which started the
   writing. The measurement: the edit is committed, it is in the model, in
   `localStorage` a second and a half later the former text, and the `.md` panel
   shows the former one too. After the fix: the disk and the panel change at once.
2. **A deletion of a sheet left a stump.** A `⌫` on a sheet (and the bin in the
   panel) deleted the **node**, and the block stayed: in the file a
   `> <!-- mm: kind=sticky … -->` with an empty body, and on the canvas an empty
   paper there is already nothing to select it with. Now a sheet and a block of code
   go away whole — by the same path as "delete the diagram" out of the menu of a
   heading: by a rewriting of the file without them (`serializeDoc(doc, drop)` was
   taught a list, because selecting and deleting several at once is possible). The
   measurement: six `⌫` in a row, the blocks from 11 down to 5, and zero empty quotes
   in the file.

Done: `stepSize` and `STICKY_GAP` in [`layout/sticky.ts`](../src/layout/sticky.ts),
`STICKY_W.step` in `md.ts`, the composition of the panel in
[`panel.ts`](../src/panel.ts), `newSticky`, `stickyFont`, `dropBlocks` and the command
`N` in `app.ts`, `view.stickyFontSize` — the type a sheet is set in now. The tests
became 389, and one of them is new in kind: it checks the composition of the panel
against the drawing in `app.ts`. That is how a loss was found — the `dup` was in the
composition, while there was no branch for it in the drawing, and in the place of the
button emptiness was drawn.

### Step 6. The small things that make the likeness — **done**

The square corners (step 2), the pressing of the text to the upper left (it is so
already), the white text on the solid (step 2), the shadow as one line underneath.
The padding is **neither 12/14 nor 15 but a fraction of the size**:
`clamp(round(w × 0.06), 4, 20)`, as in section 10. That is one line in the layout and
the variable `--sticky-pad`, which `layoutSticky` sets; in exchange a sheet of any
size looks proportionate.

**Of the list only the padding was left.** The square corners and the light ink on
the solid came with step 2, the shadow as one line underneath out of there too, and
the text has been pressed to the upper left from the very beginning: it is a
paragraph rather than a caption.

**The layout has nothing to do with it, and the variable must not be set by it.** The
padding is a function of the width, and the width lies in the styles already in the
variable `--sw`; a `clamp` in CSS is exactly "no less and no more", and the browser
counts it, as it counts the wrapping of words. The main thing is not even that but
the order: `layoutSticky` works **after** the measurement, while the padding enters
the measurement — a sheet is measured together with it, and the type is fitted by the
box that is left to the text. A padding set by the layout would be one pass late.

**The fraction is not rounded.** In their code three numbers are visible — `.06`, `4`,
`20` — and no rounding is visible; at 240 the fraction gives 14.4 pixels, and the
measurement on their board ("≈ 15") agrees with that: a pixel either way is the
rounding of the device rather than a rule. To invent a `round` of our own for the sake
of an even number would mean writing into the code what was not measured.

Measured on the canvas, the padding and the box left to the text:

| the width | the padding | the box of the text |
|---:|---:|---|
| 48 (the floor) | **4** | 40 — a word fits, and that is what the floor of 48 is for |
| 96 | 5.76 | 84.48 |
| 240 | **14.4** | 211.2 |
| 333 | 19.98 | 293.04 — the ceiling has not come yet |
| 334 | **20** | 294 — it has, exactly where section 10 promised |
| 720 | 20 | 680 |

**The fitting of the type was not knocked off by the change of the padding** — the
three exact coincidences with their board hold: 5 characters → 27, 83 → 21, 296 → 13.
The numbers of the growth out of step 4 shifted by exactly the difference of the
padding and stayed the same arithmetic: 400 characters now give 253 = 28.8 + 14 × 16
(it was 248 = 24 + 14 × 16).

The caption "show it whole" takes the same padding sideways: it is obliged to stand by
the same brim as the text above it — checked on a cut-off sheet, 14.4 at the sheet and
14.4 at the caption.

Done: `--sticky-pad` in [`style.css`](../src/style.css), 390 tests.

### Step 7. A neighbouring sheet by the "+" — **done**

The middles of the sides of a selected sticky become dots; a click creates an
identical sheet: the same colour, the same size, a gap of **24**, along the same axis,
at once in an edit. If the place is taken, step on by 24 until it is free.

The preview on a hover (section 9) is left out of the brackets, as was proposed: it
costs one more pass of the layout, and the "+" is complete without it. The circle of
⌀ 24 with a "+" is theirs too: at ours a dot is of one size — 14 pixels with an area
of pressing around it — and it has no reason to grow.

**Zones of hitting did not have to be made.** The dots at the middles of the sides are
there at ours already: the same layer of handles a map starts a child with and a
diagram the next step. At a sheet it was switched off, and all the difference is that
at a sheet a dot means something else: not a link but a sheet next door. So a drag
from it draws nothing — the board is flat (the measurement: a drag of 120 pixels, the
blocks are still one, the links zero).

**"An identical sheet" is the colour, the width and the type of the source, and the
height is the one that is visible.** The first three lie in the file, and the new sheet
gets them as they are. The height is special: it could have been set not by a person
but by the text — and still it goes into the new sheet as a number, because **the same
size** is promised, and that is exactly the one that is visible. Exactly that is how
the key `N` chooses the height when it writes a square of 240 for a new sheet. What is
not carried over is only the body: not a word, not the `embed` marker — a neighbour has
in its body not a link to a document but words that are edited right there, and they
are selected at once.

The four sides from a sheet of 240 × 240 at the origin:

| the side | the `at` of the new one | what was checked |
|---|---|---|
| to the right | `264,0` | 240 + 24 |
| to the left | `-264,0` | a sheet is put down by **its own** width |
| downwards | `0,264` | |
| upwards | `0,-264` | by its own height: underneath exactly the gap is left |

**The gap is exactly 24, and that is measured on the screen rather than derived from
the `at`.** Between the brims of the neighbours there are 48 pixels of the screen at a
zoom of 2, that is, 24 of the world; the tops and the bottoms of both coincide to the
character.

**A sheet stretched by its text moves a neighbour away from the visible brim.** A sheet
with `h=240` that the text stretched to 605:

| the side | the `at` of the new one | the `h=` of the new one | the gap on the screen |
|---|---|---|---|
| downwards | `0,629` | 605 | 24.01 |
| upwards | `0,-629` | 605 | 24.01 |

The hundredth is the zoom of 1.874 rather than an error of the rule: 629 = 605 + 24.

**"Taken" is also "closer than the gap".** Their code says only "it does not put one
over somebody else's"; that is not enough — a sheet standing brim to brim looks like an
error rather than like neighbourhood. The choice is ours, and it is also what keeps the
row even. The run: a "+" to the right three times in a row **from one and the same**
sheet —

| the press | the `at` of the new one |
|---|---|
| the first | `264,0` |
| the second | `528,0` |
| the third | `792,0` |

— that is, every next one stands exactly "the width plus the gap" past the last rather
than right up against it. The step of the search at that is the gap itself, 24, rather
than the width of a sheet: what has to be looked for is the nearest free **place**
rather than the nearest free cell. The attempts, as at theirs, are forty-five; if all
are taken, the sheet stands at the last place checked — a press with no answer would be
worse.

**A dot keeps the size of the screen.** A matrix of zooms, with a pause between a change
of the camera and the measurement:

| the zoom | the dot on the screen | the deviation from the middle of the brim | the stand-off in the units of the world |
|---|---|---|---|
| 0.3 | 14 | 0 | 57.3 |
| 1 | 14 | 0 | 20 |
| 2 | 14 | 0 | 12 |
| 4 | 14 | 0 | 8 |

The stand-off is counted as `FOLD_OUT + HANDLE_GAP / z` and is therefore different in
the units of the world, while on the screen it is the same; that is not out of step 7,
all the handles behave so. A click on the "+" at a zoom of 0.3 creates a neighbour in
the same place, at `264,0`, and the camera does not stir: a neighbour is not shown
anew, it is put down next door.

**The defect found by this check is not out of step 7, but it had to be fixed here.**
The measurement in `view.measure` added a pixel to the width of **any** node:
`offsetWidth` is integral and truncates the fraction, and with no margin the text would
be cut off onto a wrap. A sheet does not need that margin — its width is set by `--sw`
and held by `max-width`, that is, it is not measured but declared. But the superfluous
pixel shifted the brim, and too much stands on the brim of a sheet: the very first run
of a row gave `552` instead of `528` — the search drove off by a whole step, because a
neighbour was measured a pixel wider than it is drawn. Now a sheet is measured exactly;
along the way the dots themselves stood symmetrically too — before that the right one
stood a pixel farther than the left.

Done: `STICKY_TRIES`, `StickySide` and `stickySpot` in
[`layout/sticky.ts`](../src/layout/sticky.ts) — the search for a place by pure
arithmetic, with no canvas; `newStickyBeside` in `app.ts`; the handles for a sheet in
`syncSelection` and `view.showHandles`. The tests became 395.

### Step 8. The grid: 26 → 24 — **done**

The snapping and the guides we have and they are made no worse (section 7); there was
nothing to build. One number was worth touching.

The step of the grid was 26, and it was tied to nothing: a sticky of 260 landed on it,
while the 240, the 24 and the ±48 out of step 5 did not. It became **24** (a large dot
every 48 or a small one every 12, as at theirs), and on the grid there stood at once:
the size of a sticky of 240, the gap to a neighbour of 24, the step of the buttons
"narrower / wider" of 48, the floor of the width of 48 and the ceiling of 720.

**One line in [`view.ts:61`](../src/view.ts:61)** — and everything that depends on it
travelled along: the dots in the background, the snapping, the step of ⌥⇧+an arrow and
the rounding of the place for a new sheet. That is not luck but how it is written down
in the code: the number is declared once, and the snapping takes it from the same place
the dots are drawn from.

Measured on the canvas at a zoom of 2:

| what | the measurement |
|---|---|
| the dots in the background | `background-size: 48px` = 24 of the world; a shift of half a step (171 at a camera of 195) — the dot stands in the middle of the cell |
| the snapping | past a dot by 1 and by 2 — the sheet sits down at `48,24`; past it by 3 — it stays where it was put |
| the tolerance | 4 pixels of the screen, that is, 2 of the world at this zoom — the same as it was |
| an `N` with the grid on | `at=48,-168` — both are multiples of 24 |
| ⌥⇧+an arrow | the neighbour drove off from 123 to 99, 75, 51 — by exactly 24 per press |

**And the main thing is what the step was begun for.** A sheet sat down on a dot stands
on the grid whole, with all four of its brims: `at=48,24`, the right one 288, the bottom
one 264. A neighbour created by the plus stands at `312,24` — the right one 552, the
bottom one 264. At the former 26 not one of these brims landed on the grid except the
left and the top.

**The step does not rewrite other people's files.** The former `at=`, measured out by
26, stay as they are: the grid is a magnet rather than a lattice, and the number changes
only where the next drag will pull. Checked along the way: the document all the
measurements of steps 7 and 8 went on came back from them byte for byte — five sheets
with a gap of 40 still stand with a gap of 40.

The tolerance of 7 against their 10 was left as it was: it is chosen for our grid, and to
change it blindly is to change the feel of a drag for the sake of somebody else's number.

Done: `GRID = 24` in [`view.ts`](../src/view.ts) with an explanation of where the number
comes from; the tests of the snapping are moved onto the real step — the former 26 stood
in them as data and after the change would read as a riddle; a test appeared in
`sticky.test.ts` that brings the numbers together: the step of the grid is read out of
`view.ts` as text (importing is impossible — it drags in the DOM) and is checked against
the gap to a neighbour, the floor, the ceiling, the default and the step of the width.
The tests became 396.

### Step 9. The size by a corner — **done**

The size of a sheet was changed only by the buttons of the panel, in steps of 48 in
width, and the height was a consequence of the text. There were no corners to pull at
all — for all that at theirs it is the main way (section 8).

The rule is taken out into `sizeByGrip`
([layout/sticky.ts](../src/layout/sticky.ts); at this step it was called `sizeByCorner`
— the edges appeared in step 11) and wholly repeats the measurements: one
corner is pulled, the opposite one stands, the proportions are free, the floor is
48 × 48, and the ceilings are the same ones the format limits `w=` and `h=` with (720,
1600, at an embedded document 400). What is rounded is **the side** rather than the
point: the moving edge is counted from the immovable one, otherwise a fraction of the
zoom would shift the brim the person did not touch too.

The handles are four circles at the corners of a selected sheet, `.mm-grip` in
[style.css](../src/style.css): empty, in an outline, smaller than the "plus" and with a
cursor along the axis of the corner. Empty deliberately — the "plus" is taken by the
creating of a neighbour at the middles of the sides (section 9), and two different
buttons on one sheet are obliged to look different. A handle has no threshold of a drag:
a button is either a handle of the size or nothing, and a click with no movement gives
the same size as there was, that is, changes nothing.

Measured on a live canvas (a sheet of 240 × 240 at `at=0,0`, a zoom of 2):

| what was done | what came out |
|---|---|
| the lower right corner by `+100, +40` | 340 × 280, the `at` did not shift |
| the same one far to the upper left | 48 × 48, the `at` did not shift, the type 27 → 15 |
| the upper left one by `−200, −100` | `at=-200,-100`, 248 × 148, the lower right corner stayed at `48,48` |
| in the file after the stretching | `at=-200,-100 w=248 h=148` — exactly what is visible |
| the grid on, the corner by `+25, +15` | 264 × 264: the corner stood on a dot of the step of 24 |
| the same with <kbd>⌥</kbd> | 289 × 279 — exactly under the cursor |

Four tests in `sticky.test.ts`: the four corners, the floor, the ceilings (the embedded
document included) and the fraction of the zoom. The tests became 413.

### Step 10. The preview of a neighbour on a hover — **done**

The last thing section 9 lacked: while the cursor is on the plus, the future sheet is
visible on the canvas. At theirs it is not a ghost and not a translucent hint — a sheet
at full strength in its own future place, and for a while one takes it for one already
created.

What is shown is the same `.mm-node[data-kind="sticky"]`, and its look comes to it not
by similar values but by the very same ones: `--sfill`, `--sink`, `--sfs` and `--slh`
are read off the element of the source sheet, where `syncDom` and the fitting of the
type left them. The preview has nothing to diverge from the real sheet with — the
properties are one. The place is one too: `nextSheet` in `app.ts` is called by both the
showing and the creating, and `stickySpot` is called from exactly that one function —
which is fixed by a test that reads `app.ts` as text and counts the calls.

The showing is needed precisely because the place of a neighbour is counted not along a
straight line from the brim: a taken one it goes round in steps up to 45 times, and with
no showing a press puts a sheet not where one is looking. Checked on two sheets where the
place on the right is taken:

| what was done | what came out |
|---|---|
| hovered over the "+" on the right (the place taken by a neighbour) | the showing at `528,0` — it stepped over the taken `264,0` |
| hovered over the "+" below (the place is free) | the showing at `0,264`, 240 × 240 |
| pressed that same "+" | a sheet created at `at=0,264 w=240 h=240` — exactly where the showing was |
| the fill and the type of the showing | `rgb(102,117,91)` and 27 px — exactly the same as at the source |
| took the cursor away | the showing vanished; the document all the while was the same two blocks |

With a finger there is no showing: a touch has no hover, and there is no point in
flashing a sheet an instant before the real one. The difference from theirs is one and
it is deliberate: the showing has no shadow. A shadow at a sheet means "it lies on top",
and this one lies nowhere yet — and that is the only thing it differs from a real one by.

With this ends the plan the approach began with: ten steps — eight original ones and
two added by sections 8 and 9. The eleventh and the twelfth were added by the work on
the live canvas.

### Step 11. Five remarks off the live canvas — **done**

The ten steps above measured somebody else's board and repeated it. The eleventh came
from another side: the stickies were tried in use, and five things came out. Three of
them are our mistakes, two are things left undone, and one of those two diverges from
section 8 deliberately.

**A sheet stayed pale after a drag.** The class `dragging` (an opacity of 0.35) was
taken off in five places out of six: the branch of the gesture that ended in a `return`
earlier carried it away with itself. Taking it off in six places is not allowed — a
seventh place will appear tomorrow; so exactly one element is marked now, `markDragging`
itself takes the mark off the former one, and `endDrag` and `cancelDrag` call it with a
`null`. Measured by a screenshot: an opacity of 0.34 across all three channels — that
was the pale sheet the person saw.

**The type in every sticky jumped while one was dragged.** The type fitted automatically
lived only in the DOM, and `syncDom` wiped it during the gesture: `relayout(animate,
remeasure=false)` skips the measurement, and there was nothing left to set the `--sfs`
to. The numbers: every sticky fell from 27 to 13 for the time of the pull and came back
to 27 after. Now the fitted type is remembered by `view.fitted`, and a frame with no
measurement takes it from there. Measured again: 27 before the gesture, 27 during, 27
after.

**The text in a sheet stopped being two lines.** To blame were two painters of one and
the same thing: the exit from an edit was painted by `renderInline` and `syncDom` by
`stickyBody`, and the guard `data-src` did not let the second rewrite somebody else's
work. The painter is one now, `drawText`, and the exit from an edit calls that same one.
Checked: `A test of Humpty
sat on a wall` stays two lines in the file, and on the
canvas, and after a second sticky has appeared.

**The size by an edge is a divergence from section 8, and a deliberate one.** At theirs
the edges are not pulled, the corners only; that is a measurement, it stays in force, and
we are not rewriting it. But changing one side without touching the other is a thing the
hands reach for, and it is worth it. `sizeByCorner` became `sizeByGrip`: an `r`, an `l`,
a `t` and a `b` next to the four corners, the same arithmetic, the same floor and
ceiling. The axis the grip does not touch is not counted at all — otherwise a move of the
mouse across the pull would correct it too. Measured on the live canvas (a sheet of
240 × 240 at `at=700,0`, a zoom of 2):

| what was done | what came out |
|---|---|
| the right edge by `+96`, the mouse taken off by `+40` down | `w=336`, `h=240` — the height did not stir, the left brim is at 700 |
| the top edge by `−48`, the mouse taken off by `+30` sideways | `h=288`, `at.y=-48` — the lower brim stands, the width is the same 336 |
| the handles on a selected sheet | eight: `t r b l` and `tl tr br bl` |

The bar of an edge goes along the whole side and flows around the "+" at its middle: the
"+" is painted after the bars and overlaps them, so one button does not take the other
away. Two tests in `sticky.test.ts` — an edge leads one side, and an edge has the same
floor and ceiling a corner has. The tests became 416.

**An edit by one click.** It was: a click selects, a double one edits. A click on a node
in which a word has to be corrected did nothing, while about the second click one has to
know. Now a press that has driven nowhere means "I am editing this text", and the caret
stands where one poked (`document.caretRangeFromPoint`). It can be told from a drag
exactly: a drag begins only past the threshold of a pull. Three cases do not open an
edit: a press with <kbd>⇧</kbd> or <kbd>⌘</kbd> (a selection is gathered), a click on one
of several selected (about the selection too) and a finger — there an edit costs a
keyboard slid out, and it is still opened by a double tap. The snapshot of the history
moved out of `startEdit` into `endEdit`: otherwise every click on a text would put into
the history a step in which nothing changed. Measured: a click — a `contenteditable` and
the caret on the first character; a pull of 120 × 96 — the sticky moved by 120 × 95 and
the edit did not open; two selected — a click on one did not open an edit, the selection
stayed a pair; a tap of a finger — selected and did not open, a double tap — opened.

**A sticky off the rail stands where one pressed.** It was: the button of the rail puts a
sheet into the flow of the document, that is, at the end of the map, and the camera
drives off to show it. A press on the rail is not a place on the canvas, and the button
had nowhere to take a place from; while a sticky has one always — it is not a part of the
structure, it lies where it was put. Now the button asks for a place: the chosen sheet
drives after the cursor, a press puts it down, and <kbd>Esc</kbd> or another button of
the rail take the choice off. This is not the mode of a tool, which we refused in the
header of [rail.ts](../src/rail.ts): a tool stays switched on and makes a second sheet,
while this one lives until the first press. The preview is that same `.mm-sheet` a
neighbour by the "+" is shown by, and the place for both — for the preview and for the
creation — is counted by one `stickySpotAt`. A right click on the empty canvas does not
ask for a place: it has named it already. Measured:

| what was done | what came out |
|---|---|
| pressed the button of the rail | `aiming`, a crosshair cursor, as many blocks as before, the camera in place |
| led the cursor to `760,560` | a sheet of 240 × 240 (480 on the screen at a zoom of 2), with its middle under the cursor to within a pixel, the paper `#886c43`, the type 27 |
| pressed | the created sheet stood exactly in the place shown — a shift of `0,0`, the same paper and the same type, at once in an edit with the words at the ready |
| <kbd>Esc</kbd>, then a press | no sticky appeared, the canvas behaves as usual |
| another button of the rail | the choice is off, its block is created |

### Step 12. An edit does not move the text — **done**

A remark off the live canvas: at a sheet with several lines the leading in an edit is
one and on the canvas another — the text jumps as soon as one pokes it. Measured by
screenshots and on the canvas: the showing went in a step of **40** world pixels, an edit
of that same text in **36**, a difference of exactly **4 pixels to a line**.

The four is the lower indent of a paragraph (`.mm-p`), and it stood between the lines
because every line was a paragraph: the parsing of the blocks reset the paragraph before
every new line of text, and `flushPara` with its `<br>` could not once glue two together.
An edit, though, shows the source text as it is, where a break is simply a break.

Now lines in a row are one paragraph with breaks, and a paragraph is ended by an empty
line. The indent between the paragraphs stayed in place: there it does mean "a new
paragraph", while between the lines of one paragraph it would mean who knows what.

| what was measured | was | became |
|---|---|---|
| the tops of the lines in the showing (a zoom of 2) | `420 · 504 · 584` | `424 · 496 · 568` |
| the tops of the lines in an edit | `424 · 496 · 568` | the same `424 · 496 · 568` |
| the step in world pixels | the showing 40, the edit 36 | 36 in both |
| the height of a text of three lines | 116 — the padding plus the lines plus two gaps | 108 = 3 × 36 |

The last row of the table is no quibble: "the height of a text is the padding plus a
whole number of lines" is promised in section 4, and the automatic fitting of the type
stands on it. While every line carried its own four pixels, the fitting counted by a
height the scale does not have, and at the boundary of a step chose a type smaller than
the one needed.

What the step does **not** touch: an empty line between the paragraphs still gives an
indent of 4 in the showing and a whole empty line in an edit. By their sense those are
different things (a paragraph against a line), and they have to be touched together with
the way a sticky shows headings and lists — that is, by a teardown of its own.

Two tests in `inline.test.ts`: lines in a row are one paragraph with a `<br>`, an empty
line ends a paragraph. The tests became 418.

### Step 13. The layout goes after the typing — **done**

A remark off the live canvas: a sheet grows off the text, while the handles of the size,
the bars of the edges and the pluses stay in their former place. The cause is a common
one and has nothing to do with a sticky: a node with a text grows right in the DOM, while
everything listed is counted off the model, which until the end of the edit knows nothing.

Measured on a sheet of 240 × 240 at a zoom of 2: the text typed stretched the paper to
497 world pixels, and the lower handles stayed at 240 — **82 screen pixels** past the
brim, and that is visible at once.

Now on an `input` in the node being edited goes that same recounting an edit ends by —
one to a frame, with no loss. One to a frame because an `input` arrives at every letter,
while the recounting is the only place of the frame that forces a recomputation of the
styles.

Out of that follow two things that were not there before. The automatic fitting of the
type became live: a text that has outgrown the box grows smaller along the typing rather
than after it (and that is exactly how their board behaves, section 4). And there is no
jump at the exit from the edit any more: the exit has nothing left to change.

| what was measured | was | became |
|---|---|---|
| the lower handle against the brim of the paper | 82 screen pixels past | 0 |
| the length of the bar of the right edge | 480 at a paper of 570 | 570 = 570 |
| the type while typing | 27 until the exit, 13 after | goes down along the way: 27 · 18 · 13 |
| the height at the exit from an edit | a jump | 524.8 → 525, that is, a rounding |
| the `w=` and the `h=` in the file after the typing | 240 × 240 | the same 240 × 240 |

The last row is no small thing: the `h=` is a lower boundary rather than a height, and
the growth off the text does not rewrite it. Only a handle of the size rewrites it.

Along with that the order in `endEdit` changed: first bring the showing back, then
measure. It was the reverse, and the measurement landed on the source — a node got its
size by the `**bold**` and showed "bold". While the layout did not go during an edit,
that diverged rarely; now it would be visible always. And the recounting goes now at any
exit from an edit rather than at a changed text only: an abandoned edit left a sheet
stretched under words that are no longer there — measured: an Escape after half a hundred
words typed left the paper at 285 instead of 240 and the type at 13 instead of 27.

### Step 14. The preview does not clip the "plus" — **done**

A remark off the live canvas: you hover over the "plus" — and the preview of the
neighbour that appears covers the very "plus" one is looking at and aiming for in that
second.

The cause is in two different measures added up in one place. The future sheet stands 24
WORLD pixels from the brim (`STICKY_GAP`), while the button hangs 16 SCREEN ones plus 4
world (`HANDLE_GAP`, `FOLD_OUT`): zoomed out the gap shrinks along with the canvas, the
button does not. Counting the right brim of the button, the covering begins at
`24z < 4z + 16 + 7`, that is, **at any zoom smaller than 1.15** — the ordinary unit is
inside.

Measured at half zoom (0.546): the sheet stands 13.1 screen pixels from the brim, the
button takes 11.2–25.2 — **under the sheet 12 of its 14 pixels, 2 are seen**. That is
what is visible in the screenshot: of the circle a sickle is left.

The press worked all the while — the preview has a `pointer-events: none`, and the hit
test returned the button even there where it is not seen. That is, the matter was only in
the picture, and it is mended by the order in the layer: the preview moved BEFORE the
handles (`prepend`), while everything else — the ghost, the line of the drop, the frame
of the cell — stayed after them.

| what was measured | was | became |
|---|---|---|
| the "plus" under the preview | 12 of 14 pixels | 0 (the circle is whole) |
| what is painted on top at the point of the overlap | `.mm-sheet` | `.mm-handle` |
| a hit by the mouse on the "plus" | worked | works |

### Step 15. The chrome goes after the beginning of an edit too — **done**

A remark off the live canvas, with a screenshot: a sheet is being edited, the paper
stands lower than the handles of its own corners, and the lower "plus" has gone inside
the sheet.

The cause is step 13's, only on the other side of it. The recounting there was hung on
the typing, while the height of a sheet changes before a single letter is typed: under
the cursor goes the source, where the markers of the markup and the empty lines between
the paragraphs are lines of their own, and the edit's `height: auto` lets the paper grow
at once. Everything around it is counted off the model, and the model keeps the showing's
height until the first letter — which may never be typed at all.

Measured on a sheet of 240 × 48 at a size of 18 and a zoom of 2, the text being the one
from the screenshot: the paper in the showing is 160 world pixels, in the edit 197, and
the handles stay at 160 — **74 screen pixels** of a lag, and the lower "plus", which
ought to hang 24 pixels below the brim, ends up 50 above it, that is inside the paper.
The first letter typed mended it, and that is exactly what hid the matter until now.

The mending is one line: at the end of `startEdit`, after the editing is switched on (the
styles go by the attribute `contenteditable`, and before it is set the paper is still
cropped), goes the same `view.relayout(false)` the typing does. The caret is not touched
by it: the redrawing of a node's text is skipped while the source under the cursor and
the text in the model are one and the same (`drawText` compares them by `data-src`) —
measured, the caret stays in the very word one clicked.

| what was measured | was | became |
|---|---|---|
| the lower handle against the brim of the paper, at the beginning of an edit | 74 screen pixels above | 0 |
| the lower "plus" | 50 pixels inside the sheet | 24 below the brim, as everywhere |
| the bar of the left edge | 160 at a paper of 197 | 197 = 197 |
| the caret after a click into the middle of a word | in the word | in the word |
| the height at the exit from the edit | 160 | the same 160 |

---

## What we are not taking

- **The author on a sheet** — we have no accounts, and there is nowhere to take a name
  from.
- **The comments, the mentions, the reactions** (`:marks`) — that is collaborative work,
  and it has been left out of the brackets in the project from the very beginning.
- **A 2d canvas for drawing the contents** — we have the DOM, and in the case of a
  sticky that is a direct benefit: the editing of the text, the wrapping of words and the
  markup inside a sheet are done by the browser itself. Their scheme of "we draw
  ourselves, we edit in the DOM" is what they arrived at from the canvas; of it we need
  only the second half, and it is there.
- **oklch in the palette** — beautiful and right, but our palette is in hex and the check
  of the contrast parses hex. Rewriting both for the sake of a hue is not worth it;
  keeping an equal lightness is possible by a fitting of the values too.
