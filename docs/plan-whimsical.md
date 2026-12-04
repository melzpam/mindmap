# Five things after Whimsical: the project — DONE

> **All five are closed**, in the order 1 → 2 → 5 → 4 → 3: the bar at the bottom,
> the file at the top left, a picture as an object, the source on the left with
> the caret following a press, and a link between any two objects. Each step
> carries a **Done.** of its own below, with the numbers it was checked by. Two
> of them widened the format and nothing else in it moved: `kind=image` beside
> `kind=sticky`, and `kind=links` as a block of its own.

> The request: a bar at the bottom like Whimsical's, with the same icons — work
> out from the code how it is made; the hamburger opens the store of files at
> once, and beside it the path and the file's name with a menu, as it is done
> there; study the connector in their code, describe it as a product and repeat
> it whole — the same icon, the same power, any object to any object, stickies
> and children included; a panel on the left with the `.md` that is being
> edited, and a press on an object takes the caret to that object's lines in the
> file; a picture dragged onto the canvas becomes an object one can work with.

Five requests, but not five of a kind. Two of them are **chrome**: the bar at
the bottom and the file at the top left add no capability to the document, they
put what the product already does within reach of a press. Two are **a new
object**: a link that joins anything to anything, and a picture. And one is **a
tie**: the source beside the canvas, where a press on the canvas moves the
caret in the text.

In one phrase the product sounds like this: **the canvas gets its frame, the
document gets two more kinds of thing in it, and the file gets a cursor.**

As in [plan-sticky.md](plan-sticky.md) and
[plan-sticky-md.md](plan-sticky-md.md), this is no list of wishes: first the
measured "what there is", then what Whimsical does, then the decision, then
what it is paid for with.

## The summary

| | What it is | Into the file | The code | The estimate |
|---|---|---|---|---|
| 1. The bar at the bottom | undo, redo, the steps back, the zoom with its menu, fit, the help | — | `app.ts`, `style.css` | 1 day |
| 2. The file at the top left | the hamburger opens the panel; the path, the name, the menu, a star | — (one key in `mm-lib`) | `app.ts`, `library.ts`, `store.ts` | 1 day |
| 3. A link between any two objects | drag from an edge to anything, across blocks, with a label | **yes: a block of links** | `md.ts`, `types.ts`, a new `layout/links.ts`, `view.ts`, `app.ts` | 3 days |
| 4. The source on the left, the caret follows | the panel changes sides; a press on an object → the caret on its lines | — (a line number per node, in memory) | `md.ts`, `app.ts`, `style.css` | 1.5 days |
| 5. A picture as an object | a drop makes a block; it is moved, resized, deleted, exported | **yes: `kind=image`** | `app.ts`, `md.ts`, `inline.ts`, `style.css` | 2 days |

**Eight and a half days in all**, and the two columns in the middle say where
the weight is. Only the third and the fifth step touch the format, and only the
third adds a kind of block to it; everything else lies on what the document can
do already.

---

## What there is already

Measured by the code and on the live canvas, not by memory. The window is
1024 × 768, the skin dark, the example document open.

**The top panel is one array.** `BAR` in [app.ts](../src/app.ts) — `docs`, a
separator, `file`, `undo`, `redo`, `view`, `md`, `cmdk` — and the drawing is six
lines below it. The class is `.bar`, and `.bar.top` is its only user: a second
bar costs a class, an array and a place in the styles. Measured: 687 × 41 at
(12, 12).

**There is no zoom in the interface at all.** Not a button, not a per-cent
readout: `document.querySelector('[data-cmd="zoom-in"]')` finds nothing. The
camera is moved by `⌘`+wheel and by `F` ("Fit everything"), and
`view.zoomAt` clamps the scale to 0.08–4. `view.cam` is `{x, y, z}`, and the
frame loop already knows when the camera is dirty.

**The lower right corner is taken by the hint, permanently.** `.hint` is
290 × 349 at (722, 407) — 45% of the window's height, a block of key hints that
is never folded on a desktop (on a phone a tap removes it for good). The lower
left corner belongs to the minimap, and the styles say so out loud: "the window
lies in the canvas's lower left corner: the lower right already houses the
hint". While the content fits the screen the minimap is `display: none` — and
that is why the lower edge looks free, though it is not.

