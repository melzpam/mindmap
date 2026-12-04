# Five capabilities of the canvas: the plan

Five items out of [what is left to take](whimsical-gaps.md) — the minimap, ⌘K,
the geometry of the manual mode, the small things of a map and the bend points of
a link. This is not a list of wishes but a plan: what exactly we are making,
where it lands in the code already written, what decisions were taken and what
each of them was paid for with.

The main thing that unites them: **the format does not change in a single one of
them except the bend points**. The minimap, ⌘K, the grid, the alignment and the
folding of branches are a state of the view, whose place is next to the skin and
the theme; the alignment and the nudges write the same `%% pos` that dragging
with a mouse already writes. A new line in the file appears only at the bend
points, and that is the only place where the parsing will have to be widened.

## The summary

| | New code | Where | Into the file | The estimate |
|---|---|---|---|---|
| The minimap | `src/minimap.ts` plus a layer in `view.ts` | — | no | **done** |
| Fit the selected | `⇧F` in `app.ts` | — | no | **done** |
| ⌘K | `src/cmd.ts` plus taking the handlers out into functions | — | no | **done** |
| Equal intervals | a growth of `snap.ts` | `view.ts` | no | **done** |
| Alignment and distribution | `src/layout/arrange.ts` | `app.ts` | `%% pos` (already there) | **done** |
| The grid, nudging with the arrows, measuring | — | `app.ts`, `snap.ts` | `%% pos` (already there) | **done** |
| The small things of a map | functions in `app.ts`, three pure ones in `arrange.ts` | — | no | **done** |
| The bend points | a field `hand` at an edge, `%% bend` in `md.ts` | we do not touch `edges.ts` | **yes, a new line** | **done** |

---

## 1. The minimap

### What we are making

A rectangle of 180×120 in the lower right corner: a pale schematic of the whole
document and a frame of what is on the screen now. Dragging the frame is a pan, a
click is a jump with the camera. It is shown when the contents do not fit the
screen, and it is not shown on a phone.

### Where it lands

The camera is `cam = {x, y, z}` ([view.ts:62](../src/view.ts:62)) and one
`transform` on the world ([view.ts:736](../src/view.ts:736)). The visible piece of
the world is counted out of it with no geometry at all:

```
vx = -cam.x / cam.z        vw = hostW / cam.z
vy = -cam.y / cam.z        vh = hostH / cam.z
```

The bounds of the contents are already counted by `contentBounds()`
([view.ts:669](../src/view.ts:669)), and `zoomToFit(padding, only?)`
([view.ts:686](../src/view.ts:686)) can already fit a rectangle that is passed
to it — the item "fit the selected" stands on that same one.

There is a ready hook too: `onCamera` is called in `paintOnce` when the camera
has moved ([view.ts:744](../src/view.ts:744)). Right now the slot is single and
taken — `app.ts` hangs `refreshCtx` on it ([app.ts:1913](../src/app.ts:1913)). So
either the hooks become a list (like `addViewportListener` at Whimsical) or the
minimap lives inside `view` and is called from `paintOnce` directly. I take the
second: the minimap is a part of the view rather than of the application, and
that way it does not depend on who else is subscribed.

The arithmetic I take out into `src/minimap.ts` as two pure functions:

```ts
fit(content: Rect, box: Size): { k: number; ox: number; oy: number }
rectOf(cam: Camera, host: Size, t: Transform): Rect
```

That is the same device as with the gestures: [gesture.ts](../src/gesture.ts) is
57 lines of arithmetic with no DOM, and a pinch is checked by four numbers before
and four after. The minimap is checked the same way.

### The decisions

**What we draw.** A node is not an element of the DOM: on a map of 3,900 nodes
that is 3,900 elements for the sake of a picture of 180×120. We draw one `<path>`
per block, glued out of `M x y h w v h` — one element per block, rebuilt only at a
rebuild of the document rather than at a movement of the camera. Above a
threshold (I take 800 nodes) we switch to the rectangles of the blocks: at such a
density the separate nodes merge into a mush anyway, and it is more honest to
show the structure of the document than rubbish.

