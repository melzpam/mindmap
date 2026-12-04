# The panels and the menus: how it is arranged at Whimsical and how to lay ours out — DONE

> **The unloading is finished.** All eight items of the order of the work are
> closed, and each has a section of its own further down, "How it came out
> with…". The numbers in the document are the state *before*: thirty-eight
> buttons in the row of the panel of a node, and the top panel needing 1435 px
> where there are 1000. How it became, measured on the demo in a window of 1024:
> the top panel is seven buttons and the summary, 705 px, and no scrolling is
> needed; the panel of a node is from seven to eleven buttons, 220–464 px, and no
> scrolling is needed; the blocks have headings of their own (nine on the demo), a
> menu of a block, a right click, ⌘K and a rail on the left of ten buttons.
> Further on is the teardown and the plan it was done by: it stays here as a
> record of the decisions rather than a list of things to do.

The panel of a node has grown to thirty-eight buttons in one row. This is a
teardown of how Whimsical copes with the same volume — by the code of its bundle
rather than by screenshots — and a plan for how to lay our own capability out
across the surfaces so that every thing lies where it is looked for.

---

## Where the figures come from

Measured in the working application on a window of 1024 pixels:

| The surface | Buttons | The width |
|---|---:|---:|
| The panel of a node of a diagram, the whole block selected | 38 | **1008 px with a canvas of 1024** |
| The panel of a node of a diagram, one selected | 30 | 844 px |
| The panel of a node of a map | 13–14 | 418–447 px |
| The panel of a link | 5 | ~210 px |
| The top panel | 15 | **1435 px needed, 1000 there is** |

Both overflowing panels do not break: `.ctx` has `overflow-x: auto` and so does
`.bar`. That is, what is superfluous is not cut off but drives off into a
horizontal scroll with no bar — the worst kind of overflow, because nothing
reports it.

---

## How this is done at Whimsical

In the bundle there are three separate namespaces for three surfaces, and that is
the first thing worth adopting: **this is not one "panel" but three different
things with different rules**.

```
board.toolbar.*       the rail on the left: the modes and the tools
board.contextbar.*    the panel above the selection: the attributes of the selected
board.canvas.views.contextmenu, board.compound.contextmenu    the right click
```

### The panel of the selection is governed by attributes rather than by the kind of button

```
board.contextbar.api/show-contextbar?
board.contextbar.state/contextbar-object-type
board.contextbar.state/identical-contexts-selected?
board.contextbar.attr/update-objects-attr-now
board.contextbar.attr/update-objects-f-now
board.contextbar.cmd/apply-option
```

The composition of the panel is chosen by `contextbar-object-type` — by the type
of the selected object rather than by which tool is active now. A multiple
selection gets a panel only if `identical-contexts-selected?`: a heterogeneous
selection has no common attributes, and there is nothing to show. A press does not
"do an action" but calls `update-objects-attr-now` — it sets the attribute on all
the selected at once. The same rule we have established at ours already: an action
of the panel is applied to the whole selection in one step of the history.

### The overflow is a state rather than a layout

```
app.contextbar.state/overflow-menu, set-overflow-menu
board.contextbar.state/force-suboptions?
board.toolbar.state/active-submenu
board.toolbar.state/toolbar-items, resolved-toolbar-item
```

The list of buttons is data (`toolbar-items`) rather than markup; what did not fit
lies in `overflow-menu`; exactly one `active-submenu` is always open.
`resolved-toolbar-item` is a slot that remembers the chosen one: the button of a
shape shows the shape that was used last rather than an abstract icon.

### An item of a menu is a set of facets, and one of them is markdown

The most useful place in the bundle. Every type of block is described not by an
object but by a set of multimethods keyed by the type (`ll` is a heading of the
first level):