**The steps back exist and are kept.** `History` in
[history.ts](../src/history.ts) holds up to 120 steps, and a step is the whole
`serializeDoc` of the document — a markdown snapshot. So a list of steps to jump
back to needs no new storage: it is in memory already.

**The hamburger opens a menu, not the store.** `docs` runs `docsMenu`: up to
eight recent documents, then "New document" and "The documents panel". The
panel itself is `lib` (`⌘B`), 240 pixels on the left, documents grouped by
project, renaming in the row, a `⋯` menu per row. `DocMeta` is
`{id, title, project, updated}` — there is no favourite in it.

**A link can be drawn, but only inside one diagram.** The `maybeLink` → `link`
drag starts on a node's circle, and three lines in it decide everything: if the
block is not a `flow`, the drag is dropped — "in a map the structure is set by
the tree, by a sheet the board is flat". An `Edge` holds `from` and `to` as
`Node` objects and lives in `Block.edges`; blocks know nothing of each other.

**But the document can already address any node.** Every node has a stable
`uid` — `b0/1/0` for a path in a map, `b1:check` for a name in a diagram — and
`findAnchor(doc, '#block--node')` resolves a block by the slug of its heading
and a node by its key or the slug of its text ([md.ts](../src/md.ts)). `⌘L`
copies exactly such a link. The addressing for step 3 is in place; what is
missing is a place to write the links down.

**A node does not know its line in the file.** A block does: `srcStart`,
`srcEnd`, `srcTitle`, and `srcLines`/`srcCanon` for an untouched block. A node
has `uid`, `key`, `text` — and nothing about the source. That single gap is the
whole of step 4's work.

**A picture in a sticky already shows.** `inline.ts` turns `![alt](url)` into
`<img class="mm-img">`, and lets through an `<img>` tag for the sake of its
`width` and `height` — "the only HTML we let through". Measured on the live
canvas, three sheets 240 wide:

| The body of the sheet | The paper | The picture |
|---|---|---|
| `![red](data:image/png;base64,…)` | 240 × 146 | **none: the markdown shows as text** |
| `<img src="…" width="200" height="120">` | 240 × 153 | 172 × 103, right at once |
| `<img src="…">`, no attributes | 240 × 33 | 182 × 17, the broken-image box |

Two things follow. First: **`data:` does not pass** — `safeHref` allows only
`https?:`, `mailto:`, `/` and `#`, so a dropped file has nowhere to go. Second:
**sizes written into the file need no waiting** — with `width`/`height` the box
is right on the first frame, and nothing has to listen for the load. (The
export has met `data:` before: `inlineImages` in [export.ts](../src/export.ts)
turns external pictures into `data:` so the PNG does not come out empty.)

**A drop on the canvas is already intercepted.** `dragover` and `drop` on the
canvas exist for step 3 of the sticky project: an `.md`, an `.opml` or an `.mm`
becomes a window sheet in the place of the drop, and anything else is answered
with "A sheet is made out of a .md, an .opml or a .mm". A picture plugs into
that refusal.

**The panels already move the canvas.** `.mm-host` is
`left: var(--lib); right: var(--pane)`, the library is 240 pixels, the source
panel 260–900 with a grip. The bar's and the hint's widths already subtract
both. So changing the source panel's side is arithmetic, not surgery.

**The project has already refused a rail of tools.** The head of
[rail.ts](../src/rail.ts) says why: "in Whimsical an object is created with the
mouse, you pick a tool and poke, while for us a node is a line of the file and
is born out of structure". What was given up was modes, not the place. Step 3
has to answer this, and it does — below.

---

## What Whimsical does

Taken from their own code, by the method of [whimsical-gaps.md](whimsical-gaps.md):
`GET /dashboard` gives the shell, the shell names one bundle
(`app.main-…js`, 5.5 MB, fetched on 2026-12-04), and the bundle is
ClojureScript with its interface strings left in it. What is below are their
strings, not a guess from a screenshot.

**The bar at the bottom.** The zoom widget's menu: `Zoom to content`,
`Zoom to selection`, then the levels `50%`, `70%`, `100%`, `150%`, `200%`, and
at the end `Hide minimap` / `Show minimap`. The commands and their keys:
`Zoom in` on `=` and `+`, `Zoom out` on `-`, `Zoom to 100%` on `0`,
`Zoom to content` on `1`, and `Reset zoom` on `defmod-0`. The clock is the
`Time machine`, which in the interface is called `version history`, with
`Restore` and `Fork` beside it and a paid depth
("Upgrade to unlock even more time machine history"). The question mark is
`Keyboard shortcuts` — "Available shortcuts for the current context", on
`Shift + ?`.