**What is counted on every frame.** Only the frame: one line of `transform`. That
keeps the promise "a pan costs 0.1 ms" — otherwise the minimap will eat exactly
the budget that was fought for. The size of the canvas we cache and renew by
`resize`: a `getBoundingClientRect()` on every frame is a forced layout.

**When to show it.** Three states, like `minimap-setting` at theirs: `auto` (the
default — when the contents are wider or higher than the screen), `on`, `off`. The
key `mm-minimap` next to `mm-grow`, `mm-lines`, `mm-skin`, `mm-theme`. On a narrow
screen we do not show it at all: every pixel is dear there, and a pan with a
finger is cheap anyway.

**The colours.** Not a single new hex: the backing is `paper-2`, the schematic
`muted`, the frame `ink`. The contrast contract reads `style.css`, and a new role
would demand a threshold; the existing roles have passed it already. The
schematic on the minimap is decorative (the meaning is carried by the frame), and
in the contract that is exactly the case the caveat about decorative lines was
written for.

**What we are not making.** A zoom by the edge of the frame. Whimsical has none
either, and a size handle on a rectangle of 180×120 is missed by a finger.

### The tests

`fit` and `rectOf` by numbers: the contents wider than the screen and narrower,
an empty document, the zoom at its stop (`0.08` and `4`), the frame larger than
the minimap (fitted, not sticking out). Invariants rather than snapshots: the
centre of the screen maps into the centre of the frame, and the point that was
clicked ends up in the centre of the canvas after the jump.

### The estimate

A pure module with tests is an hour, the layer and the input an hour and a half,
the setting of the showing half an hour. **Three hours.**

Separately and at once: **fit the selected**. `⇧F` is the united rectangle of the
selected nodes, and at an empty selection the block under the centre of the
screen; `F` fits everything as before. Five lines in `app.ts` on top of the ready
parameter `only`. **15 minutes.**

### How it came out

Done; three differences from what was intended, all small.

**The little window drove off into the lower left corner.** The lower right one is
taken by the hint about the keys, and the minimap would have lain right on it.

**A `ResizeObserver` on the canvas appeared.** The size of the canvas is needed by
the frame on every frame of the camera, and a `getBoundingClientRect` on a frame is
a forced layout; now the size is cached and renewed at a change rather than at a
request.

**`contentBounds` moved over to a `union` out of the new module.** The bounds of
the contents used to be counted in two places by an identical loop; now in one,
and that same `union` fits the selected.

---

## 2. ⌘K

### What we are making

One field on ⌘K: commands, documents and nodes in one list with groups. An empty
field shows the latest commands. On a phone there is a button in the top panel,
and there it is the main entrance, because there are no keys.

### Where it lands

Right now the commands live in three different places, and functions out of them
are only a part:

* the top panel — 14 actions through `data-a`, the handler parses the attribute
  ([app.ts:2074](../src/app.ts:2074)). Half of them already call functions
  (`open`, `save`, `undo`, `redo`, `exportImage`, `library.toggle`), half are
  written right in an `else if` branch — `skin`, `theme`, `fit`, `newflow`,
  `sides`, `close`;
* the panel of a node — `data-act`, `data-mark`, `data-shape`, `data-dir`,
  `data-color`, `data-tag`, `data-score`, `data-grow`, `data-lines`, and the
  markup is assembled in `refreshCtx` ([app.ts:1709](../src/app.ts:1709));
* the keyboard — a flat chain of `if` with a guard of `busyTyping()`
  ([app.ts:1576](../src/app.ts:1576)).

### The decisions

**The main decision is a registry rather than a second interface.** If ⌘K starts
parsing `data-` attributes itself or duplicating the handlers, it will diverge
from the panel on the very first day. So a new `src/cmd.ts`:

```ts
interface Cmd {
  id: string
  title: string
  keys?: string          // how to show the shortcut in the list
  when?: () => boolean   // when the command is applicable
  run: () => void
}
```

and a rule: **a command gets into ⌘K only after its logic has become a named
function**. That is the main work — to take a dozen branches out of the `else if`
and as many actions of the panel of a node; the list itself on top of them is
written quickly. The side benefit is the same as at the extracted parsing of a
gesture: the logic of a command can be checked by a test without touching the DOM.