```js
eR.$bE(null, ll, (e) => rK(`Heading 1`))   // the caption
ZB.$bE(null, ll, (e) => [`#`])             // the markdown abbreviation, as an array
mP.$bE(null, ll, (e) => Oi)                // the next type round the circle
PN.$bE(null, ll, (e) => Rhn)               // the icon
vR.$bE(null, ll, (e, t) => …)              // how to apply it
```

The menu from the screenshot — `Paragraph ⌘\`, `Heading 1 #`, `Bulleted list *`,
`Checklist _` — is wholly assembled out of such a table, and the column on the
right in it is not a shortcut but a **markdown abbreviation**. At theirs that is
a teaching of a format the product does not have. At ours the format is the source
itself — all the more dishonest to hide it.

### The rail on the left is modes and tools rather than buttons

```
mode/board  mode/flowchart  mode/mindmap  mode/sequence-diagram
mode/wireframe-*  mode/note  mode/task
board.tool.state/active-pri-tool, active-sec-tool
board.toolbar.mode.state/select-default-tool-for-mode, switch-mode-for
board.toolbar.state/tool-dragging?, user-hide-toolbar?
```

The upper group of the rail switches the **mode** — what is being drawn at all —
and the mode changes the set of tools under it. The tools come in two layers: the
primary (selection, the hand) and the secondary (what will be put on the canvas
now). A tool can be dragged onto the canvas, and the rail itself can be hidden.

### The "+" button is a search rather than a list

```
board.toolbar.add-menu.s/search-query, category-query, filtered-items,
                         focused-idx, move-focus, select-focused, no-results?
```

The lower `+` opens not a menu but a field of search with categories and keyboard
navigation. In essence a ⌘K narrowed down to insertion.

### They know that hiding is dear

```
account.userevent.model/toolbar-submenu-open
account.userevent.model/toolbar-submenu-abandon
account.userevent.model/toolbar-item-select
```

A separate event for the fact that a person opened a submenu **and left, choosing
nothing**. That is a direct measurement of the price of every ⋮: not everybody
will find what is hidden. So hiding has to be done by a rule rather than by what
did not fit.

### The vocabulary of the styling

```
bg-toolbar-segmented, bg-toolbar-segmented-active   a segmented group
bg-toolbar-shortcut                                 the plate of a shortcut
fg-toolbar-muted, bg-toolbar-fade                   the dim and the fade of the edge
```

Mutually exclusive variants (a tree sideways/downwards, links curved/broken) are
drawn as **segments** rather than as separate buttons with a highlight: a segment
itself says "choose one of".

### What is visible on the screenshots and is confirmed by the code

Groups of two to four buttons with separators; the ⋮ stands **inside its own
group** rather than at the end of the panel (more text next to the text, more
lists next to the lists); a ▾ hangs on what has many values (a link, a colour, an
emoji); a … at the end is the rare and the dangerous. There are 17–18 visible
slots in both screenshots, and that for all that they have ten times more objects
than we do.

---

## What of this is ours and what is not

**We take:** the division of the surfaces by the question, the composition by the
type of the selected, the list of buttons as data, the overflow as a state, the
slot with a memory (`resolved-toolbar-item`), the segments for the mutually
exclusive, the shortcut and the markdown abbreviation right in the row of the menu.

**We do not take the rail of tools.** At Whimsical an object is created with the
mouse: choose a tool, poke the canvas, a sticker appeared. At ours a node is a
line of the file, and it is created out of the structure: <kbd>Tab</kbd> is a
child, <kbd>Enter</kbd> a neighbour. A rail in such a model would be a menu of
"put on the canvas what is not in the text", that is, exactly what the format
does not express. The only sensible thing out of it is a "+" with a choice of the
type of a **block**, and that is one button in the top panel.

> The decision outlived seven steps and was reconsidered on the eighth — see
> "How it came out with the rail". The refusal was right for the **tools**, but a
> refusal of the place itself was imperceptibly derived from it, and the place
> turned out to be needed.

**We do not take the second row of sub-options** (`force-suboptions?`): for that
we have dropdown menus, and two rows above a node would cover the node itself.

---

## What we have now and what is wrong with it