**The file at the top left.** The title bar is a path and a name, and the name's
chevron opens the actions: `Rename...` (with the hint `Double-click`),
`Change icon...`, `Copy to...`, `Move to...`, `Board info` with `Created by`
and `Last modified by`, `Share`, `Create from template`. The star is its own
thing — `titlebar-favorite`, `favorite?` — and the sidebar has the sections
`Teams`, `private`, `guest`, `favorites`, `Recent`. The lock in front of
`Private` is the section's icon, not a state of the file.

**The connector is a first-class object.** It stands in their list of types
between `Pill` and `Mind map`: `Rectangle, Circle, Pill, Connector, Mind map,
… Sticky note, … Image, Annotation, …`. Its tool is `c` — `Select connector
tool`, one of a row of one-key tools: `t` text, `i` `Import image`, `n` sticky
note, `m` `New mindmap`, `x` icon, `h` and `shift-h` freehand.

What a connector has, by its own panel: two ends that can be told apart
(`From endpoint`, `To endpoint`) and a tip chosen for each — `Arrow`, `Circle`,
`Diamond`, `Fork`, and the crow's foot of a data model, `One`, `One or many`,
`Zero or one`, `Zero or many`; a route, `Elbow` or `Straight`, with a curved one
beside them (their own remark: "Filled and curved connectors can't hop"); line
hops, `Hop over lines below` or `Break lines below`; a label of its own, with a
handle of its own (`connector-label-handle`); and two actions worth the whole
section — `Swap endpoints` and `Add like this`.

How one is drawn: an object has a `hotspot` on each of the four sides
(`top`, `bottom`, `left`, `right`) and a `quick-add-button` on it. The same
handle both lays a neighbour down and starts a connector — which is why in
Whimsical "connect anything to anything" needs no mode at all, and the `c` tool
is the second way in, for when the hand is already on the keyboard.

**A picture is a first-class object too** (`Image` in the same list), arrives by
the `i` key — `Import image`, `Upload image` — and knows `bmp`, `gif`, `jpeg`,
`jpg`, `png`. Its failures are spelled out: "Error loading image.",
"Error uploading image.", "Try again".

---

## 1. The bar at the bottom

**The product.** A second bar, at the lower left, with what one reaches for
dozens of times an hour and today reaches for through a menu or not at all:
undo and redo, the steps back, the zoom out, the per-cent, the zoom in, "fit
everything" — and at the end the question mark, which holds the hints.

**The decision on the slots.** Theirs has eight; ours has seven, and the one
left out is deliberate:

| Theirs | Ours | Why |
|---|---|---|
| undo, redo | the same | they are in the top panel today; in the lower bar they stand where the hand is |
| the clock — version history | **the steps back** | we have 120 markdown snapshots in memory; we have no versions on a server, and a slot that promised them would lie |
| − , the per-cent with a menu, + | the same | the menu takes their rows whole: fit the content, fit the selection, 50/70/100/150/200%, show or hide the minimap |
| the frame — zoom to content | **fit** | the command exists (`F`), it simply has no button |
| ⚡ | **not there** | it is their AI and their news; a lightning that does nothing is worse than an empty place |
| ? | the same | and this is the slot that pays for the bar: the hints move into it |

**The hint pays for the place.** Today `.hint` holds 290 × 349 of the lower
right corner for ever. Under the question mark it becomes what Whimsical's own
copy calls it — "available shortcuts for the current context" — and the corner
comes back to the canvas. That is not a saving on the side: a bar at the lower
left would otherwise cover the minimap, and now the minimap can move to the
corner the hint vacated.

**The keys** are taken from them whole, because they are the ones one's fingers
already know elsewhere: `=` and `+` in, `-` out, `0` to 100%, `1` to the
content. `F` stays as it is — it is ours and it is in the hints.