**What we search.** Three sources, like their three routes: the commands, the
documents (`store.list()`), the nodes of the present document — the last through
the ready `runFind` ([app.ts:1511](../src/app.ts:1511)). Groups with headings,
eight in each. No prefixes of the sort of `>` and `@`: that is a language one has
to learn, while a list with headings is understood at once.

**How we search.** The case of the letters through `toLowerCase()`. The scoring of
a match is simple: the beginning of a word is dearer than the middle, a match at
the beginning of the string is dearer than a match in the tail. Subsequences
("ns" → "New schematic") are tempting, but on short words they give rubbish;
instead of them a command has a field of synonyms, where `png`, `svg`, `md` lie —
what people type as the extension.

**The recent ones.** Five latest `id`s in `mm-cmd-recent`. It is they that make
⌘K quick: in half the cases the command one needs is at the top already, and
there is nothing to type.

**The colours and the shapes are not in the list.** Seven shapes will get in
("Shape: a rhombus" is exactly what is searched for), sixteen colours will not: a
palette is chosen with the eyes rather than by a name, and in a list it would turn
into noise.

**The trap we have been burnt on already.** `busyTyping()` must know about the
field of ⌘K the way it knows about `findInput`, otherwise a letter typed into it
will drive off into the canvas as a shortcut. That is the same bug that was
caught at the search.

### The tests

The selection and the order on the pure function `rank(cmds, query)`: an empty
query gives the recent ones, a query by the beginning of a word raises a command
above a match in the middle, an inapplicable command (`when → false`) is not
shown, a synonym finds the command.

### The estimate

Taking the handlers out into functions is three or four hours, the list with the
groups and the keyboard three, the recent ones and the button for a phone an hour.
**A day.**

---

## 3. The grid, the alignment, the intervals, the measuring

### What we are making

Five parts, and all of them only in the manual mode of a diagram, which a block
goes into after the first drag with a mouse: snapping to the grid, nudging with
the arrows, the alignment and the distribution of the selected, the hint of equal
intervals, the measuring of distances.

### Where it lands

The snapping is there already: [snap.ts](../src/layout/snap.ts) is six lines per
rectangle, the tolerance `SNAP_PX = 7` pixels of the screen
([app.ts:596](../src/app.ts:596)), divided by the zoom at the call
([app.ts:1102](../src/app.ts:1102)), and the candidates are all the nodes of the
block ([app.ts:1025](../src/app.ts:1025)).

A grid of dots is there already too — and that is an important detail: it is drawn
as the background of the canvas with a step of **26 pixels of the world**,
multiplied by the zoom ([view.ts:739](../src/view.ts:739)). So it has to snap to
exactly that step: a grid that is snapped to not where the dots are visible is
worse than no grid at all.

Manual coordinates can already reach the file: `%% pos name x y`
([md.ts:578](../src/md.ts:578)), the parsing at [md.ts:188](../src/md.ts:188), the
mark of the manual mode is `pos.size > 0` ([md.ts:304](../src/md.ts:304)).

### The decisions

**a) Snapping to the grid comes second.** First we look for the line of a
neighbour, and only if it is not within the tolerance do we pull to the grid.
Otherwise two snappings pull the node each to its own, and it ends up at half a
step. The tolerance for the grid is smaller than the object one — four pixels
against seven: the dots stand often, and a large tolerance makes absolutely
everything magnetic. Two flags, `mm-snap-obj` (on by default) and `mm-snap-grid`
(off by default) — exactly like their three toggles. The grid is off by default
because a diagram arrives from the automatic layout, where the coordinates are not
multiples of the grid, and a grid switched on would shift everything at the first
touch.

**b) Nudging with the arrows.** Our arrows are taken by the navigation over the
tree and will stay taken: a map is the main mode, and the navigation in it is more
important. The nudge is hung on <kbd>⌥</kbd>+an arrow (one pixel) and
<kbd>⌥⇧</kbd>+an arrow (a step of the grid, 26). <kbd>⌘</kbd>+an arrow we do not
take: it is intercepted by the browser and the system. A nudge in an automatic
block moves it into the manual mode — the same rule as at the first drag with a
mouse, otherwise there would be an action that quietly does not work.