| The surface | Where | What is in it |
|---|---|---|
| The top panel | `app.ts`, `.bar.top` | 15 buttons: the file, the history, the export, the view, the canvas |
| The panel of the selection | `refreshCtx` | up to 38 buttons: the text, the shapes, the direction, the colours, the alignment, the markers, the structure |
| The panel of a link | `refreshCtx` | 5 buttons |
| The menu of a document | `library.ts`, `.libmenu` | rename, duplicate, move, delete |
| The search | `.find` | a strip of its own |
| The right click | — | **there is none** |
| The surface of a block | — | **there is none** |

Three diagnoses, and only the first is about the size.

**1. The panel of a node is flat.** Thirty-eight buttons in a row with not a
single fold. Eleven of them are the palette of colours, seven the shapes: two
sets that are dropdown by their very nature.

**2. In the panel of a node lives what is not about a node.** The direction of
the growth of the tree and the form of the links are a state of the **view**, and
it is even kept in `localStorage` rather than in the file; the direction of the
flow and "Auto" are a property of the **block**. They hang above a node only
because there is no other place. They are visible at every selection, though they
are touched once a month.

**3. There is no surface of a block — and a hole in the creating.** The heading of
a block (`b.title`) is in the model, but it is not drawn on the canvas at all: in
a document of five diagrams it is not visible which is which. Out of the interface
only a diagram is created (`addFlowBlock`) — a board, a gantt and a sequence can
be got only by writing the markdown by hand.

---

## The decision: one registry, five surfaces

A surface is determined by the question it answers.

| The question | The surface |
|---|---|
| What about the file | the top panel |
| How the canvas looks | the **View** menu |
| What about this selection | the panel of the selection |
| What about the whole diagram | the menu of the block (by its heading) |
| What about everything at once | ⌘K |

The right click is not a sixth surface but a quick path to the third and the
fourth.

### Three rules

1. **No more than twelve slots.** A thirteenth means that it is time to fold a
   group rather than that it is time to widen the panel.
2. **A thing lives where its question is.** If a button does not change the
   selected, it has no place in the panel of the selection, however convenient
   that panel may seem.
3. **Every item of a menu shows a second path to itself** — a shortcut or a
   markdown abbreviation. At ours the source is markdown, so `**`, `# `, `- [ ]`
   in a menu are not a technical detail but the very thing all this was begun for.

---

## The layout

### The top panel — 8 slots instead of 15

```
Documents ⌘B │ File ▾ │ Undo Redo │ + ▾ │ View ▾ │ Code .md ⌘\ │ ⌘K │ the statistics
```

* **File ▾** — Open .md, Save ⌘S, Export PNG, Export SVG. Four slots into one;
  "Copy as Mermaid" will go there later too.
* **+ ▾** — a new block: a map, a diagram, a board, a kanban, a gantt, a sequence,
  a journey. It closes the hole: right now only a diagram is born out of the
  interface.
* **Undo / Redo** stay buttons: they are frequent, and by their look it is clear
  whether there is anything to undo.
* **⌘K** — a button rather than only a key: on a phone it is the main entrance.

### The "View" menu — 9 rows

| The row | The look |
|---|---|
| The skin | segments: dark / light |
| The styling | segments: cards / branches |
| The tree | segments: sideways / downwards · **moves over out of the panel of a node** |
| The links | segments: curved / broken · **moves over out of the panel of a node** |
| Two sides | a tick |
| The minimap | a tick |
| The grid | a tick · the hint "⌥ — place it freely" |
| Fit everything | <kbd>F</kbd> |
| Fit the selected | <kbd>⇧F</kbd> |

All of this is a state of the view, all of it lives in `localStorage` already, and
to gather it in one place is more honest than to scatter it over two panels.

### The panel of the selection — by the type of the selected

**A node of a map** (8 slots):

```
B I ⋮text │ ✓ 🔗 │ + fold ⧉ …
```

**A node of a diagram** (11 slots):

```
B I ⋮text │ 🔗 │ shape▾ colour▾ │ + ⧉ ⌫ …
```

**Two and more** — one slot `align▾` is added, and in it eight icons in a grid:
six alignments and two equal gaps. Right now those eight lie in the row.