**Into the file**: nothing. **The work**: `app.ts` — a second `BAR` array, four
new commands (`zoom-in`, `zoom-out`, `zoom-100`, `help`), the per-cent readout
driven from the frame loop (read `view.cam.z`, write only when the rounded value
changes, otherwise the DOM is touched sixty times a second for nothing), the
zoom menu, the hint moved under the button; `style.css` — `.bar.bottom` and the
minimap's new corner. **A day.**

**Done.** Measured on the live canvas, a window of 1024 × 768:

| | Before | After |
|---|---|---|
| the lower panel | none | 310 × 38 at (12, 718) — eight marks |
| the zoom in the interface | nothing at all | `−`, the per cent with its menu, `+`, and the keys `=` `-` `0` |
| the hints | 290 × 349 held for ever | 380 × 272, asked for by the question mark |
| the minimap | the lower left corner | the same corner raised by `--barh` + 6 = 44 |

The readout follows the camera through `view.onCamera` and is written only when
the whole per cent changes. Measured: a press of `+` gives exactly 1.25 of the
scale, `−` after it returns to the very same number, `0` gives 1, `F` gives the
fit's 15%. The steps back name a step by the line it changed, and six tests in
`test/history.test.ts` hold that reading in place.

Two decisions differ from the plan above, both after measuring. The minimap
stays in the left corner and rises above the panel instead of moving into the
right one: on a touch screen the right corner still belongs to the hints about
gestures, and a window that moved under them would be worse than one that moved
up. And `zoom-100` got no button of its own — the keys `0` and the row "100%"
in the menu are two ways already, and a ninth mark in a row of eight is one too
many.

---

## 2. The file at the top left

**The product.** The hamburger opens the store of documents at once, not a menu
about it. Beside it the path and the name — `Project / The name ▾` — and the
chevron is this document's own menu. A star marks a favourite, and the panel
grows a group for them.

**The decision.** `docs` stops being `docsMenu` and becomes `library.toggle()`
— the same thing `⌘B` does, which is to say the hamburger becomes what it looks
like. The breadcrumb is new and is built out of what the store holds already:
`DocMeta.project` gives the first segment (absent — "No project", as in the
panel), `DocMeta.title` the second. The chevron's menu is theirs, minus what we
have nowhere to put: rename (and a double-click on the name does the same, as
in theirs), duplicate, move to a project, export (the rows of the `File` menu
already exist), delete with the confirmation the panel uses, and at the bottom
"changed" — the `updated` we keep and have never once shown.

**What is lost, honestly.** Today the hamburger lists eight recent documents in
one press. After the change the panel does that — also one press, `⌘B` or the
hamburger — but the recents are not sorted to the top there, they are grouped by
project. If that turns out to be a loss in use, the fix is a "Recent" group in
the panel, as Whimsical has (`Recent` is one of their five sections), and not a
menu brought back.

**Into the file**: nothing. Into the store: one key, `DocMeta.fav?: boolean`, in
`mm-lib` — our own file, our own key, no format change. **The work**: `app.ts`
(the breadcrumb, the menu, the `docs` command), `library.ts` (the favourites
group, the star in the row), `store.ts` (one field). **A day.**

**Done.** The `docs` command is gone entirely rather than rewired: it and `lib`
would have been two names for one deed. The hamburger is now `lib` itself, with
the hamburger's mark and `⌘B`, and it lights up while the panel is open.

Measured: the breadcrumb is 140 pixels at a document with no project and shows
`Work / Project launch ▾ ☆` at one with a project; the star lights, a group
"Favourites" appears at the top of the panel and the document stays in its own
project as well; the name's menu reads Rename · Star · Duplicate · Move ·
Delete · "changed 59 min ago".

The star was not put into the panel's rows, though the plan allowed for it: two
stars on a row — one in the panel, one in the upper panel — are two places to
look, and the row already carries a name, a mark of "open" and a `⋯`. In the
panel the star is a row of the `⋯` menu; its place on screen is the upper panel.

The "changed ..." row is the library's, not the breadcrumb's: it is the one
thing the library knows about a document that the document itself does not say,
and it is as useful in the panel's row menu as in the name's.

---

## 3. A link between any two objects

The largest step and the only one that adds a kind of block to the format. It
needs its own three answers: how one is drawn, where it is written, and what
happens to the project's refusal of modes.