**c) The alignment and the distribution as pure functions.**
`src/layout/arrange.ts`:

```ts
align(rects: Rect[], edge: 'l'|'r'|'t'|'b'|'cx'|'cy'): Pt[]   // the offsets
distribute(rects: Rect[], axis: 'x'|'y'): Pt[]
distributeGrid(rects: Rect[], cols: number): Pt[]
```

The distribution levels **the gaps between the bounds** rather than the centres,
and keeps the outermost in place — that is what is expected of it. The functions
return offsets rather than moving the nodes: they are applied by `app.ts` inside
`mutate`, so that the whole group lands in one step of the history. That is a rule
already established: the panel applies an action to the whole selection in one
step, otherwise an undo takes a group action apart piece by piece.

**Where the buttons are.** The panel of a node is dense as it is, and nine new
icons (six alignments, three distributions) would overflow it. So they appear in
the panel only when two or more nodes of one diagram are selected — at theirs that
is `identical-contexts-selected?`, and the logic is the same: with a selection of
five nodes a person came for geometry rather than for italics. Plus rows in ⌘K.

**d) Equal intervals.** The algorithm is in that same `snap.ts`, because the hint
must not war with the alignment: the alignment is counted first, and the intervals
are applied only along the axis where the alignment found nothing.

It is counted like this: we take the rectangles that overlap with the one being
dragged along the other axis (that is, stand in the same row with it), sort them,
measure the gap to the nearest on the left and on the right; if they differ by
less than the tolerance, we pull it so that they become equal, and draw both gaps.
At Whimsical that is `spacing-candidate-objects`, and their typed error was found
in that very place — so at theirs too it is the most capricious part.

**e) The measuring.** <kbd>⌥</kbd> with a selected node shows the distances to the
nearest neighbours on four sides. There is nothing new to draw it with: the layer
of decorations can already do `hline`, `vline` and `text`
([types.ts:125](../src/types.ts:125), the drawing at
[view.ts:560](../src/view.ts:560)). That is, the measuring is decorations rather
than a new layer.

**Captions at the guides.** A `Guide` has no caption right now. The intervals need
a caption, so an optional `label` is added to it, and `setGuides`
([view.ts:625](../src/view.ts:625)) draws a `<text>` for it — with the same reuse
of the elements as is already done for the lines: during a drag that is a hot path.

### The tests

Everything listed is pure functions on numbers, as the earlier layouts were:
invariants rather than snapshots of coordinates. The alignment by the left edge —
everybody has an identical `x`; the distribution — equal gaps and immovable
outermost ones; the grid — the coordinate is a multiple of 26; the intervals — the
pair found gives equal gaps, and a node with no neighbours in its row gives no hint
at all. Plus a regression on what all this is for: snapping to the grid does not
cancel snapping to a neighbour.

### The estimate

The intervals with tests are half a day, the alignment and the distribution half a
day, the grid and the nudging with the arrows two or three hours, the measuring two
hours. **A day and a bit**, and it divides into four independent pieces.

### How it came out with the intervals

Done: eight tests, both cases (between the neighbours and the picking up of a
step), a marker with the number. Two differences and two findings.

**The marker goes not through the middle of the node but under it.** Through the
middle it lies right on the link: in a diagram from left to right the line comes
out of the middle of the face and passes exactly where the bar would be. The offset
from the edge is one of the screen, so it is counted in the view rather than in the
layout.

**Nobody had ever seen the guides.** The layer of the edges is shifted by
`PAD = 2000`, and `edgeLayer` and `decoLayer` get the reverse `translate`, while
`guideLayer` does not: the lines of the alignment were drawn two thousand pixels
away from the diagram, that is, off the screen. The snapping worked at that, so the
loss was visible only by the fact that no explanation appeared. One line in
`resizeEdgeSurface`.

**A drag in a diagram already manual took the node off by the offset of the
block.** In the file the coordinates live in a system of their own, a block is
normalised by its minimum at the layout, and that offset changes with the height of
the diagrams above. The node being dragged was written the coordinate of the canvas
and the rest were not, and the node jumped away. Now before a drag all the nodes of
the block are converted into one system — the same line was already done by the
passage from the automatic layout into the manual one; all that was missing was
doing it always.