**A node of a gantt**: instead of the shapes, four markers — they are the main
thing here.
**A node of a journey**: instead of the shapes, five scores.
**A link**: as now, plus the bend points in the future.

What is inside the folds:

| The fold | The contents |
|---|---|
| ⋮text | code `` ` ``, struck through `~~`, (later the size and the heading) |
| shape▾ | seven shapes; the button shows the present one — a slot with a memory |
| colour▾ | eleven samples; the button shows the present colour |
| align▾ | 6 alignments + 2 gaps in a 4×2 grid |
| … | Auto, Copy as…, (later the locking, never) |

The result: 11–12 slots instead of 38, and not a single capability is lost.

### The menu of a block — a new surface

The anchor is **the heading of the block, which has to start being drawn**: pale
text above the diagram. The drawing is ready — `Deco` can already do `text`, and
a `frame` is declared in the types but created by nobody. A click on the heading
opens:

| The row | For whom |
|---|---|
| The direction of the flow — segments TD / LR / BT / RL | a diagram |
| The layout — segments Auto / By hand | a diagram |
| Rename | everybody |
| Copy as Mermaid / Markdown | everybody |
| Delete the diagram | everybody |

From here the panel of a node loses five buttons, and the canvas gains what it
lacked: it is visible which diagram is which.

### The right click

On top of the same registry: for a node the contents of the "…" plus
cut/copy/paste; for an empty canvas the same as the "+ ▾". Two hours of work,
because by that moment everything is data already.

### ⌘K

A superset of everything listed, out of the same registry. The plan for it is
separate — [plan-canvas.md](plan-canvas.md), section 2; here one thing matters:
**the registry is a common one**, otherwise ⌘K will diverge from the panels on
the very first day.

---

## What to write in the code

Three modules, and only the first is large.

**`src/cmd.ts` — the registry.** The same that is described in the plan for ⌘K
already, but needed before it:

```ts
interface Cmd {
  id: string
  title: string
  keys?: string          // the shortcut, to show
  md?: string            // the markdown abbreviation: '# ', '**', '- [ ] '
  group?: string
  when?: (c: Ctx) => boolean
  on?: (c: Ctx) => boolean   // the toggle is pressed
  run: (c: Ctx) => void
}
```

The main work here is not the list but the taking out: today half the actions are
written right in the `else if` branches of the handlers of `.bar` and `.ctx`.
Until they become named functions, neither the menus nor ⌘K will be able to call
them.

**`src/menu.ts` — one primitive of a dropdown menu.** It is half there already in
`library.ts` (`.libmenu`: the buttons, the separator-heading, `danger`, the
positioning under an anchor with a tuck at the edge of the screen). It has to be
taken out of there, segmented rows, ticks and a column of the shortcut added — and
the menu of a document moved onto it too, so that a second one does not breed.

**`src/ui.ts` — the layout of the panels as a pure function:**

```ts
type Slot = { cmd: Cmd } | { fold: Cmd[]; show: 'menu' | 'grid' } | 'sep'
function slotsFor(ctx: Ctx): Slot[]
function split(slots: Slot[], limit: number): { visible: Slot[]; more: Slot[] }
```

`refreshCtx` stops gluing strings of HTML together and starts drawing `slotsFor`.
That same thing removes the present unpleasantness: the panel is reassembled whole
at every movement of the mouse during a drag — by slots one can renew only what has
changed.

### The tests

Everything listed is pure functions, as the layouts are:

* `slotsFor` for every type of selection: a map has no shapes, a gantt has
  markers, the alignment appears from two nodes, "Auto" only at a manual diagram;
* `split`: at a limit of twelve the thirteenth goes into the "more", a group is not
  torn in half, a separator is not left hanging last;
* the `when` and the `on` of the commands — as a table;
* `rank` for ⌘K — out of its plan.

---

## The order of the work

1. **`src/menu.ts`** — the primitive, and the menu of the library moved onto it at
   once. **Done**, see below.
2. **`src/cmd.ts`** — the registry and the taking of the handlers out into named
   functions. **Done for the top panel**, see below; the branches of the panel of
   the selection will drive off there together with item 4.
3. **The top panel**: "File ▾", "View ▾", "+ ▾". **Done**, see below.
4. **The panel of the selection on `slotsFor`** with the folds and the "…".
   **Done**, see below.
5. **The headings of the blocks and the menu of a block.** **Done**, see below.
6. **The right click.** **Done**, see below.
7. **⌘K.** **Done**, see below.
8. **The rail on the left and the sandwich.** It was not in the plan — it came as
   a separate request. **Done**, see below.

**Three and a half to four days**, and ⌘K at the end comes almost for free.

The order is not accidental: items 1–2 change nothing on the screen, but without
them the other five will turn into five different ways of opening a menu.

## How it came out with the primitive

[`src/menu.ts`](../src/menu.ts) — one menu per application, and one physically:
`openMenu(anchor, rows, callback)`. The rows are data of four kinds: a command
(with a hint, a tick, a danger and a confirmation), a choice of one of several as
segments, the heading of a group and a rule. About the commands, the canvas and the
document the menu knows nothing — it gives out the identifier of what was chosen.
The menu of the library moved onto it whole and became a couple of dozen lines
shorter: instead of a gluing of `innerHTML`, a positioning and a closing of its
own there is a list of five records.

**The place is counted apart from the DOM.** `place(anchor, menu, screen)` is a
pure function with five tests, because what one gets wrong here is precisely the
arithmetic: the menu of a lower button drives off the screen, that of a right one
beyond the right edge, and noticing it is possible only at the size of window one
was looking at. What is new against the old behaviour: at the lower edge the menu
flips upwards rather than simply butting into the edge.

**The keys had to be taken by force.** While the menu is open it listens to
`keydown` on the window in the capture phase and quenches the event. Without that
an arrow would go off into the canvas and rearrange the selection under an open
menu, and <kbd>⌫</kbd> would delete a node: the handler of the application hangs
on that same window and knows nothing about the menu. Checked live — with the menu
open an arrow moves a row and the selection on the canvas stays as it was.

**A repeated press on the button quenches the menu.** That is not automatic: a
press elsewhere closes the menu before the click reaches the button, and with no
memory of which anchor we have just closed on, a click would open it anew. The
memory lives half a second.

**The confirmation of a deletion moved over into the primitive.** It used to be a
behaviour of the library (the first press changes the caption to "Delete for
good") and became a field `confirm` of a row — now any menu can do it, and there
are still no dialogues of the browser.

Along the way `Size` moved over into `types.ts`: three were asking for it already
— the minimap, the view and the menu.

## How it came out with the registry

[`src/cmd.ts`](../src/cmd.ts) — a `Cmd` (a name, a caption, a shortcut, a hint, a
`when`, an `on`, a `run`) and a class `Cmds` with a common instance per
application. The top panel moved onto it whole: fifteen `else if` branches turned
into fifteen records and seven new named functions (`toggleSkin`, `toggleTheme`,
`toggleSides`, `toggleMinimap`, `toggleGrid`, `newFlow` — the rest were functions
already). The panel itself is now assembled out of a list of identifiers, where a
`|` means a separator, and a press calls `cmds.run(id)`.

**A class rather than a module-singleton.** The registry could have been simply a
`Map` at the level of the module, but then the tests would need a reset between the
checks, and that is exactly the litter somebody will later call in the working
code. A class plus one common instance settles that with no caveats: the tests
start one of their own.

**A repeated identifier is an exception.** A quiet overwrite would mean that two
surfaces call different things under one name, and that would be learnt a week
later.

**A command has no context.** In the sketch there was `run(c: Ctx)`, but the object
of a context would turn out to be a mirror of the state of `app.ts` — the commands
live there anyway and close over it. What is pure in the registry is the registry
itself; what is pure in the commands will be where it has been taken out to
already: `arrange`, `snap`, `rect`.

**No one has a `when` yet.** The undo and the redo were deliberately not given one:
a hidden button would shift its neighbours, and a press on an empty history does
nothing anyway. The first real `when`s will come with the panel of the selection —
"Auto" at an automatic diagram, the alignment at one selected node.

**The toggles light up by themselves.** `syncBar` after every press asks the
commands for their `on()`, so "Two sides" now shows its state too — before, only
the layout knew about it.

## How it came out with ⌘K

Half a day instead of a day, exactly as the registry promised: the list is
assembled out of what is ready. The commands are `cmds.all()` with no folds (their
contents are in the list anyway), the documents out of the library, the nodes out
of the open document. The field has no logic of its own, so it cannot diverge from
the panels.

**The selection is the pure function `rank`,** six tests. The beginning of the
string weighs more than the beginning of a word, the beginning of a word more than
the middle; a match by a synonym does not outdo a match by the name, because the
person sees the name. There are no subsequences: on short words they give rubbish.

**The recent became a separate group at the top.** At first it simply rose in the
common order — and drowned, because the groups are drawn in a constant order and a
recent node ended up under eight commands. Now with an empty field the first group
is called exactly that, and the moment one starts typing the order is decided by
the match rather than by the memory.

**The trap out of the plan did not let us down.** `busyTyping()` had to be taught
the field of ⌘K, otherwise a typed letter would drive off into the canvas as a
shortcut: the same bug that was once caught at the search.

## How it came out with the right click

As promised, there is almost no code: on a node the same list opens as in the "…",
on an empty canvas the same as in the "Add". One `nodeMenu(withDelete)` for two
surfaces: the "…" in the panel and the right click are one question asked in two
ways, and there is no point in their diverging.

**The properties of a block drove out of the "…" for good.** In the fourth item the
direction of the flow and "Auto" lay there, but with the appearance of the menu of
a block that became a doubling. Together with them `extraItems` went out of
`panel.ts`: the rule "the direction only at a diagram" moved over to where it now
lives — to the heading.

**There is no paste in the menu.** The browser does not let one read the clipboard
without permission, while ⌘V works anyway. The copying, on the contrary, goes
through `navigator.clipboard`: a press on a row of a menu the browser counts as an
action of a person.

**And it caught its own error at once.** A refusal of the clipboard flew off as an
unhandled promise: in the panel of the check the window is not in focus, and Chrome
refused. Now the refusal is caught and the person is told that the working path is
⌘C. That is the case where a check live in inconvenient conditions is more useful
than in convenient ones.

## How it came out with the menu of a block

The headings of the diagrams appeared on the canvas — and a document of nine
diagrams started reading as a list of sections. In the model the `title` was there
from the very beginning, but nobody drew it.

**The caption keeps the size of the screen rather than of the world.** At first it
scaled together with the diagram — and on a general view, where only strokes are
left of the diagram and the heading is needed most of all, it turned into two
pixels. A division by the scale, as at the handles and the guides, but it is counted
only at a change of the scale: from a pan the caption travels by itself, together
with the whole world.

**The heading does not enter the bounds of a block.** `serializeBlock` writes only
the body, and the `##` line is copied by the common walk of the document. So a
rename edits a line of the file, and a deletion has to take it away separately —
otherwise an empty heading is left of the diagram. For that a `srcTitle` was added
to the model: the number of the line of the heading, or −1 if the block has no
heading of its own. For a block with no heading a rename introduces one, shifting
the bounds of all the blocks below by two lines; there is a test for that.