**The product.** A press on any object — a sticky, a child of a map, a card of a
board, a node of a diagram, a whole diagram by its heading — shows the handles
it already shows. A drag from a handle onto another object lays a link between
them. The two may belong to different blocks, to different kinds of block, or to
none: a sticky and a child of a map are joined as easily as two nodes of one
diagram. A double-click on a link gives it a label. Its menu swaps the ends,
changes its style and deletes it. On a drop into emptiness nothing is created —
`N` and the right click already put a sheet where one points, and a link that
invents its own far end would be guessing.

**The handle is already there, and that answers the rail.** The four "+"
handles on a sticky's sides and the circle on a node are exactly Whimsical's
`hotspot` with its `quick-add-button`: one handle, two gestures — a press lays a
neighbour down, a drag draws a link. So "connect anything to anything" needs no
tool and no mode, and the decision written down in `rail.ts` stands untouched.
Their `c` key and the `↗` icon may come later as a second way in; if they do, it
is a one-shot state — one link and back — never a mode one can get stuck in.
That is a condition of the step, not a detail of it.

**Where it is written.** A link is not geometry: it carries a direction and a
label, that is to say meaning, and meaning in this format lives in text — only
geometry lives in comments (`%% pos`, `%% bend`, `at=`). So a block of its own,
declared by the marker and written as plain markdown links:

```markdown
## Links
<!-- mm: kind=links -->

- [growth](#ideas--growth) --> [Q1](#plan--q1): blocks
- [the budget](#the-budget) -.-> [interviews](#hiring--interviews)
- [the whole plan](#plan) ==> [the report](#the-report)
```

Four things are taken from what exists, and nothing is invented:

- **the address** is `findAnchor`'s own — `#block` for a whole block,
  `#block--node` for a node in it, by the slug of a heading and the key or the
  slug of a text. `⌘L` already copies these, and the parser already resolves
  them;
- **the arrows** are the three of a flow block — `-->` solid, `-.->` dashed,
  `==>` thick — so a person who has written one diagram needs nothing new;
- **the label** is after a colon, as on an edge of a diagram;
- **the marker** is `<!-- mm: … -->`, the format's universal carrier since the
  first day.

The gain of the link form over a comment is that the row is *working markdown*:
on GitHub and in Obsidian it renders as two links one can click, and the anchors
are real anchors. A hand-made route for such a link goes where a colour goes on
a list item — into a trailing marker on the row,
`<!-- mm: bend=120,40 180,40 -->`.

**The model.** `Doc.links: Link[]`, a link being
`{ from: string; to: string; label: string; style: EdgeStyle; arrow: boolean; bend: Point[] }`
with the ends kept as anchor text and resolved after every parse. An address
that resolves to nothing is not an error and not a crash: it goes into
`doc.warnings`, which exists for exactly this and is already shown in the top
panel's summary. This is also why the ends are text and not references — a
reference would have to be rebuilt on every parse anyway, and text survives a
block that is renamed back.

**The layout and the drawing.** Blocks are laid out one by one and know nothing
of each other, and that must not change: a new pass `layout/links.ts` runs after
all the blocks have their `bounds` and works with rectangles alone — from the
edge of one box to the edge of another, by the shape the document asks for
(`lines: curvy | angular`, which we have, rather than their `Elbow | Straight`,
which is the same choice under another name). The view gets one more SVG layer
above the blocks, with the hit test the edges already have.

**What is not taken.** The crow's foot (`One or many` and its three brothers)
belongs to a data model, and we draw none; line hops belong to a flow dense
enough to need them, and ours are laid out so as not to cross. Both are theirs
by right and would be ours by imitation.

**Into the file**: one kind of block. **The work**: `md.ts` (the parse, the
write, the resolution, the warnings), `types.ts` (`Link`, `Doc.links`), a new
`layout/links.ts`, `view.ts` (the layer and the hit test), `app.ts` (the drag
from a handle to anything, the label, the menu), the README (a section and a row
in the gestures table). **Three days.**

**Done.** Measured on the live canvas: three rows of a `kind=links` block on a
document of a map, a diagram and a sheet.

| the row | what it joined | on screen |
|---|---|---|
| `[growth](#ideas--growth) --> [Q1](#plan--a): blocks` | a map's node → a diagram's node | solid, 1.2 px, a head, the caption at the middle |
| `[the budget](#the-budget) -.-> [Word of mouth](#…)` | a sheet → a map's node | dashed, `4,3`, 463 px long |
| `[the whole plan](#plan) ==> [Ads](#ideas--ads)` | a WHOLE diagram → a map's node | thick, 2.4 px |

