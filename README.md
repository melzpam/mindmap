# mindmap

A canvas for mind maps and algorithmic diagrams. The contents live in an ordinary
`.md` file, the edges are stretched as curves, and the branches open with an
animation.

Next to the canvas there is an editor of the source markdown: edit the text and the
diagram rebuilds on the fly; move the nodes and the text is rewritten. On the left
is a library of documents laid out into projects.

Zero dependencies at runtime. The whole page is **44 KB gzip** (40 KB of JS +
4 KB of CSS), and the source is ~7,500 lines of TypeScript.

**[A live demo](https://melzpam.github.io/mindmap/)** — the present `main`, built
out of this repository. Or locally:

```bash
npm install
npm run dev      # http://localhost:5190
```

## The contents are markdown

One file, several diagrams. A nested list becomes a map, and a `mermaid` block a
diagram. The file stays readable by eye and renders in GitHub and Obsidian.

````md
# Project launch

## Map

- Product
  - What we solve
  - Who for
- Development
  - Core
  - Interface

## Publishing algorithm

```mermaid
flowchart TD
  start([Start]) --> draft[Draft]
  draft --> check{Check passed?}
  check -->|yes| publish[Publication]
  check -->|no| fix[/Edits/]
  fix --> draft
  publish -.rollback.-> draft
```
````

The diagrams lie down on the canvas from top to bottom, in the same order as in the
file.

**Saving returns the file as it was**: only the lines of the diagrams are rewritten,
the rest of the text is left alone, and the names of the nodes (`start`, `check`)
are kept — the diffs stay readable. In Chrome "Save" writes right into the open file
through File System Access, and otherwise exports a copy.

### The types of diagram

| A block begins with | What comes out |
|---|---|
| a nested list | a map (mindmap) |
| a list under `kind=cards` | a panel of cards |
| `flowchart` / `graph` | an algorithmic diagram |
| `mindmap` | a map in the native syntax of mermaid |
| `sequenceDiagram` | a sequence diagram |
| `gantt` | a plan of work by dates |
| `kanban` | a board of tasks by columns |
| `journey` | the path of a user with a curve of the mood |
| `flowchart` with a `subgraph` | lanes (swimlane) |

The lanes demand no syntax of their own: a `subgraph` is what a swimlane in mermaid
is drawn with today anyway. The columns are counted as the layers of a graph, the
rows are taken from the groups, and the links cross the lanes calmly.

A catalogue of the other 50 types and a teardown of the system of styling are in
[docs/diagram-types.md](docs/diagram-types.md).

### What is understood out of mermaid

The directions `TD`, `LR`, `BT`, `RL`. The shapes:

| The record | The figure | The meaning |
|---|---|---|
| `A[Text]` | a rectangle | a process |
| `A(Text)` | a rounded one | a block |
| `A([Text])` | a stadium | a start / an end |
| `A{Text}` | a rhombus | a fork |
| `A[/Text/]` | a parallelogram | an input / an output |
| `A((Text))` | a circle | a merge |
| `A{{Text}}` | a hexagon | a preparation |

The links: `-->` `---` `-.->` `==>`, and the captions in both forms — `-->|yes|`
and `-- yes -->`. Cycles, merges and edges across a level are supported.

### What is untouched comes back word for word

We read more than we write. The parsing understands the `after a1` of the tasks of a
gantt, columns aligned with spaces, the chain `s1 --> s2 --> s3`, both forms of the
caption on a link, the identifier of a root `root((Product))`. The writing does not
know all of that: it would put a computed date in place of the `after a1`, break the
chain into separate links, and reduce a caption to one form.

So only what was edited is written. At the parsing every block remembers its own
lines and its own canonical form; at the saving the second is checked against the
present one. If they match, nobody touched the block, and its source lines go into
the file, with all their indents and abbreviations. If they diverge, the block was
edited, and it is written anew, by what the writing can do. To open a file and save
it is to change not a single character in it; that is checked by a test on the demo
document, where all such cases are gathered.

## The editing

The diagrams are edited right on the canvas rather than only in the text. Any change
is reflected in the markdown at once — "Save" writes the file back.

**A map**

| | |
|---|---|
| <kbd>Tab</kbd> | a child node |
| <kbd>Enter</kbd> | a neighbouring node |
| <kbd>⌥Enter</kbd> | a node ABOVE this one: the present one with all its subtree goes deeper |
| <kbd>Space</kbd> | fold / unfold a branch |
| <kbd>⇧Space</kbd> | fold the sisterly branches — a focus on one's own |
| the circle at the edge of a node | the same with a mouse; on a folded one the number of hidden nodes stands |
| dragging that circle | a link to any other object of the canvas |
| dragging the root | the whole map travels the canvas, like a sheet |
| the arrows | navigation over the tree |
| the colour fold in the panel | the colour of a branch and the stroke of its line |

The circle hangs on the side the children grow towards, and behaves differently in
two states. At an unfolded branch it is a hint: it is visible under the cursor and
at a selected node, and the rest of the time it is not there. At a folded one it is
a state of the diagram: always visible, filled with colour and showing how many
nodes will unfold. With a finger there is no hover, so there it is always visible.

**The root is dragged, and it drags the map.** Inside the tree the root has nothing
to change: no parent to leave, no sisters to stand between — so a press on it used to
begin nothing at all, and the map could not be moved off the column it was born in.
Now it begins what a press on a sheet begins: the whole block travels, and the place
it is let go in goes into the file, `<!-- mm: at=120,-40 -->` on a line of its own
above the block. A block with a place falls out of the column and the column closes
over it, exactly as it does for a sheet — that is one rule, not two, and the blocks
below will move up when the map leaves them.

**And every other block is dragged by its heading.** A map has its root and a sheet is
all body; a diagram, a table, a board, a sequence, a code block have no such part — a
node of a diagram travels alone, a row of a table and a message of a sequence are not
dragged anywhere at all, and a block that was created on top of another could not be
taken off it. The heading is the one thing on the canvas that is the BLOCK rather than
something inside it; it stood for the whole block already, as the end of a link and as
the way into the block's menu. Now the block is dragged by it, into the same `at=` in
the file, and the cursor over it is the open hand. A click still opens the menu: which
of the two a press is, is decided by the few pixels of the drag threshold, and until
they are passed the pointer is deliberately not captured — a capture makes the browser
fire the click on the element that holds it, the canvas, and the menu would stop
opening.

The shape of that line is not a new one: `<!-- mm: kind=links -->` has stood above its
block since links appeared. A sheet keeps writing its place inside its own marker, in
the first line of the quote, among `w=`, `h=` and the colour — all of them are about
the same sheet, and a second line saying the same thing would start disagreeing with
the first on the very first move.

Folding and unfolding everything at once, and everything deeper than the selected,
are rows in <kbd>⌘K</kbd> and in the menu of a diagram. A folding is a state of the
view: it is not written into the file, like the direction of a tree.

**The colour of a branch and its line.** The colour is inherited by the subtree: the
nearest one set up the tree paints, so one can paint both a whole branch and one
sub-branch inside it. The line to a parent is sometimes solid, sometimes dashed and
sometimes thick. Both properties live in one fold of the panel — they are two
properties of one thing — and both drive off into the file in one marker at the end
of the line:

```markdown
- Risks <!-- mm: color=clay line=thick -->
  - The deadline
```

For markdown it is a comment: in GitHub and Obsidian it is not visible, and the
diagram reads as an ordinary list. The same boundary as at `%% pos` inside mermaid.

The form was taken from [markmap](https://markmap.js.org/docs/magic-comments), where
the same device is called a "magic comment" (`<!-- markmap: fold -->` on an item of a
list). A namespace and `key=value` cost a few superfluous characters, but they read
with no documentation, do not collide with somebody else's comment in somebody else's
document, and leave room for the next keys.

**A diagram**

| | |
|---|---|
| <kbd>Tab</kbd> | the next step with a link |
| <kbd>Enter</kbd> | a branch next door — from the same predecessors |
| <kbd>1</kbd>–<kbd>7</kbd> | the shape of a block |
| dragging the circle at the edge | a new link; onto an object of another block — a link across the canvas; into emptiness — a new step |
| a click on a line | select the link |
| dragging the circle on a link | a bend point: a pale one adds, a bright one moves |
| a double click on a point | remove the bend point |
| <kbd>Enter</kbd> on a link | a caption |
| the arrows | to the nearest node in that direction |
| the panel above a node | the shape, the colour, the alignment, the deletion |
| the menu of a diagram | the direction of the flow, the layout, "Remove the emptiness" |
| the rail on the left | a new block of any type at the end of the file; a sticky — where one presses |
| the picture in the rail | a file from the disk, as an object where the cursor is |
| the connector in the rail | a press on the first object, a press on the second — a link between them |
| a file dragged onto the canvas | a sheet with that document, in the very place of the drop |

The arrows in a diagram look for a neighbour in a cone of forty-five degrees rather
than strictly opposite: opposite there may be nobody, while by eye a person sees
"that one there, to the right and above" anyway. A deviation sideways counts as twice
as dear as a movement forward, otherwise "to the right" would take one off
diagonally.

"Remove the emptiness" is for a manual layout: after a couple of steps have been
deleted a hole is left, and the layers come together to the standard gap. The
automatic layout does not need that, it rebuilds itself. Nothing moves across the
axis: there the order is yours rather than ours.

**A table**

A markdown table is drawn as a table — a grid rather than a list. It needs no syntax
of its own: the heading, the separator, the rows, all as in the file. A cell is a
node, so the editing of the text, the selection and the deletion work by the same
means as everywhere, and <kbd>Tab</kbd> adds a whole row: a table with a hole in a
row is not written back without inventing empty cells.

The separator (`|:---|---:|`) is kept as it was — the alignment of the columns is
written in it, and to rewrite it with our own hyphens would mean losing a `:---:`. An
escaped `\|` inside a cell does not divide the cell.

The width of a column is set by the widest cell, the height of a row by the highest,
and the cells stand flush: unlike a board, where a cell is a container for a stack of
cards, here a cell is one caption, and gaps would only drive empty space.

**The look out of the document**

The skin, the styling, the direction of the tree and the form of the links are
remembered in the browser — that is a state of the view, and it is not written into
the file. But there is a price to that: opening the same file in another browser, a
person gets a different map, and sending it to a colleague, they cannot convey that
at theirs the tree grows downwards.

So a document **may** say how it was intended:

```markdown
---
mm:
  theme: classic
  grow: v
---
```

It is optional and only at the opening: after that one looks as one wishes, and the
next edit of the text does not bring the look back — otherwise the theme could not be
switched on such a document. It is not written into `localStorage`; there the choice
of the person stays, the one they will return to on a document with no settings of
its own.

There is no full YAML here: exactly `mm:` and the five keys indented under it with
values out of a list are read. Other people's keys in the same block are left alone
and not lost, and unfamiliar ones under `mm:` give a remark.

**`title: canvas` — the document's heading over the picture**

```markdown
---
mm:
  title: canvas
---

# Company Brain

How data reaches a person: from the request to the answer.
```

The `#` heading of a document lives in the strip above the canvas, where it names
the document among the others. A poster has a heading of its own, and `title:
canvas` puts it there: the heading in the serif of the style guide, over the top
left corner of the content, and the words written under it beneath that. "Fit
everything" counts them in, the picture out of a diagram carries them, and unlike a
diagram's caption they do not keep a screen size — they are part of the picture and
shrink together with it, as they would on paper.

The words under the heading become the lead **only** with this key. Without it they
are what they have always been: a remark on the block right under them, or nothing at
all if somebody else's `##` stands between. Nothing in a document written before this
key existed changes by a letter, and the file is not touched either — the heading and
the lead are read from where they were written, and written back there.

**The remarks of the parsing**

A marker is easy to write with a typo — `colour` instead of `color`, `line=wavy`,
`%% pos a ten 20`. Such a line used to vanish silently, and a person decided that the
capability simply was not there. Now the parsing gathers what it did not understand
and writes the number into the summary next to the counters: "9 diagrams · 80 nodes ·
66 links · 1 remark". A press on the summary unfolds the list.

Louder is not possible: these are not errors, the file stays valid and is drawn.
Quieter is nowhere to go: silence here is indistinguishable from a breakage. One and
the same remark on twenty lines counts as one — that is one typo rather than twenty.

**Three stylings**

"Cards" is a node in a frame. "Branches" is text with no frame, with the line
separately. "Classic" is what markmap is recognised by: a branch comes into a node
and **continues under its caption** in the same colour and the same thickness, and
then the branches to the children come out of the end of the underline. So a map
reads as a branch with words written along it rather than as captions joined by
lines.

The technique: an edge enters not the middle of a face but the bottom of the caption,
the underline is drawn by a `border-bottom` of the same colour, and the thickness
decreases with the depth — `1 + 3 / 2^depth`, that is, 4, 2.5, 1.75, 1.4. That is
more than twice as thin as in "branches", and not out of taste: there the line goes
**between** the nodes, while here the same one passes under the caption, and the
former nine pixels would read as a fill.

The themes at ours stay CSS classes rather than objects with functions of drawing, as
at markmap. At theirs a theme has to be data, because it draws the nodes itself, in
SVG; at ours a node is DOM, and the layout of the text is done by the browser. For us
a class is that very "taking the theme out into data", only by the means of the
platform.

**A block of code**

A fence ``` ``` ``` that is not out of mermaid is drawn as a block of code: the text
as one node, monospaced, with a frame. The markup inside is not parsed at all — an
asterisk in code is an asterisk rather than italics — and into the file the code comes
back word for word together with the language out of the opening line: in it every
space matters.

From here it is also visible what a note is: a fallback path for everything the canvas
does not draw yet. A table and code it has learnt to draw, and they have left the
notes; a paragraph and a quote stayed. The boundary is movable, and that is fine.

**Boards, a gantt, a sequence**

| | |
|---|---|
| <kbd>Tab</kbd> | the next card, task or participant |
| the panel of a node | the marks of a gantt (`done`, `active`, `crit`, `milestone`), the score of the mood in a journey |
| <kbd>Tab</kbd> on a link | the next message between the same participants |
| the panel of a link | the caption, a dashed line for an answer |

At diagrams the vertical means nothing, so links are not dragged there — only in a
sequence, where the order of the messages is the meaning of the diagram itself.

**A tablet and a phone**

With a finger everything the same is available. The browser sends for a finger the
same pointer events as for a mouse, so the selection, the dragging and the links
started working with no changes. Three gestures are made separately — instead of what
does not exist on a touch screen: the wheel, the <kbd>⇧</kbd> and the double click.

| | |
|---|---|
| a finger over the background | a pan |
| two fingers | the scale and the pan at once |
| a tap on a node | select it |
| a double tap | an edit of the text; on a link a caption |
| a long press on a node | add to the selection, and without taking the finger off, drag the group |
| a long press on the background and a pull | the rectangle of a selection |

The small buttons on the canvas — the pluses at the brim of a node, the bend points of
a link, the grips of messages — have a threshold of a drag of their own under a finger:
25 pixels instead of the usual 12. A finger on a button wanders, and that must not
cancel a press: a tap on a plus that had slid fifteen pixels used to add nothing —
neither a node nor a neighbouring sheet — because it read as the beginning of a drag.
The threshold of a mouse is as before, five pixels: on a button it does not slide.

Only the targets become larger: the buttons of the panels, the zone of hitting a link,
the edge of a gantt bar. That is decided by `pointer: coarse` — by what one works with
rather than by the width of the screen: a tablet as wide as a laptop is touch anyway,
and a mouse is sometimes connected to a tablet. For the same reason the hover is
described inside `hover: hover`: on a touch screen a `:hover` sticks after a tap, and
a node stays highlighted.

On a phone the top panel and the panel of a node scroll sideways instead of crumpling,
the markdown editor opens full-screen, and the hint at the bottom shows the gestures
instead of the keys and is put away with a tap.

**In common**

| | |
|---|---|
| <kbd>F2</kbd> | edit the text of the selected; with a mouse — by one click on the node |
| <kbd>⌘C</kbd> / <kbd>⌘X</kbd> / <kbd>⌘V</kbd> | copy, cut, paste — as ordinary markdown |
| <kbd>⌘D</kbd> | duplicate; a sheet together with its block, with a shift of 24 |
| <kbd>N</kbd> | a new sheet under the cursor, at once in an edit |
| <kbd>⌘⌫</kbd> | remove a step, sewing the chain: the incoming links move over to the outgoing |
| <kbd>⌘F</kbd> | a search over the text of the nodes in all the diagrams |
| <kbd>⌘B</kbd> | the library of documents |
| <kbd>=</kbd> / <kbd>-</kbd> | the scale, by a step of a quarter, about the middle of the canvas |
| <kbd>0</kbd> | the scale back to 100% |
| <kbd>F</kbd> / <kbd>⇧F</kbd> | fit everything · fit what is selected |
| <kbd>⇧?</kbd> | the hints about the keys |
| <kbd>Esc</kbd> | drop a drag that was begun and bring things back as they were |

## The library of documents

The sandwich in the top panel opens the panel of documents (<kbd>⌘B</kbd>) — a button
that looks like a store opens the store. Beside it stands where one is in that store:
**the project / the name of the document ▾** and a star. The project is a button and
leads to the panel; the name is a button and under it lie all the deeds — rename (a
double click on the name does the same), the star, duplicate, move to a project,
delete, and at the foot the row "changed ...". Those are the very rows of the panel's
own row menu, asked of the library, so that two lists of what can be done to a document
do not diverge by the third change.

The star is the shortest road back: in a library laid out by projects the two or three
documents one returns to daily are scattered among them, and the starred ones stand in
a group of their own at the top of the panel. A starred document stays in its project
as well — a star is a second way to it, not a move.

The panel on the left is the same list, but laid out into projects, and there documents
are created, renamed, moved, duplicated and deleted. All of it lies in the browser, in
`localStorage`; a document is written there half a second after the last edit, so a
reload loses nothing — that is especially important on a phone, where there are no file
dialogues at all.

**The panel comes out and takes room of its own**, the same way the editor's window does: it glides
out from the left edge, the canvas glides with it, and the camera is recounted for the new width, so
the same strip of the world stays on the screen, drawn smaller, instead of its left part going under
the panel. Measured on 1200 × 800: the canvas 1200 → 960, the scale 0.16123 → 0.12898 — exactly
960/1200 — and the visible world 7442.86 wide before the panel, with it out, and again after it had
gone, the camera returning to the very numbers the opening found. With the editor's window on the
left the two stand in a column and travel as one: on every frame of the glide the panel's right edge
is the window's left one, and the window's right edge is the canvas's. On a phone the panel covers
the canvas whole and there the camera is left alone — nothing is kept in sight behind it. Remembered
open, the panel is simply there from the first frame: a journey on every load would be a journey to
sit through, and the fit at the end of the startup already counts the room the panel has taken.

A project's row has a menu of its own under the same three dots: rename it, walk it up
or down the list, delete it. Deleting takes away the grouping and not the work — the
documents come back to the common list.

Beside "Project" at the foot of the panel stands "Separator": a line across the list,
with a caption when one is given to it and bare when it is not. It is a project that
holds nothing — it lies in the same list, under the same kind of identifier, and is
renamed, moved and deleted by the same menu; nothing is moved into it and nothing is
counted in it. A list of its own would have had to carry a copy of the projects' order
to say where the line stands. A separator made last stands at the foot, where it
divides nothing, and that is why the rows learned to walk at all: "Move up" and "Move
down" put a separator — and a project with it — in its place.

The name of a document is not kept separately: it is the first heading of its text. A
rename edits the heading itself, otherwise the list would show one thing and the
document would begin with another.

The projects are not written into the markdown — they have nowhere to live there. That
is the same boundary already drawn for the skin and the folded branches: the state of
the application lives apart from the contents of the file.

The star is not written into the markdown either, and for the same reason: it is the
application's state. It lies in the index beside the project, and an index without it
needs no migration — the key is simply not there.

On that side of the boundary there are eleven settings: the skin, the styling, the
direction of the tree, the form of the links, the minimap, the skin of the export, the
grid, the response at a snap, the panel of documents, the hint about a gesture and the
five latest commands of ⌘K. All of them are declared in [prefs.ts](src/prefs.ts) once
each — the name, the permissible values and the one the application opens with for the
first time; the first value of the list is that "for the first time", so that one
cannot forget to renew it. Somebody else's value in the store is not an error: anybody
could have put it there, and the default takes its place.

**An open file is read through again.** If a document is opened out of a `.md` (where
the browser can do that), the canvas checks the timestamp once every second and a half
and picks up other people's edits — from a neighbouring editor or from an agent the
file was given to. The camera is not touched at that: it is visible how the edit lands
in the same place. Whimsical built a whole MCP server for the sake of that; at a
document that lies on the disk as text anyway it is thirteen lines.

## Copying and pasting

The clipboard has no format of its own. A copy of a piece of a document is markdown
too: a branch of a map drives off as a list, and a piece of a diagram as a mermaid
block. So what is copied is pasted not only back onto the canvas but into any editor,
and somebody else's list or a diagram out of somebody else's README can be pasted in
here.

The pasting looks at what is in the clipboard and what is selected: a list with a node
of a map chosen becomes its children, a diagram a new block at the end of the file, and
plain text nodes by its lines.

## The search

<kbd>⌘F</kbd> searches over the text of the nodes in all the diagrams at once,
highlights what is found and flies from match to match. A folded branch on the way
unfolds by itself, and the camera travels exactly far enough for the node to end up on
the screen.

## ⌘K

One field for everything: the commands, the documents and the nodes in one list with
groups. An empty field shows the last thing used — that is exactly what makes it quick:
in half the cases what one needs is at the top already and there is nothing to type.

The field has no logic of its own, and that is the point. The commands are taken out of
the same registry that fills the top panel and the menus, the documents out of the
library, the nodes out of the open document. ⌘K cannot diverge from the panels, because
there is nothing to diverge from.

With the keyboard the rule is the same. The shortcut of a command is written once, and
that same string catches it: `keys: '⌘D'` is parsed in [keys.ts](src/keys.ts), and the
handler of the presses asks the registry whose key this is. While the binding lived as a
separate `switch`, two records about one thing diverged: ⌘D, ⌘F, ⌘A and ⌫ worked, but
there were no commands with such names, and ⌘K did not find them. Two consequences
follow. Sharing a key by a condition is lawful — six different <kbd>Tab</kbd>s live in
six kinds of block — while standing on one unconditionally twice is not possible: the
registry will not assemble, and the application will say who has taken the key already.
And an inapplicable command does not take the key away: <kbd>⌘D</kbd> with no selection
goes to the browser, and a digit in a map stays a digit.

The selection is the pure function [rank](src/cmd.ts): a match at the beginning of the
string weighs more than one at the beginning of a word, and that more than one inside a
word. Subsequences ("nd" → "New diagram") are tempting, but on short words they give
rubbish; instead of them a command has synonyms, where what people type as an extension
lies. The case of the letters does not get in the way.

What is not in the list: the folds of the panels — their contents are in the list anyway,
a row per thing — and the sixteen colours: a palette is chosen with the eyes rather than
by a name.

## The lower panel

In the lower left corner: **undo** and **redo**, the **steps back**, the scale —
**−**, the per cent, **+** — **fit everything**, and the **question mark** with the
hints about the keys. Everything there is pressed rather than read, which is why it
stands apart from the upper panel: the upper one is a row of names that changes with
the document, this one is eight marks that never move.

The per cent is a button too: it opens "fit everything", "fit what is selected", the
steps 50, 70, 100, 150, 200% and the switch of the minimap. The scale is changed about
the middle of the canvas and not of the window — with an open panel those differ by
half its width, and the diagram would creep aside at every press.

**The steps back** is not a history of versions: the steps live in memory and die with
the tab. The menu shows the last eight and names each by the line it changed, with the
markup taken off — "Risks", not `- Risks <!-- mm: color=clay -->`. A row goes back
exactly as many steps as it promises, and the redo stays right.

**The hints about the keys** used to lie in the corner of the canvas always — nearly
half the height of the window, read once. Now they are under the question mark and are
asked for. On a touch screen the button is not there: there the hints are about the
gestures, they are shown by themselves and a tap removes them for good. On a phone
there is no lower panel at all — the lower edge belongs to those hints, the scale is a
pinch, and the undo is in the upper panel.

## The minimap

In the lower left corner above the lower panel is the whole document and the frame of what is on the screen
now. A click moves the camera, a drag leads it along. It is shown when the contents have
stopped fitting the screen, and hides when they fit again: the row "The minimap" in the
"View" menu switches it off altogether. On a phone there is none — every pixel is dear
there, and a pan with a finger costs nothing anyway.

The nodes are drawn as one `path` string per diagram, and that only up to eight hundred:
beyond that the separate nodes merge anyway, and the bounds of the diagrams are shown
instead. At a movement of the camera nothing but the frame is recomputed — a pan costs
the same as it used to.

## The way back

The canvas has no edges, and a pan can carry the whole document off the screen: what is
left is a grid, and nothing on it says which way the work went. Then a button appears
beside the lower panel, in the row with it — **Zoom to content**. That panel is where the
camera is steered from already — the per cent, the scale, "fit everything" — and the way
back belongs with them; on a phone, where the lower panel gives way to the hints about the
gestures, it stands under the upper panel, on the right. A press on it is the press of
<kbd>F</kbd>, and with something selected it goes to the selected, as "fit the selected"
does. The question it is shown by holds no guesswork: not one of the nodes the screen
draws overlaps the visible rectangle of the world — a folded branch does not count, the
same way it does not count on the minimap. A document with nothing in it never shows the
button: there is nowhere to go back to.

The thing itself is tldraw's "back to content" and FigJam's "recenter". From tldraw comes
the detail worth taking: the check goes over the nodes as they are and not over the ones
the drawing decided to keep. Those two were confused there, a selected node is never
thrown out of the drawing, and so for twenty months the button never appeared to anyone
who had something selected — and nobody noticed.

## A picture out of a diagram

Two buttons: **SVG** and **PNG**.

Our nodes are DOM and the links are SVG, so the browser cannot "save a picture" in one
movement. But it answers two questions honestly: where what lies and what colour it is.
That is what the export is built on — the geometry is taken by a measurement of the live
elements, the colours out of `getComputedStyle`, that is, exactly the ones on the screen
now, together with the skin.

The text is taken out word by word: every word is put where the browser showed it. The
wrapping of lines, the alignment, the bold and the struck through come out by themselves
— with no layout of the text of our own, which is usually what one pays for in exports
with crooked pictures.

**The skin of the export** is chosen apart from the one of the screen: "as it is", light
or dark. A dark picture in a light document looks like a hole, and to switch the whole
canvas over for the sake of one snapshot is a superfluous movement. The colours are
taken out of the live styles as before, there is no other source of truth for them; so
"export in the light one" literally switches the skin over, takes the snapshot and
switches it back.

**PNG into the clipboard** is next to the export as a file. A picture is more often
pasted into a conversation than put on a disk, and through a file that path goes in
three movements. The browser gives the clipboard only at an action of a person and only
on `https`; if it refuses, that is said rather than kept quiet about.

**Outside pictures in a PNG** now get through. The rasterising goes through an `<img>`
with the SVG in a `blob:`, and from there somebody else's address is another origin for
the browser, and the picture simply vanished. Before the assembling they are fetched
with `fetch` and glued in as a `data:` string; one that was not read stays as it was —
better that one picture not get through than that the whole PNG not assemble.

**A PNG does not butt into the ceiling of a canvas.** The browser does not complain
about that ceiling — it silently gives out an empty picture, and on iOS the export
vanished just so. Now the scale goes down a ladder: double, single, fitted to the safe
ceiling — a side of no more than 8192, an area of no more than 4096². Every step is
checked by deed: the last pixel is written into the canvas and read back, because a
refusal of the browser is visible only so — it throws no exception but silently gives
out emptiness. The first one that passed is taken, and if it is not the double scale,
that is said in the row of the response.

Measured on the demo document (5368 × 8508 at one scale): in Chromium on a laptop even
the double one passes — 10736 × 17016, 183 megapixels — so there the ladder is not needed
at all. It is needed where the ceiling is real: at the area of iOS that is exactly those
4096², and the demo document reaches them only at the third step, 0.61× — 3253 × 5156,
16.8 megapixels. Before, the export used to give out an empty file in that place.

**A pause before the drawing in Safari.** WebKit calls the `onload` of a picture before
the fonts inside the SVG have loaded ([webkit 219770](https://bugs.webkit.org/show_bug.cgi?id=219770)),
and a fallback typeface got into the PNG. Before the drawing 250 ms of waiting were
added — exactly their cure, with the same honest caveat that the device is fragile and
there is nothing better. We wait only in WebKit: in the other browsers there is no error,
and there is no point in delaying the export.

**The styling**

Two rows of the "View" menu. "The skin" switches the light and the dark paper, and "The
styling" the look of a map: cards, or branches, where the text goes with no frames, the
colour is taken from the branch of the first level and inherited by the subtree, and the
thickness decreases with the depth.

The colours are set by semantic roles (`paper`, `ink`, `muted`, `soft`, `accent`, `rule`,
`link`) rather than by values: in `style.css` there is not a single hex outside the table
of tokens. The roles, the thresholds of contrast, the tokens of the stroke and the step
of the grid are taken out of the system [diagram-design](docs/diagram-types.md) — and
from there too the rules "there are no shadows", "one accent" and "the paper is warm, not
white".

`npm run check` runs the check of the types, the contrast and the tests; `npm run build`
calls it before the build. The types and the tests go through bun, so the workflow of the
demo installs it at a pinned version, the same way the dependencies come out of the lockfile.

## A panel of cards

The kind of picture an architecture is explained with: a tinted box with a title, and a
row of cards inside it, each a heading with a few lines under it. In the file it is a
list under a marker:

````markdown
## The access gateway

<!-- mm: kind=cards color=mustard -->

one door and one control point

1. **Reading the request**
   Who asks: the account, the department, the post. What for
2. **Routing**
   Which aggregates answer the question
3. **The judge**
   Checks what was collected against the post, the rights and the purpose

- **The access policy** — the role, the post, the kinds of data
- **The journal** — who asked, what for, which sources
````

**Not one rule of its own is invented here.** Every one is a reading of ordinary
markdown, so the panel stays a list one can read on GitHub:

| The writing | What it becomes |
|---|---|
| the paragraph after the marker | the panel's sub-title, inside the frame |
| an item of the list | a card |
| the bold lead of an item | the card's heading; the `—`, `:` or line break after it is swallowed |
| everything else in the item | the card's body |
| an ordered list | cards with 1, 2, 3 … in a circle |
| numbers after bullets, or back | a new row of cards |
| `<!-- mm: line=dash -->` on an item | that card's outline is dashed |
| `<!-- mm: color=clay -->` on an item | that card's own tone |

The two lists are the quiet victory of the format here: a panel of five numbered steps
with two wide cards under them is exactly an ordered list followed by a bulleted one,
and nothing had to be invented to say "a new row starts here".

**`line=` on a card means its own outline.** In a map the same key says how the branch to
the parent is drawn; a card has no parent and no branch, so the only line it has is the
one around it. One key, two readings, each the only one possible in its own block.

**A numbered list is prose until the marker says otherwise.** On its own `1. 2. 3.` in a
document stays what it has always been — the protection of everything already written:
panels appearing is no reason for somebody's list of steps to become a diagram.

**The cards of one row share a width and a height.** A row of boxes each fitted to its own
text comes out a ragged fence, and the eye reads that ragged edge as meaning that is not
there. The width is the panel's room divided between the cards of the row — so a row of
two has them wide, and both rows come out even. A row longer than five cards wraps rather
than running off the canvas: ten systems are five and five.

**The room is `w=`, in pixels.** Without it the panel takes as much as its longest row
needs at 240 pixels a card. Given one and the same `w=`, several panels standing one
under another come out as one poster.

**The sub-title is written where it was read** — between the marker and the list — and it
is the panel's own words about itself rather than a note: a note hangs by the heading as
a dot, this stands inside the frame.

**The heading is written bold only where there is a body** to tell it from. On a card of
one line the asterisks would be emphasis nobody wrote.

**A card is addressed by its heading**: `#the-systems--twenty-crm`, the ordinary anchor
`⌘L` copies. A list item has no name of its own in the file, and an address built out of
the body as well would be one nobody could write by hand — the same reason a sheet is
named by the first line of its body. So a link can point at one card of a panel, and two
cards of one panel can be joined to each other.

**<kbd>Tab</kbd> adds a card, not a child.** A card has no level below it, so the key, the
rail's button and the panel's "+" all put a neighbour beside the card they were asked
from. Its row is then numbered again from one: in the file the number is the place in the
row, and the badge on the canvas has to say the same thing.

### The margins

```markdown
<!-- mm: kind=cards color=mustard rail="Level 3" aside="Answers for it: the AI team" -->
```

`rail=` is printed in the left margin against the top of the frame, `aside=` in the
right one, with a rule in the panel's own tone down its left side. In `aside=` the word
before the colon is the note's own label and stands apart, in capitals — one key gives
the two-part note of the margin, and a second key for the label would be a key that
exists only because the first one was not read to the end.

Both are properties of the panel rather than two sheets placed beside it, and that is
the point: a sheet would have to be moved again after every card added, and the
alignment that carries the meaning would be kept by the eye and lost on the first edit.
Both are in the panel's bounds, so the fit, the export and the minimap see them.

**A marker's value may be a phrase.** Until now its contents were split on spaces, and
no key could ever carry one — while a margin is a phrase. A value in quotes holds its
spaces, exactly as in the opening block of a document, and a value with a space in it is
written back in quotes.

## Stickies

A sheet of coloured paper lying on the canvas. In the file it is a quote whose first line
is a marker:

```markdown
> <!-- mm: kind=sticky color=plum at=1240,-320 w=240 h=240 size=21 -->
> ### Marketing
> 1. ASO, SEO
> 2. Seeding on TikTok, Insta, YouTube
```

Why a quote: it renders everywhere and shows there exactly what it is, a comment is
invisible in a render, and the lists inside stay ordinary markdown. A fence would be shown
as a listing of code, and a heading `##` of its own would turn a board of twenty stickies
into a document of twenty sections. A teardown of all three variants is in
[docs/plan-sticky.md](docs/plan-sticky.md).

**A quote with no marker stays a note of a block**, as it was. That is the condition
without which the format could not be touched: not a single document already written
changed its meaning because stickies appeared.

**The place.** `at=x,y` — and the block falls out of the column: it stands where it was
put, and the column goes on as if it were not there. The same `at=` places any other
block too, only written above it rather than inside: a map is moved by its root, and
the line it writes is described in "The editing". With no `at=` a sticky stands in the
column in its own place by the file — a sticky written by hand reaches the canvas with no
coordinates demanded. A drag with a mouse rewrites the numbers; the snapping works by the
edges of the other blocks, because stickies are put in a row.

**The colour** is the same ten names of the palette, with a solid fill and light letters.
A hue at full strength cannot be taken: against light ink our ten hues give 2.9–5.6, that
is, half do not pass 4.5. So the paper is the hue multiplied by the fraction at which the
contrast with the ink is exactly 4.5: the fraction is its own for every hue, and all ten
papers hold a letter equally, differing only in their hue. The set is one for both skins,
and that is out of a measurement too: the paper gives 4.5 against the light canvas and 2.6
against the dark — it is visible on both, while to darken it for the dark skin would mean
drowning it in the canvas (1.7). `check-contrast.mjs` measures these ten pairs on a par
with the tokens of the skins, and measures them with that very function the application
paints the sheets with.

**Inside is real markdown**: headings, lists with nesting, paragraphs, a fence of code, a
quote. A nested list lies inside its own item rather than next to it, and the numbering is
counted by the browser. There are no tables and no diagrams inside: a diagram inside a
sticky is a block inside a block, another capability with another price.

Lines in a row are one paragraph with breaks, and a paragraph is ended by an empty
line. The indent between the paragraphs means "a new paragraph", and between the lines of
one paragraph it has no business: while it stood there, the showing went in a step of 40
where an edit of that same text went in a step of 36, and the text jumped as soon as one
poked it. Out of that same thing follows the promise of the section on the height: a text
of three lines takes exactly three leadings rather than three plus two gaps — otherwise
the fitting of the type would count by a height the scale does not have.

**The size.** A new sheet is a square of 240 × 240, and both numbers are written into the
file (`w=`, `h=`): an empty sticky has a size too, and it is put down before words appear
in it. The `h=` is a lower boundary rather than an exact size: text that did not fit it
pushes the sheet apart. The floor is 48 for either side.

**The size by a corner and by an edge.** A selected sheet has a circle at every corner,
and along every side a bar: pull one and the size changes. One grip is pulled, the opposite
edge stays in place, the proportions are free — the squareness of a sheet is only a default,
and a corner taken off by `+100, +40` gives 340 × 280. A corner leads both sides, an edge
one: at the right and the left the height stays as it was, at the top and the bottom the
width — and not "stays the same" but is not counted at all, otherwise a chance move of the
mouse across the pull would correct it too. The floor is the same 48 × 48: a grip taken past
the opposite edge does not turn the box over and does not drag the sheet off its place. The
ceilings are the same as at the format: 720 in width, 1600 in height, 400 at a sheet with an
embedded document. The type after a stretching is fitted anew — the box has become another,
and the fitting counts by precisely that. With the grid on, the grip stands on its step, and
<kbd>⌥</kbd> takes that off, as at a drag. Into the file go the `w=`, the `h=` and the `at=`:
a grip is pulled, and everything that changed by it is written. The middle of a side does not
go to a handle of the size — there is the "+", which has business of its own, below; the bar
of the edge flows around it from both sides.

**The padding is a fraction of the width** rather than a constant: 6 % of it, no less than
4 and no more than 20 pixels. The number is not ours, it is out of their code, and the sense
of a fraction is visible at the edges of the scale: a sheet of 48 pixels is not eaten up by
its padding (4, and 40 are left to the text), and a sheet of 720 does not sprawl with it
(20 rather than 43). It is counted by the browser — a `clamp` in the styles off the same
variable the width is set by: the padding enters the measurement of a sheet, and so has to
stand in the DOM before it rather than after.

**The height grows downwards** in steps of a line, when the text has not fitted even at the
smallest step of the type: the width at that never changes. The ceiling is 1600 — a sheet
four screens high is no longer a sheet; what did not fit even that goes under a blur of the
colour of the paper itself and opens whole in the same window the notes of a block are shown
by. A sheet with an embedded document has a ceiling of its own, 400: a document lives in a
file of its own and is read there, and on the canvas it is a preview. There is no scrolling
inside a sheet deliberately — the canvas itself scrolls with the wheel, and a nested scroll
on it is a trap.

**While the text is typed, the layout goes after it.** A node grows right in the DOM — a
sheet pushes apart downwards, a node of a map spreads out in width — while the handles of the
size, the bars of the edges and the pluses are counted off the model, and with no recounting
they stay in their former place: measured on a sheet of 240 × 240 — the text stretched the
paper to 497, and the lower handles fell 82 screen pixels behind. So on every frame of the
typing goes that same recounting an edit ends by, and the beginning of an edit is counted in
the same way: under the cursor goes the source, where the markers of the markup and the empty
lines between the paragraphs are lines of their own, so a sheet changes its height before the
first letter. Out of that same thing comes the live
automatic fitting of the type: a text that has outgrown the box grows smaller along the typing
rather than after it, and the exit from the edit has nothing left to change. Into the file the
growth off the text does not go: the `h=` is a lower boundary, and only a handle of the size
rewrites it.

**The type** is a `size=` as a step of the scale `13 · 15 · 18 · 21 · 27 · 36`. With no
record (or with an `auto`) the type is fitted by itself: the largest at which the text fits
the box — from 27 down to 13. The fitted one is not written into the file: it is computed out
of the text and the box, and in the file there is only what the person chose. A sheet with no
`h=` has no box, and there is nothing to fit out of: it is set in the smallest step.

**A new sheet is by the key `N`**, and it appears where the cursor is, at once in an edit.
The sheet lands with its middle under the cursor — by a corner it would drive off to the right
and down, past the place one is looking at; with the grid on the place is rounded to its step,
as at a drag.

**The button of a sticky in the rail** asks for a place: the chosen sheet drives after the
cursor — at full strength, by the same paper and the same type it will appear with — and stands
where one pressed. <kbd>Esc</kbd> or another button of the rail take the choice off, having
created nothing. The second press is needed by precisely it: at the key the cursor is on the
canvas already, while at the button it is over the rail, and there is nowhere to take a place
from — with no asking the sheet would drive off to the end of the document, and the camera
after it. A mode of "chose a tool — poke" is not here: we have rejected it once already (the
header of [rail.ts](src/rail.ts)), and this is not it — a tool stays switched on and makes a
second sheet, a third, while the chosen one lives until the first press. A right click on the
empty canvas does not ask for a place: it has named it already, and a sticky out of that menu
stands right in the point of the click.

**The panel of a sheet**: edit · `Document ▾` · `− Auto +` · the colour of the paper ·
`narrower` / `wider` · duplicate · delete. The type steps along the same scale and from the size that is
visible — even if it was chosen not by a person but by the fitting; the middle button shows
the present type and at a press returns the fitting. The width goes in steps of 48: from 240
it brings one exactly onto the floor in four presses. Buttons pressed in a row are one step
of the history: the size is fitted by eye, and an undo by one press would be useless.

**The "+" at the brim is an identical sheet next door.** At a selected sheet the middles of
the sides become dots with a plus, and a click on any of them puts down a neighbour: the same
colour, width and type, the same height — the one that is visible — a gap of **24** and an
alignment on the axis one pressed from. The new sheet is at once in an edit, and the words in
it are selected.

**A hover shows what will come out.** While the cursor is on a plus, the future sheet is
visible on the canvas whole — of the same paper, the same type and the same size, in its own
future place; take the cursor away and it has vanished. That is not a hint and not a ghost:
what is shown is the same `.mm-node` as at a real sheet, with the same values of the styles,
taken off the source one. The showing is needed precisely because the place of a neighbour is
counted not along a straight line from the brim: a taken one it goes round in steps, and
without it a press puts a sheet not where one is looking. The place for the showing and for
the creating is taken by one function, and that is fixed by a test. If the place is taken, the
candidate steps on by 24 until it is free; "taken" is also "closer than the gap", so a row
grown by presses from one sheet stays even: 0, 264, 528, 792. No edge appears at that: the
board is flat, and the structure at ours is set by the tree of a map rather than by stickies.
A DRAG from that same dot is another matter — it lays a link onto any object of the canvas
(see "A link between any two objects"): one handle, two gestures, as at a node of a map.

**A whole document inside a sticky** — a body of one link plus an `embed=yes`:

```markdown
> <!-- mm: kind=sticky color=teal at=600,-320 embed=yes -->
> [Ideas of growth](ideas-of-growth.md)
```

The addressing is the ordinary one, the same by which neighbouring documents are opened. The
depth is exactly one, the markers of an embedded document are taken off, and its own stickies
are shown as quotes. A document that has gone missing is visible directly, and the link in the
file stays: bring the document back and the contents will come back.

**Such a document is edited right on the canvas**, and what is edited is it rather than the
sheet: under the cursor goes its file — the service markers included, which the showing cuts
out — and the end of the edit writes that file back into the library. Into the canvas's file
nothing of it goes: there lies a link, and the contents live in one place. Every other sheet
looking into the same document is repainted by the same round. The keys are the ones every
sheet lives by: <kbd>Esc</kbd> drops the edit, a press outside it and <kbd>⌘Enter</kbd> write
it, and <kbd>Enter</kbd> breaks the line — what is under the cursor is a piece of a document,
not a label.

Three things follow, and every one of them is a price. **A renamed document takes its links
along**: a document is named by its first heading, so an edit of the first line renames it,
and every window on this canvas gets the new name — links out of other documents break, as
they break at a renaming out of the library. **The undo across two files is exactly one
step**: the step carries the former text of the document and puts it back through the store,
and further the history of the canvas does not go — a document is not a canvas, and its
history is not ours. **The last writing wins**: if the document was changed from the outside
while the edit was open — another tab, another sheet, an agent — it is written all the same,
the former version lands in that very step of the undo, and it is said out loud. A silent
loss is not allowed, and a silent refusal to write is not either.

**The record is set by the panel too**, by the button `Document ▾`, and the rows in it depend
on what the sheet is now. At a sheet of its own: "From the library…" — a list of the documents
without the current one — "A file off the disk…" and "Carry the text out into a document",
which makes a document out of the body and turns the sheet into a window into it; at an empty
sheet the carrying out goes away, because there is nothing to carry out, while to bring one in
is possible always, so the menu is never empty. At a window: "Open the document", "Another
document…" and "Unlink", which gives the contents back to the sheet as its own body and leaves
the document in the library untouched. The name of the document stands on the button itself,
so what a sheet looks into is seen without opening the menu. Into the file at that goes only
what was there before: the `embed=yes` and a row with a link
([docs/plan-sticky-md.md](docs/plan-sticky-md.md)).

**A file off the disk becomes a document too.** In the same fold stands the row "A file off
the disk…" — a `.md`, an `.opml` or a `.mm`, the same ones "Open a file" takes: the text goes
into the library, the sheet becomes a window into it, and the tie to the file breaks there.
That is said out loud rather than kept quiet: to re-read the file and to write back into it we
cannot. The name of the document is not invented either — the library takes it off the first
heading, and where there is none off the first live line, exactly as at every other document;
the name on the disk stays on the disk.

**A file dragged onto the canvas becomes a sheet in the place of the drop.** The place has been
named by the drop itself, so nothing is asked — the same rule as at the right click. The whole
canvas is not replaced by that, and that is a choice: "Open a file" in the panel is for
replacing, and it says what it does, while a drop points at a place, and a place is what only a
sheet has. Any file is intercepted, not only one we can read: the browser's own answer to a
dropped file is to open it in place of the page, and the canvas would be gone along with
everything unsaved. So an unfamiliar one gets a remark naming what is taken, and of several
files at once the first that fits is taken — a picture before a text, see the section
below. An undo takes the sheet out of the file and leaves
the document in the library — the same as at "Carry the text out": a document of the library is
not a part of this canvas.

## A picture on the canvas

A picture dragged onto the canvas becomes an object in the place of the drop: it is
moved, its size is changed by the corners, it is copied, deleted, and it goes into the
PNG and the SVG together with everything else. The same by `⌘V` out of the clipboard.

Three ways in, and they differ only in who names the place. A drop names it by itself,
`⌘V` takes the cursor's, and **the picture in the rail** opens a file dialog — there the
press was on the rail, which is no place at all, so the picture goes where the cursor
stands, and to the middle of the canvas when the cursor has not been over it. A right
click on the empty canvas offers the picture too, and there the place has been named by
the click (the same rule as for a sticky).

In the file it is a sticky with the paper taken off it — one value of a key that was
there already:

```markdown
> <!-- mm: kind=image at=1240,-320 w=360 h=240 -->
> ![A whiteboard](data:image/webp;base64,UklGRi…)
```

`kind=image` stands beside `kind=sticky` in the family of markers a quote can carry, and
everything below the marker means for a picture what it means for a sheet: `at=` is the
place, `w=`/`h=` the box, a drag rewrites the numbers. What goes with the paper is what
the paper gave: no fill, no inset, no shadow, no colour to pick and no type size to step
— the panel of a selected picture holds the copy and the delete, and nothing else. There
is no text in it to edit either: the body is a `data:` row, and a double press leaves it
alone.

**The picture lies in the file.** That is the whole point: the file alone shows the
canvas, the export needs nothing fetched, and a document sent to someone arrives whole.
The price is paid at the drop — the long side is brought down to 1600 pixels and the
picture is re-encoded as webp: a four-megabyte photograph becomes about a hundred
kilobytes of base64. A gif is left as it was, because a canvas would keep one frame of
it; where webp cannot be encoded the browser gives a png back, and that is fine.

**The box is written at the drop, from the file itself.** With `w=`/`h=` the object
stands right on the very first frame; without them it would be a line high until the
picture decodes. The long side of the box is 360 — one and a half stickies, larger than
a sheet of text and smaller than a wall; a picture smaller than that keeps its own
pixels, because enlarging it would mean inventing detail. Inside the box the picture is
fitted whole (`contain`), so a box dragged to other proportions letterboxes rather than
crops: what was dropped is shown, not an edit nobody asked for.

**The room is counted out loud.** `mm-doc-<id>` is one value in localStorage, the whole
origin gets some five megabytes. So every picture added says how many the document holds
and what it weighs, and when the store does jam the message names the same two numbers:
ten pictures are fine, a hundred are not, and that is better learnt before than after.
The way out, when it is needed, is a store of assets — and it is deliberately not here,
because it breaks "the file alone is enough".

**Only a picture, and only a picture's address.** `safeSrc` lets `data:image/` of the
four common types through and nothing else: a `data:` row can be a page too, and a page
inside the page is exactly the hole the escaping was written against. A link (`<a href>`)
is not widened by this — an address there is read by a person before the press.

## A link between any two objects

A sheet and a branch of a map, two nodes of different diagrams, a whole diagram and a
sheet — a line can be laid between any two things on the canvas. Inside one diagram
`A --> B` is that diagram's own edge, written in its own fence; what goes ACROSS the
blocks is a link, and it has a block of its own.

| | |
|---|---|
| the connector in the rail | press the first object, then the second — with one selected, one press is enough |
| dragging the circle at the edge of a selected object | a link; let it go on another object and it is laid |
| letting it go on a diagram's caption | a link to the whole diagram |
| letting it go in emptiness | nothing is created — in a diagram, a new step, as before |
| a click on the line | select it: the panel holds the caption, the style, the arrow, the swap and the deletion |
| the dots on a selected line | drag one and the line bends; a double click on a solid one takes the bend away |
| a double click on the line | a caption, without going to the panel |
| <kbd>⇄</kbd> in the panel | the ends change places: the arrow turns round without the row being retyped |

Two ways in, and the second one exists because the first is invisible. The handle a
selected object already shows does both jobs — a press lays a neighbour down, a drag
lays a link — and nothing on the screen says so. A gesture nobody is told about is not
a feature, so the rail has a connector: press it, press the first object, press the
second. With something selected already it is the first end, and the whole link is one
press.

**The link is visible while it is being aimed.** From the first end a dashed line
follows the cursor, and the object under it lights up as it does under a drag. It is
the same line the drag from a handle draws, and deliberately the same: the two
gestures lay one link, and a second kind of hint for it would be a difference
invented rather than found. Until the second press the line is a hint and nothing
else — the file is not touched.

What the connector is not is a mode. It is armed for exactly one link and disarms
itself the moment the link is laid, the moment a press lands on emptiness, or at
<kbd>Esc</kbd> — the same life as the sticky picked in the rail, and for the same
reason (the header of [rail.ts](src/rail.ts)): a tool stays switched on and makes a
second link and a third until it is switched off, and that we do not have.

A board card, a bar of a Gantt and a cell of a table have no handle, so a drag cannot
be STARTED from them; the connector can — it asks the canvas, not the handle. Let go
ON them a link could always be, and the swap turns the arrow round afterwards.

In the file it is a block of its own, and its rows are working markdown:

```markdown
## Links
<!-- mm: kind=links -->

- [growth](#ideas--growth) --> [Q1](#plan--a): blocks
- [the budget](#the-budget) -.-> [interviews](#hiring--interviews)
- [the whole plan](#plan) ==> [the report](#the-report)
```

Four things are taken from what was there and nothing is invented. **The address** is
the ordinary heading anchor — `#block` for a whole block, `#block--node` for a node in
it — the same one `⌘L` copies. **The arrows** are the three of a diagram: `-->` solid,
`-.->` dashed, `==>` thick, each without a head (`---`, `-.-`, `===`) and each with a
head at both ends (`<-->`, `<-.->`, `<==>`). **The
caption** stands after a colon, as on an edge. **The marker** is the format's universal
carrier. The gain over a comment is that on GitHub and in Obsidian the row renders as
two links one can click, and the anchors are real anchors.

**Namesakes are told apart by a number.** Two sheets made one after the other are both
called "New sticky" — the name of a sheet is the first line of its body — and the slug
of one name is one address. So the second of them takes `#new-sticky-1`, the third
`#new-sticky-2`, in the order of the document: the rule of a heading's anchor
everywhere, GitHub included, which keeps the row working in somebody else's reader too.
A block really called "Report 1" keeps `#report-1` for itself — the plain name is looked
for first, the namesake's number only after it. The same holds for two nodes of one text
inside one block.

**A sheet's name follows its text.** It is not written in the file anywhere: a sheet has
no heading of its own, so the name is the first line of the body and changes with it.
Give the sheet a heading of its own (the caption's menu) and the name stops being a
derivative — it is then the person's, and the body may say whatever it likes.

**The words of an end are the person's.** They are written once and are not kept in
step with the object afterwards: that is what a markdown link's text is for, and a row
may deliberately read "the budget" while pointing at a block named "Finance". A rename
is no reason to take those words away.

**An address that leads nowhere is a remark, not a breakage.** The link is simply not
drawn, and the summary at the top says "1 remark" — the same place a misunderstood
marker goes. The ends are text rather than references for exactly this reason: a
reference would have to be rebuilt on every parse anyway, and text survives a block
that is renamed back.

**The line is the diagram's own.** It is counted after every block has its place, from
the edge of one box to the edge of another, by the same geometry that draws an edge —
for the eye a link between two blocks and an edge inside one are the same thing, and
two shapes for them would be a difference invented rather than found. A route by hand
lives in a marker at the end of the row, `<!-- mm: bend=120,40;180,40 -->`; the
semicolon is not a taste — a marker's contents are split on spaces.

**The route is laid by the same dots an edge has.** A selected line shows a circle on
every point of its route and a translucent one in the middle of every stretch: drag a
translucent one and a point appears there, drag a solid one and the point moves, double
click it and the point is gone. One gesture for an edge and for a link, because for the
eye they are one line — and the only difference underneath is where the route is kept: an
edge turns its whole diagram to a manual layout, a link has nothing to turn, its route is
the only one it has.

**Two heads mean an exchange, not a direction.** `<-->` is mermaid's own token, so
the row renders everywhere as what it is and a reader of the markdown sees what the
canvas shows. The second head is the only difference: the line, the caption and the
route are those of any other link. There is no headless pair — `---` already says that
nothing points anywhere.

**Two links between one pair stand apart.** The request down and the answer up are two
rows, and both leave the same face of the same box: drawn as they are written they lie
on top of each other, one line with two captions over it. So a bunch — every link
between those two boxes, the way round not minding — is spread along the face it
leaves, by eighteen pixels about the middle, and about the same middle at the other end
so the lines do not cross on the road. The step is cut to the smaller of the two boxes:
on a card of forty pixels the full one would take the line off the face. The captions
slide too, each along its own line, or they would stand a step apart and be read as one
word. A route laid by hand is not spread at all — there the person said where the line
goes, and a point of ours would move what they laid.

**A folded branch takes the links of what it hides.** A fold moves nothing: the
nodes under it keep the boxes the layout last gave them, in a place where nothing is
drawn any more — so a link to one of them would point at a patch of empty canvas. The
end is counted instead by the node that holds the fold, the one carrying the number of
what is hidden. Unfold it and the link has its own end back: the row in the file never
changed, only the box it was counted by. Two ends inside one fold leave no line at all
— from an object to itself there is nothing to draw and nothing to say.

**The block itself takes no room.** It has no nodes and nothing to show: it is not
counted among the diagrams, it is not a slide in the presentation, and nothing snaps to
it. In the summary the links are named separately, and only when there are any.

## Other people's plans: OPML and FreeMind

A map is rarely begun from nothing — more often it has been drawn somewhere already. So
"Open a file" accepts not only a `.md` but also an `.opml` and a `.mm`: the formats XMind,
FreeMind, MindManager and Workflowy exchange in. A sheet and a drop onto the canvas take the
same three; only there a plan becomes a document of the library rather than the canvas itself.

Inside, both are one and the same tree of captions in XML: at OPML it is nested
`<outline text="…">`, at FreeMind `<node TEXT="…">`. The difference is the name of the tag
and the case of the attribute, so they are read in one pass
([src/outline.ts](src/outline.ts)) and turned into an ordinary markdown list, and then the
same parsing works with it as with our own file. There is no separate path for an import, and
that is the main thing: somebody else's format reaches the canvas without adding a single
concept to the model.

The link with the file is broken at that — the document becomes ours and will be saved as a
`.md`. Reading through again and writing back into somebody else's format is something we
cannot do and will not promise: in OPML and FreeMind there are no positions, no types of
block and no markup, so a writing back would quietly lose half the document.

A plan usually has one root and it serves as a heading — then its caption goes to the
document and the children become the branches; otherwise the whole map would turn out to be
one branch with a single node. A multi-line caption of FreeMind is reduced to a line, and an
empty one is skipped together with its branch: an item with no text in markdown is
indistinguishable from an empty line and tears the list.

**An export of OPML** is in the same "File" menu. Only maps go there: the heading of a block
becomes the root of its branch, otherwise in a plan with several maps one could not tell
where one ends and another begins. Diagrams, boards and a gantt do not go — no plan comes out
of them, and to invent a nesting for them would be to lie.

## The tests

```bash
npm test
```

414 tests written against `node:test`, with no test runner in the dependencies: the imports
in the source are written with the `.ts` extension, so a runtime reads it directly, and Vite
understands the same thing. `npm test` hands the files to bun, which implements the same
`node:test` API and runs the whole suite in 0.1 s where `node --test` takes 0.7 s. Not a line
of the tests is written for bun, so the very same files still run on node —
`npm run test:node` — and that is the way out if bun ever disagrees.

The types in the tests are checked together with the source: the `test` stands in the
`include` of the tsconfig. By itself that is not free — a runner only strips the types
without looking into them, and a test could call a function with the wrong arguments, doing
something other than what is written in its name. The built-in modules of node are described
in `test/node.d.ts` in exactly the volume the tests call them in: the project does not keep a
whole package of types for the sake of three imports.

What is checked first of all is **the reversibility of the format** — that the parsing and the
writing are the inverse of each other for every type of diagram. There is a subtlety here
that I was burnt on once: checking an output against an output is not enough. A piece the
parsing did not recognise at all is kept as it is, and the circle closes anyway. So almost
every test first checks the **parsed tree** against the source and only then runs the circle.

A separate layer is the regressions on errors found at work: the break of a list on a line of
continuation, the collision of uids at a repeated pair of nodes, the leaking of dummy nodes
into the file, the loss of a dashed edge with a caption, asterisks inside `code`.

The layouts are tested by invariants rather than by snapshots of coordinates: the nodes do not
climb over one another, a child is to the right of the parent, the layer of a descendant is
greater than the layer of an ancestor, a card lies inside its own cell, a cycle does not hang
the algorithm. A snapshot of coordinates would break at any edit of the gaps and would say
nothing about correctness.

The geometry of the links is checked the same way: the end of a line is obliged to lie **on
the very outline** of the figure, and the arrowhead to look along the tangent the curve ends
with. A separate test reads `style.css` and checks the table of outlines against it: the
`clip-path` and the counting of the boundary are duplicated of necessity, and diverging they
give only a crooked picture the code itself would not notice.

A pinch is checked by the same means: the parsing of a gesture is taken out of the handlers of
the events into a pure function, and two fingers are simply four numbers before and four
after. No browser is needed for that.

### The types

The types are checked by `bun check` — the type checker built into bun. It reads the same
`tsconfig.json`, follows the same `include` and reports the same errors as `tsc`, on all the
cores at once: 0.07 s against the 1.2 s of `tsc`, and that difference is most of what the
whole check used to cost. A reimplementation can diverge from the compiler, so the compiler
stays in the project and stays one command away — `npm run check:tsc`. If the two ever
disagree, `tsc` is right by definition: it is the compiler the types are written for.

Inside a script of the project `bun check` needs `--no-script`. Without it bun sees the
`check` script in `package.json` and runs that instead of checking, and the script would be
calling itself.

### The contrast

`npm run check` checks the contract of contrast: every role working as text must give 4.5:1
against its own paper in both skins, and every meaningful mark 3:1. The check reads the values
right out of `style.css`, so it cannot diverge from the styles.

**The rail on the left**

The strip of icons at the left edge answers one question: what can be put on the canvas now. At
the top are eleven types of block: a map, a diagram, lanes, a board, an exchange of messages, a
plan of work, the path of a user, a table, a block of code, a sticky, a picture. That group never changes, and that is no small thing: the
button of a type is aimed at without looking, and it would travel vertically at every change of
the selection. The picture is the one of the eleven that opens a file dialog rather than writing
a template: a picture cannot be made up, it is brought from outside — and it goes where the
cursor is, because a press on the rail names no place of its own.

Past a separator stands the connector, alone, because a link is of neither group: it is not a
type of block and not an element of the selected one, it belongs to two objects at once. It is
there whatever is selected — two objects are always enough for it, and the second of them is
named by the press that follows.

Below, past a second separator, are the elements of the selected block, and every kind of block has
its own: in a map a child, a neighbour and a node above this one, in a diagram a step and a
branch, on a board a card, in a gantt a task, in a sequence a participant. What does not happen
in this block is not in the rail at all: a grey button would take the same place and would
demand an explanation of why it is grey.

The rail is not tools in the sense of Whimsical: there are no modes here. A node at ours is a
line of the file rather than an object put down anywhere, and its place is given to it by the
structure. The one exception is a sticky: in the file too it lies where it was put, so its
button asks for a place by a press, and so does the connector. A tool neither of them becomes by
that: a tool stays switched on and makes a second sheet, a third, while what is chosen here lives
until the first press — or until <kbd>Esc</kbd>. Three things
can be added to a document — a block, an element inside a block, and a link between two
objects — and the rail is exactly them. A button does the same as <kbd>Tab</kbd>: the kind of element is chosen by one common
function [addKind](src/rail.ts), so the rail physically cannot offer a card where
<kbd>Tab</kbd> adds a step.

The composition is counted by [rail.ts](src/rail.ts) — the same kind of pure function of the
description of the selection as at the panel of a node, and the limit is checked exhaustively
in the tests.

**The panel of a node**

A click on a node opens a panel above it. The composition depends on what is selected, and is
never longer than twelve buttons: bold, italics, a ⋮ (code and struck through), a tick, a link,
add, delete and a "…".

There is no fold of a branch on the panel, although a place would be found for it. A minus next
to the plus read as a pair to it — "add and remove" — while what it removed was not the node but
the showing of the branch; at a folded node the icon became a second plus just like the first.
The folding is done by the circle on the node itself: it is visible while the node is selected
and says more than a button — by a number, how many nodes are hidden. In words the fold is
named in the "…" and in ⌘K, and by a key it is <kbd>Space</kbd>.

What there is a lot of hides in folds, and a button shows the present value: at a diagram that
is the shape (seven of them) and the colour (eleven), from two selected nodes the alignment, and
from three in it too the equal gaps. At a gantt instead of the shapes there are four marks, at a
journey five scores of the mood. In the "…" lies the duplication, and at a diagram the direction
of the flow and the return to the automatic layout too.

For a finger the composition is different: the stroke drives off into a fold whole, and in its
place stands the editing of the text — a double tap works, but on the panel it is not visible.

The composition is counted by [panel.ts](src/panel.ts) — a pure function of the description of
the selection, and the limit of twelve slots is checked by running all the combinations in the
tests rather than by eye.

**A link to a diagram**

<kbd>⌘L</kbd> puts a `[Heading](#anchor)` into the clipboard — an ordinary anchor of a heading,
which works in GitHub and Obsidian. There is nowhere to copy a link to a separate node of a map
to: an item of a list has no anchor in markdown, and such a link would die in somebody else's
reader. But inside the application `#anchor--the-name-of-a-node` is understood: a click on such
a link in the text of a node selects the target and brings the camera up, while in somebody
else's reader it simply will not find the anchor. The same boundary as at `%% pos`: for mermaid
it is a comment, for us coordinates.

Such a link is also **drawn as an arc** to its target: dotted, thinner and paler than a link.
That is the link between branches, written down with what markdown can do already. It has no
edge of its own and cannot have one — the edges of a map are set by the nesting of the list — so
an arc lives only on the screen. If the nodes are joined by the tree already, there will be no
second line: it would speak of the same thing.

**A link to a neighbouring document**

`[text](Parsing.md)` and the Obsidian wiki link `[[Parsing]]` (possible with a caption,
`[[Parsing|here]]`) open another document of the library. It is looked for by its heading, and
at a miss through that same anchor `slug`: people write both `Parsing a request` and
`parsing-a-request`, and mean one thing. In somebody else's reader the same link will open the
neighbouring file, that is, will do exactly the same thing.

The identifier of the library is not written into the file: it lives only in this browser and
outlives neither an export nor a sending. A name does outlive them. In the dialogue of a link
(the button in the panel of a node) there is a "From the library ▾" with the list of documents,
so there is no need to type a name by hand; a row of the list shows the name of the file itself
too, the one that will go into the text. When there are no other documents in the library, there
is no button at all: a grey button would demand an explanation of why it is grey.

A space in a name drives off into the file as a `%20`: `[An idea](Project%20launch.md)`. With a
live space inside round brackets a link stops being a link — it is seen neither by our markup
nor by GitHub nor by Obsidian — and the node would show bare markdown instead of a caption.
Going back, the name is decoded, so in the library "Project launch" is looked for rather than
"Project%20launch".

**The response at a snap**

On a phone a node snapped to a neighbour responds with a short click of the vibration motor
(`navigator.vibrate`). It twitches on the front — at the moment the snapping appeared, otherwise
the phone would hum the whole drag. The row is in the "View" menu, but only with a finger: with a
mouse it would promise what will not be. On iOS `vibrate` is not supported, and there it simply
does nothing.

**The right click**

On a node, copy, duplicate, delete; on an empty canvas, the same ten types of block as in the
rail, and a sticky out of that menu stands right in the point of the click: the place the right
click has named already. There is no separate surface here: the right click opens lists already assembled, so there
is almost no code in it.

There is no paste in the menu, deliberately: the browser does not let one read the clipboard
without permission, while <kbd>⌘V</kbd> works anyway. The copying, on the contrary, works — a
press on a row of a menu the browser counts as an action of a person; if it refuses all the same
(the window is not in focus, the page is not over https), that is reported rather than lost in
silence.

**The heading of a diagram**

The name of a block out of the file (`## Heading`) is drawn above the diagram on the canvas. The
size of the caption is one of the screen rather than of the world: reading it is needed most of
all on a general view, where the diagram itself is squeezed down to strokes — that way a document
of nine diagrams reads as a list of sections.

A size of the screen at that is obliged to be one of the screen **everywhere**, the lifting of
the caption above the diagram included. An anchoring by the lower left corner
(`transform-origin: 0 100%`) looks like the same thing and is right at a scale of 1, but that
corner lies the height of the caption below the point of the anchoring — and lies in pixels of
the world. At a fourfold zoom the caption drove off seventy pixels down, right onto the upper node
of the diagram. So the anchoring is by the upper corner, and the lifting is a `translateY(-100%)`
inside the `scale`, that is, in those of the screen already: the gap is exactly eight pixels both
at `z = 0.08` and at `z = 4`.

A click on the heading opens the menu of the block: rename (it is edited right in place, and in
the file the `##` line changes), at a diagram the layout (auto or by hand) and the direction of
the flow, and delete the diagram whole together with its heading. Those are the properties that
used to hang in the panel of a node only because there was no other place: the panel of a node is
about a node, and this is about a block.

The stroke and a link are ordinary markdown markup (`**`, `*`, `` ` ``, `~~`, `==highlighted==`,
`[text](address)`), so they stay in the file and are read everywhere. Only `http`, `https`,
`mailto` and internal anchors become links: the file could have been opened from anywhere, and the
text of a node gets into the markup of the page.

`<img src="…" width="120" height="80">` is the only HTML we let through, and only for the sake of
the sizes: a picture out of an `![alt](url)` is measured when it loads, and until then the node
stands the size of empty space, while with the sizes it stands right at once. We take exactly four
attributes — `src`, `alt`, `width`, `height` — and the size only as a number; everything else in
somebody else's tag is thrown away, otherwise it is a hole into the page.

The direction of the growth of the tree and the form of the links do not live in the panel of a
node: that is not a property of a node but a state of the view — in markdown they have nowhere to
live, and they are remembered next to the theme and the skin. So they are in the "View" menu, where
they are looked for.

**A multi-line node and ticks**

A node may take several lines: <kbd>⇧Enter</kbd> in an edit adds a break. In a sheet and in a
code block, where the text is many lines by its very nature, a plain <kbd>Enter</kbd> adds it
and <kbd>⌘Enter</kbd> ends the edit. In the file the
continuation is written as an indented line — that is an ordinary multi-line item of a list, and it
is read the same way everywhere:

```md
- A note
  the continuation is written as an indented line
```

A node can be made an item of a list of tasks — `- [ ]` and `- [x]`. A click on the little square
toggles the state, and what is done is struck through.

There is no list *inside* a node and there will not be: in markdown a nested list is the child
nodes, so "a list inside a node" and "the children of a node" are one and the same record. At
Whimsical they differ because a node there is a block of formatted text, while at ours a node and
an item of a list are one and the same. So instead of a list inside there are multi-line text and
ticks on the nodes themselves.

In the captions of diagrams a line break is written as a `<br/>`: that is the standard way of
mermaid, and the caption stays multi-line in GitHub too.

The colour of a node of a diagram is written into the file by the standard mermaid directive
`style n1 fill:#...,stroke:#...`, so the painting is visible in GitHub too.

Bold and italics are ordinary `**` and `*` in the text of a node, so they stay markdown markup
rather than a setting of the application. They are applied to the whole caption: in Whimsical one
can do it to a selected piece, but there the caption lives in a text engine of its own, while here
it is a line of the file.

**The dots at the edges**

A selected node gets dots: a map has two — on the left and on the right — and a diagram four.
**A click on a dot creates a node, and which one is told by the side it stands on.** In a map the
dot that faces the children makes a child; the one that faces the parent makes a node BETWEEN
this one and the parent — the same two things <kbd>Tab</kbd> and <kbd>⌥Enter</kbd> do. On the
side where the parent already stands a child could not appear anyway: the layout puts a child on
the far side whatever one presses, so there the dot used to promise a direction it could not
keep. At the root both dots make a child — there is nothing above a root. In a diagram a dot can
also be pulled — then a link is drawn. At a sheet the dots at the middles of the sides put down an
identical neighbour, and at its corners it has four more circles — those are the handles of the
size, and they look different deliberately: empty, with no plus.

**The dragging**

| | |
|---|---|
| a node of a map | move the branch: the upper and the lower third of the target are to become a neighbour before/after, the middle is to become a child |
| a node of a diagram | move it freely; the first drag moves the diagram onto a manual layout |
| a card of a board | move it into another column or lane; at lanes the assignee changes, while the column is counted by the layout as before |
| a bar of a gantt | shift it by dates; by the right edge, change the duration |
| a message of a sequence | rearrange it vertically: the order of the messages is the contents of the diagram |
| the "Auto" in the panel of a node | return the diagram to the automatic layout |

During a drag, as in Whimsical: the source node goes out in its place, a translucent copy of it
travels after the cursor, and from the future parent a piece of a link stretches to it — it is
visible at once where the node will connect. A green frame means "it will become a child", and a
green rule "it will stand between neighbours". A branch cannot be dropped into itself.

**A scrolling at the edge.** A node brought to the brim of the screen no longer butts into it: the
canvas starts travelling itself, and the node goes on following the cursor — with all the snapping
and the highlight of the target, as if it were being led through the middle of the screen. The strip
at the brim is eight pixels (twelve for a finger: it covers it itself), for the first 200 ms the
canvas does not stir from its place, and then it accelerates over the same 200 ms up to 25 pixels
per frame. The delay is needed because the brim is often entered in passing, and the acceleration
because a scrolling switched on with a jerk takes the diagram away before the person has understood
that it has gone. The numbers and the correction for the frame rate are taken from tldraw (the
teardown is in [docs/tldraw-canvas.md](docs/tldraw-canvas.md)), and on a 120 Hz display the canvas
travels at the same speed rather than twice as fast. On a small screen it is slower: the same 25
pixels there are noticeably farther.

**The snapping.** While a diagram is laid out by the algorithm it is tidy by itself; the very first
drag by hand moves the block into the manual mode — and after that the nodes stand by eye, that is,
almost even and therefore noticeably crooked. So a node that is led almost level with a neighbour
reaches it itself, and along the line of the alignment a dashed line is stretched — through everybody
who stands on it, otherwise it is not clear what exactly it aligned by. Six lines are caught at every
rectangle: the edges and the centre along each axis. The tolerance is seven pixels of the SCREEN, so
the snapping feels the same both on a general view and from close up.

**Equal intervals.** Where there is no line of alignment, the rhythm is counted. A node that is led
between two neighbours stands so that the gaps on the left and on the right become equal; a node that
has neighbours only on one side picks up the step that pair has set already. Underneath it two bars
with a number are stretched — this much and this much. Only those who stand in the same row with the
node take part in the rhythm: the distance to one that has parted across says nothing.

Along its own axis the alignment decides: where it has found a line, the rhythm keeps quiet —
otherwise two snappings would pull the node each its own way.

**Align and lay out.** When two nodes and more are selected in a diagram, six alignments appear in the
panel — by the edges and by the axes of the common bounds — and from three nodes two layouts with equal
gaps as well, horizontal and vertical. What is levelled is precisely the gaps between the bounds rather
than the distances between the centres: at nodes of different widths equal centres give different
intervals, and the eye sees the crookedness. The outermost stay in place, and the order is taken by the
coordinate rather than by the order of the selection.

All of it is one action in the history for the whole selection and, like a drag with a mouse, moves the
diagram into the manual mode: the "Auto" button returns the algorithm.

**The grid.** The "Grid" button switches on the snapping to the step of the dots of the canvas — to
exactly the step they are drawn by: a grid that is snapped to not where the dots are visible is worse
than no grid at all. It goes third, after the neighbour and the rhythm, and for the same reason: even
by a neighbour is better than even by a grid, and two pulls at once would put the node half a step from
both. Its tolerance is smaller than the object one — four pixels against seven: the dots stand often,
and with a large tolerance absolutely everything becomes magnetic. The grid draws no lines of its own:
the dots of the canvas are that line.

The step is **24**, and it is not by eye: it is the common divisor of what is on the canvas already —
a sheet of 240 = 10 × 24, a gap to a neighbour of 24, a step of the buttons of the width of 48, a floor
of the width of 48 and a ceiling of 720. So a sheet sat down on a dot stands on the grid whole, with
all four of its brims, rather than only the left and the top. The former 26 held nothing except the
former size of a sheet, 260.

It is off by default, because a diagram arrives from the automatic layout, where the coordinates are
not multiples of the step — a grid switched on would shift every node at the very first touch. The
decision is remembered between launches.

**<kbd>⌥</kbd> is precision.** During a drag <kbd>⌥</kbd> takes the snapping off entirely, and the node
stands exactly where it was led: to put it a touch off the even is precisely what one goes into a
diagram by hand for. <kbd>⌥</kbd>+the arrows shift the selected by a pixel, <kbd>⌥⇧</kbd>+the arrows by
a step of the grid; a series of presses adds up into one step of the history. The arrows with no
modifier are taken by the navigation over the tree and will stay taken: a map is the main mode, and
walking over it matters more.

A plain <kbd>⌥</kbd> over a selected node shows the distances to the neighbours — by the same bars with
a number the equal intervals are shown by at a drag. That is one and the same knowledge, and it ought to
look the same.

**The bend points of a link.** At a selected link of a diagram a pale circle hangs on every stretch:
pull it and a point of the route appears, pull that and it moves, a double click and it is removed. On
a named line it steps down from the middle: the name stands there, and a circle over it would hide the
letters and take the press meant for them. The snapping there is the same as at the nodes: a point is a rectangle of zero size, and the six lines of a
rectangle work for it with not a single line of special code. <kbd>⌥</kbd> takes the snapping off the
same way.

The curve stays a curve. At Whimsical a link has three forms (`curvy · angular · straight`), but a
broken line is a setting **per link**, which has nowhere to live in mermaid: one more `%%` line for the
sake of what reads as the bend of a wire anyway.

Bending a link is possible only in a manual layout — and the very first drag moves it into one, exactly
like a drag of a node. In the automatic one the route is laid by the algorithm, going round the layers,
and a manual point there would mean exactly nothing: the nearest recount would lay the link anew. The
present detour is kept at the passage — otherwise the line would break for no reason.

The points are not tied to the ends of a link: move a node and the route stays in place. A tie (a
fraction along the straight line between the ends plus a drift across) deforms more honestly, but then
the numbers in the file stop being pixels and being read by eye. In a manual layout the nodes are rarely
moved after the routing; if it starts to annoy, we will come back to it.

The manual coordinates and the routes live in the file as comments of mermaid:

```
%% pos check 103 1106
%% bend start draft 983 1312
```

At a `%% bend` first come the names of the ends, then the pairs of coordinates. When there are several
links between one pair of nodes, from the second a number is added — `%% bend a b #2 …`: without it the
whole route would go to the first. For mermaid itself all of that is a comment, so the file is drawn in
GitHub and Obsidian as before — there the coordinates are simply ignored.

A return to the automatic layout (the "Auto" in the menu of a diagram, a change of the direction of the
flow) removes both the positions and the routes: they are set out around a diagram that will not be
there after the recount.

**The markdown editor** (<kbd>⌘</kbd>+<kbd>\</kbd> or ".md code")

**The button for it is at the right end of the screen**, apart from the upper panel: that is the edge
the window comes out from, and the button is the handle of the window rather than one more item in a row
of commands. It keeps to the canvas's right edge, so an open window stands beside the button instead of
over it, and the button is lit while the window is out. The upper panel subtracts the button's own width
— measured by the application rather than written down, a label being as wide as the font makes it — and
so never runs underneath. Moved to the other side, the window leaves the button where it is: by then the
hand knows the corner, and a button that travels is a button to look for.

**The window takes room of its own rather than lying over the canvas.** It glides out, the canvas glides
with it, and the camera is recounted for the new width: the same strip of the world stays on the screen,
drawn smaller, instead of its right half going under the window. The recount goes on every frame of the
glide, so the diagram shrinks together with the canvas; and it is reversible — closing the window brings
the camera back to where the opening found it. Measured on 1200 × 800: the canvas 1200 → 780, the scale
0.161 → 0.105, which is exactly 780/1200, and the visible world 7442.86 wide before, with the window out,
and again after it had gone. Dragging the window by its edge does the same thing, frame by frame. On a
phone the window covers the canvas whole: there is nothing left to keep in sight, and the camera is left
alone.

The link is two-way. A loop does not arise thanks to two rules: the text out of the document is not
overwritten while the field is in focus, and the parsing is deferred by 220 ms — it goes not at every
letter but when one has stopped typing.

At a repeated parsing the nodes are matched by a stable identifier: for a map that is the path over the
tree, for a diagram the name of the node. So the elements of the DOM are reused, the nodes travel to new
places, and the folded branches and the position of the camera are not reset.

**The caret follows the press.** A press on an object takes the source to that object's line and marks
the row with a strip: one sees what one is standing on. A list item answers for its own line, a node of
a mermaid map for its own, a node of a diagram for the line it is first named on — that is where it is
declared in full. Where a node has no line of its own — a cell of a table, a bar of a Gantt — the
block's heading answers for it: that is not the node, but it is the right page of the file.

The row is counted off the text in the field rather than off the document on the canvas. The document
is edited in place, and its line numbers go stale with the first drag, while the field's text is
rewritten whole; so the field's own text is parsed anew and the objects are found in it by the same
stable identifier. The count is kept until the text changes — a press must not cost a parse every time.

The focus stays on the canvas, deliberately: moving it into the field would mean the next
<kbd>⌫</kbd> or <kbd>Tab</kbd> lands in the text instead of on the diagram. A field without focus paints
no selection of its own, which is why the row is marked by a strip; the selection is set all the same,
so that clicking into the text afterwards continues from the line one was standing on. While one types
in the field the strip is taken off — the lines are moving under it — and comes back on leaving.

**And the press follows the caret.** A caret put into the text picks out on the canvas what its row
belongs to — a click, an arrow, a drag over several rows, which picks out every node of them. The focus
stays in the field, as deliberately as it stays on the canvas the other way round, and that is what
keeps the two from chasing each other: the strip does nothing while the field has the focus, so the
caret is never moved by the selection it has just made itself. A row the document has no node on — an
empty line, a line of a fence — leaves the canvas as it is rather than emptying the selection: the caret
walks over such rows on its way, and a selection blinking on and off under the arrow keys helps nobody.
A row several nodes answer for — the heading of a table, of a Gantt — picks out all of them, because
standing on that row is standing on the block. A node that is off the screen is brought in by as little
as it takes, exactly as the strip brings a row of the text into view only when it is out of it.

The map of the rows costs a parse of the whole text, and while the text is being typed it is a new text
on every letter. A caret that has only moved finds the map ready and is answered at once; after a letter
the answer waits for the typing to stop — the same 220 ms the canvas itself waits.

**The typing on the canvas is shown before it is committed.** A node under the cursor is not in the
document yet — the letters live in the element being edited until the edit ends — and the window used to
go on showing the text as it was until <kbd>Enter</kbd>. Now the document is written out WITH the edit in
place: the node's own text is swapped for the one on the screen, the serializer does what it always
does, and the swap is undone. The document itself does not change, and nothing patches a line by hand,
so the window shows exactly what the commit will write — the markers and the indentation included. An
<kbd>Escape</kbd> puts the document's own text back.

**The side** is the person's. "Source: on the left / on the right" in the "View" menu, the `⇄` in the
editor's own head, and it is remembered. The styles keep two numbers instead of one, `--pane-l` and
`--pane-r`: everything that only subtracts a width does not care which side it is, while everything
pinned to an edge of the canvas — the upper panel, the rail, the search, the hint — counts from the
pair. So the move is one class and no copy of a rule.

**The selection**

| | |
|---|---|
| <kbd>⇧</kbd>+a click | add a node to the selection or remove it from it |
| <kbd>⇧</kbd>+dragging the background | the rectangle of a selection |
| <kbd>⌘A</kbd> | all the nodes of the present diagram |

The actions of the panel — the stroke, the colour, the shape, the tick, the marks of a gantt, the
duplication, the deletion — are applied to the whole selection **in one step of the history**: a step
per node would mean that an undo takes a group action apart piece by piece.

The dragging is a group one too: the nodes of a diagram travel by a common offset, the bars of a gantt
shift by an identical number of days, and the cards of a board lie down in one cell. In a map one does
not drag as a group — there a drag changes the place in the tree, and for several branches at once that
would mean several different answers to the question "where".

**In common**

| | |
|---|---|
| a click on a node | an edit of the text, the caret into the very word one clicked |
| <kbd>⌫</kbd> | delete a node or a link; on a map's root — the whole map, as on a sheet |
| <kbd>⌘</kbd>+<kbd>Z</kbd> / <kbd>⌘</kbd>+<kbd>⇧</kbd>+<kbd>Z</kbd> | undo / redo |
| <kbd>F</kbd> | fit to the screen |
| <kbd>P</kbd> | a presentation: the blocks of the document as slides |
| <kbd>.</kbd> | a focus on a branch: fold the extraneous and fit one's own |
| <kbd>⇧F</kbd> | fit the selected, and with no selection the diagram under the middle of the screen |
| <kbd>⌥</kbd>+the arrows | shift the selected by a pixel, with <kbd>⇧</kbd> by a step of the grid (in a diagram) |
| <kbd>⌥</kbd> | the distances to the neighbours (in a diagram) |
| <kbd>⌘</kbd>+<kbd>K</kbd> | the commands, the documents and the nodes in one field |
| <kbd>⌘</kbd>+<kbd>L</kbd> | a link to the diagram into the clipboard |
| <kbd>⌘</kbd>+<kbd>S</kbd> | save |
| dragging the background | a pan |
| <kbd>⌘</kbd>+the wheel | a zoom |

**A click on a node is "I am editing its text".** Such a click can be told from a drag
exactly: a drag begins only past the threshold of a pull, and a press that has not moved from
its place cannot be confused with anything. Three cases do not open an edit, and every one of
them means something else: with <kbd>⇧</kbd> or <kbd>⌘</kbd> a selection is gathered; when
several are selected, a click on one of them is about the selection too — they are edited one
at a time; and a finger, to which an edit costs a keyboard slid out, still opens it there by a
double tap.

The undo works by snapshots of markdown: the source of truth is the text of the file, so a rollback is a
repeated parsing. Dearer than a journal of inverse operations, but it cannot diverge from the file; on
documents that are written by hand a rebuild takes single-digit milliseconds. Edits of one text that go
in a row collapse into one step.

## How it is arranged

```
src/
├─ types.ts          the common model: the nodes, the edges, the blocks
├─ md.ts             markdown ↔ the model, in both directions
├─ layout/
│  ├─ tidy.ts        a tree: Reingold—Tilford, two passes, O(n)
│  ├─ layered.ts     a graph: Sugiyama — the cycles, the layers, the crossings, the coordinates
│  ├─ board.ts       a board: rows × columns — swimlane, kanban, journey
│  ├─ sequence.ts    the participants, the lifelines, the messages by rows
│  ├─ gantt.ts       the dates, the sections, the scale of time
│  ├─ edges.ts       Bezier curves, the outlines of the figures, the ports of the faces, the arrowheads
│  ├─ snap.ts        the snapping to the neighbours and the grid, the intervals, the measuring
│  ├─ deco.ts        the decorations of a block to the place of the block: one offset for all the kinds
│  └─ arrange.ts     the alignment and the equal gaps: it gives out offsets
├─ view.ts           the DOM nodes + the SVG layer of the edges, the camera, the animator, the matching by uid
├─ minimap.ts        the translation of the world into the little window of the minimap and back
├─ rect.ts           the common bounds of a group of rectangles
├─ inline.ts         the inline markup in a caption: **bold**, *italics*, `code`
├─ palette.ts        the named colours of the nodes and the branches
├─ gesture.ts        the pinch, the thresholds of a finger: the arithmetic of the gestures with no DOM
├─ drag.ts           the decisions of a drag: what a press begins, where it will land
├─ menu.ts           one dropdown menu for the whole application
├─ cmd.ts            the registry of the commands: one action, one record
├─ keys.ts           a shortcut as data: the caption of a command is the binding
├─ panel.ts          the composition of the panel above the selection: a rule rather than markup
├─ rail.ts           the composition of the rail: the types of block and the elements of the present one
├─ clip.ts           the selection ⇄ markdown: the copying and the pasting
├─ store.ts          the library of documents and projects in localStorage
├─ prefs.ts          what the application remembers about the person: eleven settings
├─ library.ts        the left panel: the list, the projects, the renaming in place
├─ export.ts         the export of the canvas into SVG and PNG
├─ history.ts        the undo by snapshots of markdown
└─ app.ts            the input, the dragging, the panel of a node, the markdown editor, the file
```

Five decisions everything stands on:

**The nodes are DOM, the edges one SVG.** The text is laid out by the browser: neither a wrapping of
lines of our own, nor a measuring of glyphs, nor an atlas of a font is needed — the most laborious part
of a canvas render simply disappears. All the edges live in one `<svg>` with a common transform rather
than in separate objects of a scene.

**The camera is one transform.** The contents lie in the coordinates of the world inside a container a
`translate3d + scale` is applied to. The pan and the zoom touch neither the nodes nor the edges: one
line of a style is rewritten. So a pan costs **0.1 ms** per frame independently of the size of the
diagram.

**The animation is an interpolation of positions rather than of the properties of a box.** Every node
keeps a target (`x,y`), a state of the screen (`ax,ay`) and a snapshot at the start (`sx,sy`). A frame
writes a `transform` and an `opacity` — both go past a recount of the layout. Nobody touches the width
and the height in a frame. The interruption of an animation by a new one works by itself: the snapshot
is taken from the present state of the screen.

**A layout of our own instead of elkjs.** For a tree it is 106 lines, for a graph 338. ELK weighs about
a megabyte and solves the same problems better on pathological graphs, but on diagrams written by hand
the difference is not visible.

**A link catches a face rather than a ray out of the centre.** The side is chosen by the prevailing
direction to the neighbour, the point is taken on the real outline of the figure (at a rhombus that is a
vertex, at a parallelogram a cut side), and the line goes off the face perpendicularly. The arrowhead is
put along the tangent the curve actually ends with. The ray out of the centre that stood here before
came out through the bottom at a low wide node — the arrow stuck into the corner along the tangent,
although the neighbour was at the side. Several links on one face are parted along it, otherwise their
ends and arrowheads lie over one another.

Where two lines do cross all the same, the lower one is broken: every link has a stroke of paper of its
own across it, which lies in the markup right before it. It paints over what is drawn earlier, and the
link itself lies on top — so the break always coincides with which line goes over. Without it, on a
diagram of a couple of dozen steps it is not clear which branch goes where, and a confused branch is no
longer cosmetics but another meaning. While a diagram travels there are no breaks: the check of the
crossings is pairwise, and the main thing is that a stroke counted on the fly would land on the wrong
line it was counted by. On the last frame they appear all at once.

**A frame does not walk the tree.** The lists of the visible nodes and links are needed by a frame
several times over — the interpolation, the transforms, the ports, the geometry — while they change only
together with the composition of what is visible: a branch was folded, the file was parsed again, a node
was added. All three paths go through `relayout`, and it begins with `syncDom`, which walks those same
visible nodes. It also throws the cache away; there is no other way of changing the composition, so the
list in a frame is always fresh and is not gathered anew once.

**A gesture decides one thing and does another.** A press on a node begins nothing: it remembers a
candidate. A gesture is started by the first movement that has gone past the threshold, and what it will
be is decided by [drag.ts](src/drag.ts) by the kind of block and the place of the grip: a sticky moves as
a whole sheet, a card of a board changes its cell, a bar of a gantt travels by time and by the right edge
is stretched, a node of a map changes its parent, a node of a diagram travels where it was put, and the
root of a map has nothing to change. The order of the rules here is substantive: the lanes are asked
before the diagram, otherwise a card of a lane would travel by coordinate, and the right edge is only at
a gantt, otherwise any node of a diagram grabbed by the edge would start stretching.

Those decisions are numbers: the threshold of a drag, the thirds of a node (the upper and the lower are
"become a neighbour", the middle is "become a child"), the cell under a point, the place in a cell by the
middles of the neighbours, the days instead of the pixels. So they are checked by numbers. The execution
stayed in `app.ts`: it needs the DOM, the camera and the document — sixteen kinds of drag in a flat row
of `if (drag.kind === …)`.

**A decoration knows the points rather than the string.** The lifelines, the bars of the sections, the
scale of a gantt, the curve of the mood — all of that is counted by the layout from zero, in the
coordinates of its own block, while on the canvas the blocks stand one under another. So before the
drawing the decorations are shifted to the place of the block, and that shift is
[deco.ts](src/layout/deco.ts), the only place where all the kinds are listed at once. The curve of the
mood was an exception for a long time: it was kept as a ready `d` string and travelled not by numbers but
by a transform at the drawing. Two mechanisms for one, and not a single test. Now it keeps the points like
everybody, and the string is assembled by the view. Along the way it came to light why both control points
of a segment stand on one vertical: that way the curve is horizontal at every point and does not bow past
its neighbours — a "3, 5, 3" does not rise above the five.

**One must not keep quiet, one must not shout.** An overflowing quota of `localStorage` must not drop the
canvas: the library lives out the session in memory. But one must not keep quiet about it either — a
person edits a document that is no longer saved, and learns about it having closed the tab. The message
goes on the transition, once: at every write it would pour once a second, because the writing is by a
timer after every edit. If it came right and broke again, they will be told anew. The first launch is
separate: the store comes up before the panel and is writing the example into itself already, and there is
nowhere yet to show a message — so the application first asks `store.live` and then subscribes to
`onStuck`.

**A panel knows itself where the canvas ends.** The panels — the top one, the one of the selection, the
rail, the hint — lie not in the canvas but next to it, as children of `#app`, across the whole width of
the window. That is done deliberately: the canvas travels by the camera, while the panels stand in place.
What is paid for it is that about a narrowed canvas — an open library on the left (`--lib`), an open
markdown editor on the right (`--pane`) — each is obliged to know itself. One that has forgotten goes under
somebody else's panel: not halfway but wholly, because the editor has a greater `z-index`. The minimap is
an exception of the reverse kind: it is a child of the canvas and therefore knows nothing about the panels,
and it does right.

## The speed

Measured on an Apple M2, a production build, Chrome. The metric is the synchronous work of the JS per
frame; the budget for 60 fps is 16.7 ms.

| | Nodes | The parsing of the .md | A full rebuild | A pan | A frame of an animation |
|---|---:|---:|---:|---:|---:|
| A map | 340 | 1.1 ms | 10 ms | 0.1 ms | 0.8 ms |
| A map | 3,900 | 5.4 ms | 96 ms | **0.1 ms** | **6.1 ms** |
| A diagram | 300 | 1.6 ms | 18 ms | 0.1 ms | — |
| A diagram | 900 | 3.3 ms | 42 ms | 0.1 ms | — |

A full rebuild is the building of the DOM, the measuring of the text, the layout and the first drawing; it
happens at the loading of a file rather than at work. An edit of a node recomputes the same diagram, but
with no re-creating of the elements.

**The sharpness at a zoom.** The layer of the canvas is pinned (`will-change: transform`) only while the
scale is changing, and is let go 180 ms after it stops. A pinned layer the browser rasterises once and
after that stretches the ready picture — at a fourfold zoom a boundary a pixel wide was smeared into six,
and the arrows went in steps. Letting the layer go is free: at a zoom of eighty nodes up to fourfold the
frames stay at 16.7 ms and not one sags at the unpinning itself. It does not concern a pan at all — from a
shift the raster does not change, and the layer is not touched.

For comparison, the [measurements of tldraw](docs/tldraw-evaluation.md) on the same bench: 1,000 nodes
with 999 arrows — 4.7 ms per frame of a pan and 1.06 MB gzip.

## What there is not yet

- **the colour of a node of a map** — in markdown there is nowhere to keep it without a syntax of our own;
  diagrams have a colour, and at a map it is derived from the branch and the depth
- out of the grid group the swimlane, the kanban and the journey are made; a heatmap and a matrix of
  access, a quadrant and a unit grid are another form, and each needs a small layouter of its own
- in a gantt at the saving an `after id` turns into an explicit date
- a `subgraph`, a `loop`/`alt` in a sequence, the styles and the classes of mermaid
- the highlighting of the syntax in the markdown editor
- collaborative editing

## The presentation

<kbd>P</kbd> — and the document becomes a talk. No slides are needed for that: the slides are there
already, they are the blocks of the document. The presentation hides the panels, the rail, the hint and the
minimap, takes the camera to the bounds of a block and walks over them with the arrows; <kbd>Space</kbd>
and <kbd>PageDown</kbd> go forward, <kbd>Home</kbd> and <kbd>End</kbd> to the edges, and a press on the
right half of the screen turns forward and on the left back — otherwise a presentation could not be turned
from a phone, where there are no keys.

To the model one number is added by it — the number of the present block — and it lives only while one is
presenting: a presentation has nothing to write into the file. The camera at the exit comes back where it
was: a talk must not change the look of a document.

A full screen is asked for, but if the browser did not give one, the presentation simply stays in the
window. The exit is <kbd>Esc</kbd>; in the full-screen mode the browser takes that key for itself, so the
exit is caught by a `fullscreenchange` too, otherwise a person would come out of the full screen and be
left with no interface.

## What is next

The short answer: **out of the plans of the project itself one item is open** — the parsing of mermaid for
`stateDiagram-v2`, `erDiagram` and `classDiagram`. Right now we understand `sequenceDiagram` and the
flowchart; those three are a ready syntax people write already, and it lies down on our graph. The rest
below is what the plans were and what they came to; checked against the code on 3 December 2026, with a
mark at the top of every document.

From outside, a short list out of [the teardown of somebody else's canvas](docs/tldraw-canvas.md) was added
to that — the devices of tldraw, read by the sources of v5.7.0; it is a companion of the year-old
[evaluation of their SDK](docs/tldraw-evaluation.md), but about our own rather than about theirs.
Everything was taken: the normalising of the wheel, the scrolling of the canvas at a drag past the brim of
the screen, the clamping of the size of the canvas and the pause before the drawing at an export of a PNG,
a separate threshold of a drag on the buttons for a finger.

Three teardowns of Whimsical: [how its canvas is arranged](docs/whimsical-teardown.md),
[what every button of the panel of a node does](docs/node-toolbar.md) and
[what is left to take](docs/whimsical-gaps.md) — the capabilities of a canvas we did not have, with an
estimate of each. Everything was taken: a table and a block of code as kinds of block, the insertion of a
parent, a link and a passage by it, a presentation, the minimap, "fit the selected", ⌘K, the grid with the
alignment and the distribution, the equal gaps and the measuring, the folding of branches, the response at
a snap, the choice of a skin at an export, a PNG into the clipboard, outside pictures as a `data:` string.
Over the list there is OPML. Out of the fresh, of 2026, there are the breaks at the crossings of links, the
snapping with guides, the search and the clipboard.

A fourth about them, [docs/plan-whimsical.md](docs/plan-whimsical.md), is closed whole: five things asked
for at once — the bar at the bottom, the file with its menu at the top left, a picture as an object, the
source panel on the left with the caret following a press, and a link between any two objects of the
canvas. Only two of the five widened the format, `kind=image` and `kind=links`, and nothing already in it
moved; every step carries in the document the numbers it was checked by on the live canvas.

[docs/plan-canvas.md](docs/plan-canvas.md) is done whole — the minimap, ⌘K, the geometry of the manual
mode, the small things of a map and the bend points of a link; there too, for every item, what got more
precise in practice is written down.

A separate plan about the map itself — [docs/plan-mindmap.md](docs/plan-mindmap.md) — is passed too: the
colour of a branch with inheritance, the kind of link, the arcs between branches, a link to a document, a
visible folding, the editing of the text in place and two errors that were found — the highlight of a
target at a drag and the click on a tick. There too is a teardown of other people's trackers: at markmap
four open issues out of thirty-five are about one and the same thing, "connect two arbitrary nodes".

[docs/toolbars.md](docs/toolbars.md) — the unloading of the panels — is passed whole too. The panel of a
node had managed to grow to thirty-eight buttons in one row; in the document it is taken apart how the same
capabilities are laid out across the surfaces at Whimsical, and by that teardown the common registry of
commands, the "File" and "View" menus, the folds in the panel of the selection, the headings and the menu
of a block, the right click, ⌘K and the rail on the left were made. Measured afterwards: the top panel is
seven buttons and the summary in 705 px at a window of 1024, and the panel of a node is from seven to
eleven buttons, 220–464 px; neither of them needs scrolling.

Three more teardowns are closed the same way. [docs/plan-sticky.md](docs/plan-sticky.md) — the stickies:
all seven items, and the main decision of the plan, "one new record for the whole capability", is held.
[docs/markmap.md](docs/markmap.md) — what to take from the project closest in intent: the notes as a dot on
a node, the form of the magic comment, the `classic` theme, the warnings of the parsing, the frontmatter as
an optional override of the look, the `==highlighted==` and the `<img>` with sizes — all six were taken.
[docs/diagram-types.md](docs/diagram-types.md) — the styling by semantic tokens and the grid of rows and
columns are done; and from there too comes the single open item, those very three dialects of mermaid.

The last is [docs/plan-refactor.md](docs/plan-refactor.md): a teardown of all the code as of 3 December
2026, nine items of the order of the work and the small things after them. It is passed whole; what stayed
unclosed is only what is named in it as not worth an edit. The tests from it became 363 instead of 117.
There too an error of the plan itself is written down: one of the items was written by a reading of the
code rather than by a measurement, and turned out to be an invention — the real error in that same place
was found only by measuring.

What is left is what has nothing to do with the format: wireframes, icons, freehand, comments and
collaborative work — that is another product already.

## The history of the decision

The project began with a teardown of the canvas of Whimsical and an evaluation of the ready SDKs:

- [docs/whimsical-teardown.md](docs/whimsical-teardown.md) — how Whimsical is arranged: a tiled Canvas 2D,
  a set of draw ops of its own, a calibration for the device;
- [docs/plan.md](docs/plan.md) — a plan of an engine of the same class of our own;
- [docs/tldraw-evaluation.md](docs/tldraw-evaluation.md) — measurements of tldraw on a prototype.

Both branches turned out not to be needed: the requirements — markdown as the source, curved edges,
animations, a minimum of dependencies — describe a task an order of magnitude narrower than a clone of
Whimsical. A tiled render is needed from tens of thousands of objects, and a diagram that is written by
hand in a .md does not contain that many.