**A deletion is `serializeDoc(doc, b)`.** Not a new operation over the model but
that same assembling of the text with one block skipped: then the ordinary parsing.
Symmetrically to the addition of a block out of the "+", which also goes by text.

**The export had to be taught headings.** They must not be measured — on the screen
they are of a constant size, that is, in the units of the world they now grow and
now shrink. Into a picture they go at their own size, as if one were looking from
close up: otherwise an export from a general view would give captions across the
whole diagram.

## How it came out with the panel of the selection

Thirty-eight buttons and 1008 pixels turned into **ten and 313** — that is a
diagram with three nodes selected, the heaviest case. A node of a map: nine buttons
and 278 pixels instead of thirteen and 418.

**The composition is a pure function.** [`panel.ts`](../src/panel.ts) gives out a
list of identifiers, where a "|" is a separator and a `fold:` is a fold; `app.ts`
only draws and executes. The main rule is checked exhaustively: the test runs all
the combinations of the type of block, the variety of board, the number of
selected, the manual layout, the children and a finger — and demands that not a
single layout come out over twelve slots. That is what caught the first error: at a
gantt with `board: 'journey'` sixteen came out, because the scores of the mood were
not tied to a board.

**The button of a fold shows the present value.** The shape as the icon of the
present shape, the colour as a sample of the present colour. That is their
`resolved-toolbar-item`: there is no need to open the menu to remember what is set
now.