### How it came out with the alignment

Six alignments and two layouts with equal gaps, ten tests, and
`src/layout/arrange.ts` gives out offsets — the nodes are moved by `app.ts` in one
step of the history, like everything the panel applies to a selection.

**The buttons appear by the size of the selection** rather than going dim: the
alignments from two nodes, the layouts from three. A disabled button takes the same
place and demands an explanation of why it is grey; its absence explains itself.

**The common bounds moved over into `src/rect.ts`.** Three count them — the
minimap, "fit the selected" and the alignment — and to keep it in the module of the
minimap would mean that the layout depends on the view.

**`toManual` became a common one.** Moving a diagram into the manual mode with a
recount of all the nodes into the coordinates of the canvas is needed both by a drag
with a mouse and by the alignment: it is the same operation, and now it is one.

**There is no distribution by a grid.** Whimsical has `Distribute grid`, but laying
nodes out by a grid is something our "Auto" button can do — and can do better,
because it knows the links rather than only the bounds.

### How it came out with the grid, the nudging and the measuring

Ten tests, everything by the plan, but with three corrections — and one of them
saved the whole undertaking.

**The dots did not stand where the grid was.** The plan demanded snapping to
exactly the step of the drawn dots. It turned out that a dot is drawn in the middle
of its cell: a `radial-gradient` with no explicit position puts it in the centre,
and the background is shifted by the camera — so the dots fell at 13, 39, 65, and
snapping to a step of 26 would land exactly between them. It is cured by a half
step in `background-position` ([view.ts](../src/view.ts)), after which the dot with
the coordinate 0 stands at the beginning of the world, and the edge of a snapped
node lands on a dot with an error of half a thousandth of a pixel. The step itself
moved into `export const GRID` — the snapping takes it from the same place the
background is drawn from, and there is nowhere left for them to diverge.

**⌥ turned out to be not one key but a modifier of precision.** In the plan it was
only the measuring. But the snapping had no cancellation: it became impossible to
put a node a touch off the even, and that is exactly what one goes into a diagram
by hand for. So ⌥ during a drag takes the snapping off entirely, ⌥+an arrow moves by
a pixel, ⌥⇧+an arrow by a step of the grid, and a plain ⌥ shows the distances. One
key, one promise: "precisely".

**The measuring needed nothing new.** The plan allotted it the decorations of a
block, but the decorations are reassembled by the layout, and the measuring would
have flown off with it. The markers of a gap are there already at the equal
intervals — the measuring turned out to be those same markers, only the reason to
show them became a key rather than a drag. `measure` landed in `snap.ts` next to
`spacing` and shared the search for neighbours in a row with it.

**A series of presses is one step of the history.** By a key of merging, the same
mechanism that keeps an undo from taking a typed word apart letter by letter. A
pause of more than a second begins a new step.

**The toggles of the panel started showing their state.** A button that switches
something on and reports nothing about it makes one check a guess by deed; the
minimap got that too along the way.

---

## 4. The small things of a map

Six of them, each on its own; the order among them does not matter.

**Insert a parent.** Whimsical has `add-parent-node`, we do not. In markdown that
is a push-in: a node and its subtree go a level deeper, and a new one takes the
place freed up. The code is next to `addTreeNode`
([app.ts:159](../src/app.ts:159)): create the node, insert it into the `children`
of the parent in the place of the present one, re-hang the present one into the
children of the new one, reconnect two edges. The key is <kbd>⌥Enter</kbd> — as at
theirs. The edge case is a node of the top level: the parent above it becomes a new
item of the top level, and that is lawful, we can have several of them in a block.
**40 minutes.**

**Fold everything, a level, the sisters.** The state is there already —
`n.collapsed` ([app.ts:469](../src/app.ts:469)), and it is a state of the view at
that, not written into the file. Four commands are added: fold everything, unfold
everything, fold down to the level of the selected, fold the sisters (that is a
focus on the present branch — the most useful of the four). The sisters on
<kbd>⇧Space</kbd>, the rest through ⌘K. **40 minutes.**