The three styles reach the screen as a diagram's own do, because they are drawn
by the same `flowGeom` and the same CSS: there is no second kind of line in the
project. The summary reads `3 diagrams · 7 nodes · 4 edges · 3 links` — the links
block is not among the diagrams, and the links are named only when there are any.

The gestures were checked by synthetic pointer events, and every one of them
wrote what it promised. A drag from a sheet's handle onto a map's node gave
`- [The budget](#the-budget) --> [Word of mouth](#ideas--word-of-mouth)` with the
`## Links` heading and the marker created above it; a drag from a diagram's node
onto a CAPTION gave `#plan--a --> #ideas`, with the caption lit as a drop target
on the way. `⇄` turned it into `#ideas --> #plan--a`, the style buttons changed
the arrow of the row, a double click on the LINE itself opened the caption, and
the deletion took the last row away together with its block — a marker with no
rows under it would have stayed in the file for good. Undo brings back both the
row and the block.

Two things went otherwise than the plan wrote them. The links live on the BLOCK
(`Block.links`) rather than on `Doc`: the writer walks the blocks and emits each
one's lines, so anything that must come back into the file has to be a real
block — on `Doc` the rows would have had nowhere to be written from. And the
view got no layer of its own: the lines went into the same maps as the edges',
which is what made selecting, labelling, styling and deleting one path for both
instead of two.

Five things the plan did not say.

**The handle is not everywhere.** On a board, in a Gantt, in a table and in a
sequence there is none — it was taken away because a press there did nothing, and
a drag alone would not bring it back honestly. So a link cannot be STARTED from a
card; ended on it it can, and `⇄` turns the arrow round. That is the one place
where "anything to anything" is reached in two steps instead of one.

**A whole block is pointed at by its caption.** Nothing else on the canvas is the
block itself rather than something inside it, so `view.blockTitleAt` finds it the
way `nodeAt` finds a node, and the caption lights up the same way.

**The route by hand goes through a semicolon**, `bend=120,40;180,40`: a marker's
contents are split on SPACES into `key=value`, so the spaces of `%% bend` would
have broken the row apart before it was read. Measured — they do: the second pair
arrives as a property with no `=` and is answered as one.

**Three remarks instead of one.** The plan named the dead end; a row that is not
a row and a link onto itself needed one too. For that the block goes on for as
long as the LIST ITEMS do rather than as long as the correct rows do: a mistyped
arrow belongs to the block that was declared, and silently becoming prose is
worse than a word about it.

**An anchor is lower case, a diagram's names are not.** `#plan--a` has to find
the node `A`, so `findAnchor` tries the key as the file spells it first and in
any case after — and `anchorOf` writes it lower, like every other anchor in the
format.

Twelve tests in `test/links.test.ts`, and the file comes back byte for byte.

---

## 4. The source on the left, and the caret follows

**The product.** The `.md` panel stands on the left, beside the file tree as in
any editor, and the tie to the canvas becomes two-way in the one way it is not
yet: a press on an object scrolls the source to that object's lines and puts the
caret there. One sees what one is standing on.

**The side is arithmetic.** `.mdpane` moves from `right: 0` to
`left: var(--lib)`, and `.mm-host` from `left: var(--lib)` to
`left: calc(var(--lib) + var(--pane))`. The widths of the bar, the hint and the
command palette already subtract both panels, so they need no change at all. The
side is remembered in `prefs` (`pane=left|right`), because a habit about the
sides of a screen is not something to legislate.

The measured cost: the library is 240 pixels, the source panel 260 at its
narrowest. Both open on a 1024-pixel window leave the canvas 524 — workable but
tight, which is why the default is the panel *in place of* a library one can
close with `⌘B`, and not a third column.

**The tie needs one field.** `Node.srcLine?: number`. Every parser already walks
the lines: a list, a mermaid map and a flow each see a node declared on a line
of the body, and the document's line is that index plus the block's `srcStart`.
A press then sets the textarea's selection to the start of that line and scrolls
it into view. For a block's heading nothing new is needed — `srcTitle` and
`srcStart` are there.