**The duplication drove off into the "…", and the deletion stayed.** The
duplication has a ⌘D and is called less often; with a finger there is otherwise
nothing to delete with — there are no keys.

**For a finger the composition is different.** The stroke drives off into a fold
whole, and its place is taken by the editing of the text. That is not a fitting to
the limit but different habits: on a phone the text is edited more often than it is
made bold.

**A grid of icons appeared in the menu.** The shapes, the colours and the alignments
do not work as a list of rows — they are chosen with the eyes. A fourth kind of row
had to be added to the primitive, `grid`, with a number of columns and cells that
are icons.

**The markup of the panel of colours drove off together with the palette.**
`.ctx-colors` is drawn by nobody any longer: the eleven samples live in the grid of
the menu, and in the panel one circle of the present colour is left of them.

## How it came out with the menus of the panel

The panel: **Documents │ File ▾ │ Undo Redo │ Add ▾ View ▾ │ Code .md** — seven
buttons and 774 pixels instead of fifteen and 1435. The panel of a node of a map
slimmed down along the way from thirteen buttons to ten, from 418 pixels to 315:
the direction of the tree and the form of the links drove off into the "View", where
they belong.

**A row of a menu is assembled out of a command.** `itemOf(id)` takes the caption,
the hint and the state of the toggle out of the registry; the surfaces keep no
names of their own. So the "Grid" in the menu shows the same hint about the ⌥ that
the button used to show, and not a single name will have to be corrected twice.