**Remove the emptiness.** In the automatic layout there is no point — it rebuilds
itself. In the manual one a hole is left after a node is deleted. A pure function in
that same `arrange.ts`: lay the nodes out into layers along the direction of the
flow, throw out the empty layers, shift the rest by the difference up to the
standard gap (90, it is set in `flowOffset` already,
[app.ts:185](../src/app.ts:185)). The tests: there are no overlaps, the order is
kept. **1.5 hours.**

**A link to a node.** Here the one honest decision is not obvious, so in detail.
There is nowhere to copy the `#anchor` of a node of a map to: in markdown an item of
a list has no anchor, and such a link would die in GitHub and Obsidian. So
<kbd>⌘L</kbd> copies a link **to the block** —
`[The algorithm of publication](#the-algorithm-of-publication)`, which is an
ordinary anchor of a heading, and it works everywhere. Inside the application
`#the-algorithm-of-publication--check` is additionally understood: the block plus
the name of a node. That is, a link to a node works at ours and degrades gently
into the block in somebody else's reader — that is the same boundary as with
`%% pos`, which for mermaid is simply a comment. The way back is a passage by an
internal link in the text of a node: the markup already draws them
([inline.ts](../src/inline.ts)); what is missing is the handler that will find the
target, select it and bring the camera up through the ready `reveal`
([view.ts:649](../src/view.ts:649)). **An hour.**

**A vibration at a snap.** At theirs it is a tap on the trackpad in the desktop
application; in a browser there is none of that, but on a phone there is
`navigator.vibrate(8)` — and a finger is exactly less precise than a mouse. To
twitch on the front rather than on every frame: the vibration switches on at the
moment the snapping appeared, otherwise the phone will hum the whole drag. The key
`mm-haptics`, on by default for a coarse pointer. On iOS `navigator.vibrate` is not
supported — there it simply does nothing, and there is no need to promise otherwise.
**20 minutes.**

**A passage to the nearest node.** In a map the arrows walk the tree and that is
right. In a diagram there is no tree, and the arrows are useless there right now:
what is needed is a passage to the nearest node in the direction of the arrow — a
search in a cone, a pure function, tested on numbers. **40 minutes.**

In all for the section: **half a day**, six independent pieces.

### How it came out

All six are done, and all exactly as intended. What got more precise along the way:

**Insert a parent.** Reconnecting the edges by hand was not needed: `rebuildTree`
gathers them out of the tree itself, so it is enough to rearrange the `children`
and the `parent`. A parent cannot be inserted for the root — it comes from the
heading of the block rather than from the list; at the rest it works, including the
top level.

**The foldings.** Four commands and the first real `when`s in the registry: in a
diagram there is nothing to fold, and there they simply are not. "Fold the sisters"
touches only those sisters that have children — folding a leaf is senseless.

**The nearest node.** A cone of forty-five degrees, and a deviation sideways is
twice as dear as a movement forward. Without that weight "to the right" kept taking
one off diagonally past the one straight on the right; with it there are five tests
on numbers.

**Remove the emptiness.** A layer is the nodes that intersect along the axis of the
flow: they move together, otherwise what the person has already built up would fall
apart. The first layer stays in place — a diagram must not drive off whole. A
separate test on the fact that the tidying creates no overlaps: it cannot, since the
layers part only along the axis and inside a layer everybody travels the same.

**The link.** The decision out of the plan was confirmed in practice: `⌘L` copies
the anchor of the heading, and `#anchor--the-name-of-a-node` is understood inside.
A node is looked for both by key and by text — not everybody in the file has a key.

**The response.** The row in the "View" menu is shown only with a finger: with a
mouse it would promise what will not be.

---

## 5. The bend points of a link

### What we are making

A selected link gets handles: drag the middle of a segment to add a point, a point
to move it, a double click to remove it. The route is saved into the file and
outlives a reload.

### Where it lands