Two provisos, both measured in the sticky project before: the text is not
written into the field while it has focus (otherwise the caret jumps on every
redraw), and a sticky's body is many lines, so the press lands on the first of
them and selects the row, not the whole quote.

**The other way round** — the caret in the text highlighting the object on the
canvas — is the natural pair of this and costs little once the map exists. It is
not in the request, so it stands at the end of the step and may be cut without
hurting anything.

**Into the file**: nothing; `srcLine` lives as long as the parse does, like
`embedText`. **The work**: `md.ts` (one field, three parsers), `app.ts` (the
selection, the scroll, the preference), `style.css` (the side).
**A day and a half.**

**Done.** Measured on the live canvas, a window of 1024 × 768 with the editor at
its 420:

| | On the right | On the left |
|---|---|---|
| the canvas | 0 – 604 | 420 – 1024 |
| the editor | 604 – 1024 | 0 – 420 |
| the upper panel | 12 – 592 | 432 – 1012 |
| the rail | 12 – 50 | 432 – 470 |
| the search | centred on 302 | centred on 722 |

The canvas keeps its 604 on both sides, and everything pinned to its edge moves
with it — the arithmetic went into two variables, `--pane-l` and `--pane-r`, so
not one rule needed a copy under the new class. The width handle turns round with
the panel and counts from the side that faces the canvas.

The caret: a press on a list item gave line 6 `    - The user's pain`, on a
diagram's node line 37 `  draft --> check{Check passed?}` — the line it is first
named on — and on a Gantt's bar the block's heading, line 83 `## Work plan`, by
the fallback. Six tests in `test/srcline.test.ts` hold that arithmetic.

Two things the plan did not say. The row is counted off the text in the FIELD,
not off `doc.lines`: the document on the canvas is edited in place and its line
numbers go stale with the first drag, while the field's text is rewritten whole —
so the field's own text is parsed anew and the objects found in it by `uid`. And
the focus is left on the canvas: moving it would mean the next ⌫ lands in the
text. A field without focus paints no selection, so the row is marked by a strip
of our own, which holds its place as the field scrolls and is taken off while one
types.

The other way round — the caret in the text highlighting the object — is not
done; it was marked cuttable in the plan and it is cut.

---

## 5. A picture as an object

**The product.** A picture dragged onto the canvas becomes an object in the
place of the drop: it is moved, its size is changed by the corners, it is
copied, deleted, and it goes into the PNG and the SVG with everything else. The
same by `⌘V` out of the clipboard and by a key, as their `i` is.

**The decision, and it is cheaper than it looks.** Measured above: a picture in
a sticky's body already shows, and the sticky already has the place (`at=`), the
size (`w=`), the grips, the copying and the deleting. So a picture on the canvas
is a sticky without the paper:

```markdown
> <!-- mm: kind=image at=1240,-320 w=420 h=280 -->
> ![A whiteboard](data:image/webp;base64,UklGRi…)
```

`kind=image` joins `kind=sticky` in the family of markers a quote can carry —
one value, not a new grammar — and takes away what makes a sheet a sheet: the
paper, the inset, the colour, the ceiling on the height (a picture's height is
its own business, not four screens of text). Everything else is the sticky's
machinery, reused.

**Three details the measurement settled.**

First, **`safeHref` must learn `data:`** — narrowly:
`data:image/(png|jpeg|webp|gif);base64,` and nothing else, never
`data:text/html`. Without it the drop writes a row that shows as text; we saw it
do exactly that.

Second, **the size goes into the marker at the drop**, from the file itself. With
`w=`/`h=` the box is right on the first frame; without them the object stands
182 × 17 until the picture loads, and nothing in the code listens for that load.

Third, **the picture is scaled down before it is written.** The long side to at
most 1600, re-encoded through `canvas.toBlob('image/webp', 0.85)`: a four-megabyte
photograph becomes some 120 kilobytes of base64. This is the price of keeping the
rule — the file alone shows the canvas, the export needs nothing fetched, a
document sent to someone arrives whole.

**The quota is named, not hidden.** `mm-doc-<id>` is one value in localStorage,
and localStorage is about five megabytes for the whole origin. Ten scaled
pictures are a megabyte and a bit — fine; a hundred are not. The store already
says "Not saving: there is no room in the browser" when it is full, and this
step adds the count to the warning (how many pictures the document holds and
what they weigh) so one learns before rather than after. The way out, when it is
needed, is a store of assets (`mm-asset-<hash>` and an `asset:` reference), and
it is deliberately not in this project: it breaks "the file alone is enough",
and that promise is worth more than a hundred pictures.