**A choice of one of several is commands with a prefix.** `skin:dark`, `grow:v`,
`lines:angular`: a segmented row returns `{id, value}`, the handler glues them into
`skin:dark` and calls the registry. The benefit is not in the beauty but in ⌘K: "The
skin: dark" will become an ordinary row there with nothing added.

**A new block is added by text.** The "+" has seven types, and each is a sample of
markdown that is appended to the end of the document, after which the document is
read through whole. That way a new block is by construction expressible in the
format, and the sample at the same time shows how the type looks in the source. The
old `addFlowBlock`, which assembled a diagram by hand bypassing the parsing, is
deleted: it was the only way to start a block and could do only diagrams.

**An error of the parsing was found.** The sample of a sequence with a record with
no spaces — `B-->>A: An answer` — fell apart: the name of a participant greedily ate
the first hyphen of the arrow, and the participant became "B-". Mermaid demands no
spaces, so we must not count on them either; a name now cannot end with a hyphen,
but it may contain one. Two tests: a record with no spaces and `web-app ->> api-v2`.

## How it came out with the rail

As an eighth step that was not in the plan: a strip of icons on the left was asked
for — a choice of elements and types of diagram — and a sandwich that opens the
list of files.

**The refusal of the rail was read more widely than it should have been.** Above it
says "we do not take the rail of tools", and that is right: we have no modes, and
there is nothing to "choose a tool and poke the canvas" with — a node is a line of
the file. But out of the refusal of the tools a refusal of the left column
altogether was imperceptibly derived, while the question "what can I add right now"
has not gone anywhere. The answer to it was smeared about: the types of block in the
"+" menu of the top panel, the elements nowhere except <kbd>Tab</kbd> and
<kbd>Enter</kbd>, which one learns about from the hint at the bottom or not at all.
The rail is a place for that question rather than tools.