The most pleasant thing: **there is no need to change the geometry at all.**
`flowGeom` ([edges.ts:459](../src/layout/edges.ts:459)) already builds a route
through `e.bend` as through intermediate points, chooses the faces of the exit and
the entrance by the first and the last of them, and `chain`
([edges.ts:274](../src/layout/edges.ts:274)) smoothly stretches a curve through all
the points. The `pts` are counted there too, which the breaks at the crossings and
the hitting with a cursor work by — all that will start working by itself.

Right now `bend` is filled by the layout: the layered algorithm puts the centres of
the fictitious nodes there ([layered.ts:358](../src/layout/layered.ts:358)). And in
the manual mode — the very one where a person needs a route of their own — `bend` is
**cleared** every time ([layered.ts:329](../src/layout/layered.ts:329)).

### The decisions

**Whose points these are.** The manual points live in a field of their own,
`e.hand?: Pt[]`, and the manual mode does `e.bend = e.hand` instead of a clearing.
That way the automatic chain through the fictitious nodes and the manual route do
not war over one field, and it is visible which of the two is in force now.

**The trap that will certainly happen here.** A block is shifted on the canvas, and
`view` adds its offset right to the points of `bend`
([view.ts:450](../src/view.ts:450)). If `bend` points at the same objects as `hand`,
the offset will be added to the manual points at every rebuild, and the route will
drive off. So a copy: `e.bend = e.hand.map((p) => ({ ...p }))`. That same thing
determines which system of coordinates the numbers are kept in: the same as the `mx`
and `my` of the nodes, that is, before the offset of the block — exactly like
`%% pos`.

**How we draw.** We leave the curve a curve. The temptation is great: a person
setting out points often wants a broken line, and at Whimsical a link has three
forms (`curvy · angular · straight`). But a broken line for a link of a diagram is a
new setting **per link**, which has nowhere to live in mermaid, that is, one more
`%%` line. So version one: smoothly through the points — it feels like the bend of a
wire anyway and matches what the project looks like. A broken line is a separate
conversation together with its price.

**What we write into the file.** Next to `%% pos`:

```
%% bend check publish 320 180 320 260
```

The name of the source, the name of the target, then the pairs of coordinates,
rounded to whole ones — as at `%% pos`. For several links between one pair of nodes
an ordinal number is needed (`%% bend a b #2 …`): on a repeated pair we have been
burnt once already by a collision of uids, and here is the same trap. The parsing is
next to `POS` ([md.ts:188](../src/md.ts:188)), the writing next to the writing of
the positions ([md.ts:575](../src/md.ts:575)), under the same `if (b.manual)`.

**The snapping of the handles.** The same `snap()`, only with a rectangle of zero
size: a point snaps to the edges and the centres of the nodes and to the grid. The
six lines per rectangle work for a point too — no separate code is needed.

**The return to the automatic layout.** The "Auto" button in the panel of a node
resets the manual coordinates; it is obliged to reset the manual routes together
with them — otherwise there will be points left from a diagram that no longer
exists.

**What we are not making.** The points are not tied to the ends of a link: at a drag
of a node the route stays in place, and it is for the person to correct it. A tie
(a fraction along the straight line between the ends plus a drift across) deforms
more honestly, but then the numbers in the file stop being pixels and being read by
eye. In the manual mode the nodes are rarely moved after the routing — I take the
pixels, and leave the tie for the case where this starts to annoy.

### The tests

The main one is reversibility, as with the whole format: parsing → writing →
parsing, and the parsed tree is compared rather than only the text. Separately: a
link with no points writes no `%% bend`; two links between one pair of nodes do not
confuse their routes; "Auto" removes both the positions and the routes; a point
snapped to the centre of a node gives the same coordinate as the centre.

### The estimate

The handles, the dragging, the snapping are three or four hours; the field, the
writing, the parsing, the tests three; the deletion of points and the polishing an
hour. **A day.**

### How it came out

Done, and the promise "there is no need to change the geometry" came true:
`flowGeom` took the manual points as its own, `chain` stretched a curve through
them, and the breaks at the crossings and the hitting with a cursor started working
by themselves. One addition was needed out of `edges.ts` — `mids`, the middles of
the stretches of the curve: the handles of "add a point" are obliged to lie **on the
line**, and at a bowed span the middle of the chord is noticeably off to the side.
They are counted out of the same `segs` as the line itself, by the point
`at(seg, 0.5)` — there was no need to guess by the frequency of the sampling.