**Into the file**: one value of an existing key. **The work**: `app.ts` (the
drop, the scaling, the paste, the warning), `md.ts` (`kind=image` in the sticky's
marker family), `inline.ts` (`safeHref`), `style.css` (a block without the
paper), `layout/sticky.ts` (the ceiling does not apply to a picture), the README.
**Two days.**

**Done.** Measured on the live canvas, three pictures dropped and pasted onto it:

| | What went in | What came out |
|---|---|---|
| a png of 800 × 400 | 7 972 bytes | `kind=image at=788,1747 w=360 h=180`, 1 631 bytes of row |
| a png of 3000 × 1200 | 73 233 bytes | 1600 × 640 inside, a box of 360 × 144, 9 KB of row |
| `⌘V` of a png of 300 × 300 | the clipboard | a box of 300 × 300 at the canvas's middle |

The box is centred on the point of the drop, to the pixel: the drop at the world's
968, 1837 gave `at=788,1747` with a box of 360 × 180. On screen the object is 360 ×
180 with a padding of 0, a background of `rgba(0,0,0,0)` and no shadow; the picture
inside is `object-fit: contain`, "show in full" is `display: none`, and the panel of a
selected picture is exactly `dup, del`. A double press opens nothing for editing. The
sheet's ceiling of 1600 does not apply: a height of 2600 stays 2600, and the picture's
own ceiling of 3200 holds. Seven tests in `test/picture.test.ts` keep the marker, the
ceilings, the panel and `safeSrc` in place — `data:text/html` and `data:image/svg+xml`
do not get through, and a link's address is not widened.

`safeHref` was not widened, against the letter of the plan: a picture's address got
`safeSrc` of its own. An `<img src>` and an `<a href>` are not the same promise — an
address in a link is read by a person before the press, and a hundred kilobytes of
base64 in the status bar say nothing about where it leads.

---

## The order of the work

1 → 2 → 5 → 4 → 3, and the reason is not the request's numbering.

The first two are chrome: no format changes, nothing to decide later, and they
give the most per hour — the zoom alone is reached for all day and today is not
reachable at all. The fifth is almost free because the sticky did the work
already, and it is the one a person sees immediately. The fourth needs one new
field and gives the editor's feel. The third is last on purpose: it is the only
one that adds to the format, it wants the format decided calmly rather than
between two other steps, and nothing in the other four waits on it.

The request's own order works too. It just means the longest and the most
irreversible step goes first.

## What it is paid for with

**The chrome grows by two surfaces.** [toolbars.md](toolbars.md) counted five
and decided which belongs where; the bar at the bottom and the breadcrumb make
seven. That is the real cost of steps 1 and 2 — not the pixels but the number of
places where a press means something. It is paid for by the hint, which stops
holding a corner for ever and becomes an answer to a question.

**The format grows by one block kind and one marker value.** A block of links
and `kind=image`. Both are read by the parser that exists, written by the writer
that exists, and shown by a renderer that is not ours — a row of links renders
on GitHub, a picture renders anywhere.

**The pictures spend a quota that is not ours.** Scaling down and a count in the
warning are the whole of our defence, and they are honest rather than
sufficient.

**One field lives on every node.** `srcLine` is a number per node, set at the
parse, dead at the next one — the same kind of thing as `embedText`.

## What does not enter this project

- **Version history as theirs.** Their `Time machine` is versions on a server,
  with `Restore`, `Fork` and a paid depth. Ours are 120 markdown snapshots in
  memory, and they die with the tab. The slot in the bar says "the steps back"
  and means it.
- **The lightning.** Their AI and their product news. We have neither.
- **The crow's foot and the line hops.** A data model's tips and a dense flow's
  hops; we draw neither.
- **A connector tool as a mode.** The handle draws links without one, and
  `rail.ts`'s decision stands. A one-shot `↗`, if it ever comes, is a separate
  question with a separate answer.
- **A store of assets.** The way out of the quota, and the end of "the file
  alone is enough". Not now.
- **Share, teams, guests, `Move to` across workspaces.** There is one workspace
  — the browser.