**Two groups, and the upper one is immovable.** At the top the seven types of block —
always, at any selection and with none; below, past a separator, the elements of the
selected block. The order is precisely that because of the aiming: the button of a
type is hit without looking, and if there is a variable group at the top, the button
will travel vertically at every click on the canvas. Below, the variable one may
grow — it is empty down there.

**The composition is a pure function, as at the panel.** [rail.ts](../src/rail.ts)
gives out a list of identifiers of commands, and `app.ts` draws the icons. Nine
tests, one of them exhaustive over all the combinations of the kind of block, the
variety of board and the presence of a parent: the limit is no more than twelve
buttons and not a single repetition.

**The main thing is one `addKind` for everybody.** What exactly <kbd>Tab</kbd> adds
in this block was decided in three places: in the handler of the key, in the "+"
button of the panel of a node and — had it appeared naively — in the rail. And two
of the existing places had diverged already: the button of the panel called
`addTreeNode` for a board, where it quietly does nothing, and the "+" above a card
was a dead button. Now the kind of element is chosen by one function in `rail.ts`,
and `addElement` dispatches by it. The rail physically cannot offer a card where
<kbd>Tab</kbd> adds a step — there is nothing else for it to offer.

That same root fixes the lanes too: `board: 'swimlane'` stands on a block with
`kind: 'flow'`, and a check by the `kind` alone gives the wrong answer. The check
is now one, and the test for it is on exactly that combination.

**There are seven new commands, and that is not a bloating.** "Add a child", "a
step", "a card", "a task", "a participant", "a neighbour", "a branch" — each has a
`when` of its own, and in ⌘K two or three are visible at a time. Checked live: with
a task of a gantt the query "add" gives exactly one row — "Add a task". The name
here is the content itself: a card is looked for as a card rather than as an
"element".

**The sandwich replaced the "Documents" button.** It used to open a panel across a
quarter of the screen — for the sake of changing the document, that is, for the sake
of the most frequent thing done with the library. Now the icon opens a menu with the
list (the present one with a tick), a "New document" and a row for the panel itself
(<kbd>⌘B</kbd> works as before). The panel stayed what it was: the place where
documents are renamed, laid out into projects and deleted. The list does not grow
longer than eight rows — the rest is honestly named by a number and looked for in
the panel or in ⌘K.

**The "Add ▾" was deleted from the top panel.** The seven types are in the rail as
icons now; to leave a text menu with exactly the same contents next to it would mean
making two doors into one room. The panel has seven buttons instead of eight, and the
first of them is now an icon.

**What it cost.** The rail takes up 38 pixels of the left edge (48 under a finger)
and lies over the canvas without pushing it apart. In a low window it butts into the
edge of the screen and scrolls, like the top panel; the minimap is shifted to the
right of the rail — otherwise in a window below 530 pixels they would overlap. There
are no captions in the rail at all: an icon and a hint under the cursor. For seven
types that is tolerable — they are recognisable by their shape — but were there
fifteen, a search would have to be introduced, like the "+" at Whimsical.

## What this was paid for with

**The size.** The primitive of the menu and the registry are about 3 KB gzip; the
layout of the slots will replace the sheet of strings in `refreshCtx`, so the net
growth is smaller. At the present 44 KB that is tolerable.

**A click instead of a button.** Everything that drives off into a fold will become
one press farther away. Whimsical measures that by the event
`toolbar-submenu-abandon` — and properly the rule "no more than twelve slots" has to
be checked on oneself rather than derived from taste. While there is nothing to
measure with, we insure ourselves with shortcuts: the shapes have
<kbd>1</kbd>–<kbd>7</kbd> already, the structure <kbd>Tab</kbd>, <kbd>Space</kbd>,
<kbd>⌘D</kbd>, and in the menus they will be written down.

**The habit.** The direction of the tree and the form of the links will move over out
of the panel of a node into the "View" menu. That is exactly the place a person will
look for them out of old memory — so for a while they will not be found there. The
price is honest: right now they are an eyesore to everyone who does not use them.