**The trap with the copy turned out to be exactly where it was expected.** The view
adds the offset of the block right to `bend`; had the layout given out the same
objects that lie in `hand`, the route would drive off with every rebuild. A copy and
a separate test that mutates `bend` and checks that `hand` is intact.

**But there was a second one too, unnoticed in the plan.** `toManual` reassembles
`mx`/`my` out of the present coordinates of the world at every gesture — a block is
based by its upper left corner, and the corner drives off the moment the outermost
node shifts. The routes live in the same system and are obliged to be reassembled
together with the nodes, otherwise at the next gesture a point is counted from the
old corner. One line in `toManual`, without which a route would slide at every drag
of a neighbouring node.

**The bounds of a block.** A point can be taken beyond the nodes, and then it is a
part of the diagram: do not include it in the bounds and "fit everything" will cut
off the link's own route. The test compares the width of a block with a bend and
without.

**Bending is possible only in a manual layout**, and the first drag moves it into
one — exactly like a drag of a node. At the passage the present route of the link
becomes manual whole: in an automatic diagram a link could go round the layers, and
to zero out that detour for the sake of one new point would mean breaking the line
for no reason.

**Along the way a breakage older than this work was found.** The manual layout did
not reach the store at all: a drag of a node edits the document directly, bypassing
`mutate`, while the writing into the library hung only on `mutate`. One dragged a
node, reloaded — and the diagram was laid out by the algorithm again. For the bend
points that was fatal ("the route outlives a reload" is half the meaning of the
item), so the tail of such gestures was taken out into `afterDrag`, and `touch` is
there too. It fixes the dragging of nodes and of gantt bars along the way.

Nineteen new tests: the reversibility of the format, the number for the second link
of a pair, an odd tail of coordinates, a copy instead of the same points, the
bounds, the snapping of a point to the centre and the edge of a node and to the
grid, the handles on a curve and their number by the number of spans.

---

## The order of the work

1. **Fit the selected** (15 minutes) — it is almost written already, and further on
   the minimap uses the same counting of bounds.
2. **The minimap** — a pure module, a layer, the setting of the showing.
3. **The geometry of the manual mode** — in four independent pieces, beginning with
   the intervals: they give the most for the same fuss with the candidates.
4. **The small things of a map** — six pieces, good for any gap between the large
   ones.
5. **The bend points** — last of this five: the only ones that touch the format, and
   it is worth touching it once the manual mode is lived in with the grid and the
   alignment.
6. **⌘K** — once there are more commands than there are now: half the work in it is
   taking the handlers out into functions, and the later it is, the more of them
   will have gathered.

## What this was paid for with

Three expenses that are visible in advance.

**The size.** Right now the page is 44 KB gzip. The five add approximately: the
minimap ~1.5 KB, ⌘K ~3 KB, the geometry ~2.5 KB, the small things ~1.5 KB, the bends
~2 KB. About 10 KB, that is, up to 55 KB — still an order of magnitude less than any
canvas SDK (tldraw is 1.06 MB gzip), but the threshold is worth keeping in mind: half
the charm of the project is in that figure.

**The state of the view.** To `mm-grow`, `mm-lines`, `mm-skin`, `mm-theme`,
`mm-lib-open`, `mm-hint` were added `mm-minimap` and `mm-grid`, and further on
`mm-haptics` and `mm-cmd-recent` will be added. A toggle of the object snapping did
not come out at all: it is cancelled by ⌥ for the duration of a gesture, and a
permanent setting for that is not needed. Nine keys are no longer a scattering but
settings: it is time to hand them to `store` as one object, before there are fifteen
of them.

**The manual mode.** Four of the five items work precisely in it, and that is a
deliberate lean: the automatic layout is tidy by itself, while everything a person
moves by hand needs props. There is one risk here and it is known: the more
comfortable the manual mode, the more often one goes into it — and in the manual mode
a diagram stops rebuilding itself under an edit of the text. The "Auto" button must
stay in sight, and not one of the new capabilities must move a block into the manual
mode quietly.
