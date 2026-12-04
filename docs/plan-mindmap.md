# Eight items about the map: the plan

Eight things the map lacks, plus what the research into other people's trackers
added to them. As in [plan-canvas.md](plan-canvas.md), this is not a list of
wishes but a plan: what there is now, what exactly is broken, where it lands in
the code already written, what decision was taken and what it was paid for with.

Six of the eight items have one and the same main question: **where this lives
in markdown**. The format is the source of truth, and a capability that has
nowhere to lie down in the file either does not get made, or gets made with an
explicitly named price.

## The summary

| | What it is | Into the file | New code | The estimate |
|---|---|---|---|---|
| 1. The colour of a branch | override the colour of a subtree | **yes, a new record** | `md.ts`, `view.ts` | **done** |
| 2. The kind of link in a map | a dashed line at a branch | **yes, the same record** | `md.ts`, `app.ts` | **done** |
| 3. A link between branches | an arc between any nodes | **no, by way of A** | `view.ts` | **done** |
| 4. A link to a document | a passage into another document | no, an ordinary link | `app.ts`, `inline.ts` | **done** |
| 5. Fold a branch | **already there**, not visible | no | `view.ts`, `style.css` | **done** |
| 6. Edit the text | **already there**, not visible | no | `app.ts` | **done** |
| 7. A click on a tick | **an error**: it touches somebody else's selection | no | `app.ts` | **done** |
| 8. The highlight while dragging | **an error**: it is not the nearest that is taken | no | a pure function plus tests | **done** |

The last two are errors rather than capabilities, and they were fixed first.

---

## What the research showed

Reddit gave rubbish to a general query: on "mind mapping apps complaints" the
search dragged up r/all — GTA6, cats and lizard people. That was to be
expected: a person does not write "what I lack in a mind map is this", they
write into the tracker of a particular project. So the signal was taken where
it is.

**[markmap](https://github.com/markmap/markmap) — thirteen thousand stars,
35 open issues.** That is the closest counterpart: the same model of
"markdown → map", the same refusal of a format of its own. Its open issues
read as a confirmation of your list, and an independent one at that:

| The issue | Our item |
|---|---|
| [#204 Connect any two nodes](https://github.com/markmap/markmap/issues/204) | 3 |
| [#24 Non-linear references](https://github.com/markmap/markmap/issues/24) | 3 |
| [#49 Nested links & network graphs](https://github.com/markmap/markmap/issues/49) | 3 |
| [#130 Multiple diagrams and links between them](https://github.com/markmap/markmap/issues/130) | 3 and 4 |
| [#32 buttons to extend and collapse](https://github.com/markmap/markmap/issues/32) | 5 |
| [#89 support Fold Text](https://github.com/markmap/markmap/issues/89) | 5 |
| [#81 focus on a node and its subtree](https://github.com/markmap/markmap/issues/81) | — |
| [#113 OPML](https://github.com/markmap/markmap/issues/113), [#114 FreeMind .mm](https://github.com/markmap/markmap/issues/114) | — |
| [#334 CRUD](https://github.com/markmap/markmap/issues/334), [#102 text view as child](https://github.com/markmap/markmap/issues/102) | 6 |

Four of the thirty-five issues are about one and the same thing: **connect two
arbitrary nodes**. That is the most frequent request to a markdown map at all,
and it is also the dearest: there is no place in a list for an edge that is not
in the nesting.

**[obsidian-mind-map](https://github.com/lynchjames/obsidian-mind-map) — a
different cross-section.** There are almost no issues about capabilities there,
but there are [#100](https://github.com/lynchjames/obsidian-mind-map/issues/100)
"Mind Map on mobile is broken", [#88](https://github.com/lynchjames/obsidian-mind-map/issues/88)
"Fail to load on iPhone", [#104](https://github.com/lynchjames/obsidian-mind-map/issues/104)
"Resizing makes graph very tiny", [#109](https://github.com/lynchjames/obsidian-mind-map/issues/109)
"Slow graph sync", [#108](https://github.com/lynchjames/obsidian-mind-map/issues/108)
"Is this repo maintained?". Half the tracker is a broken mobile and performance.

**The reviews of the commercial ones.** In the summary minuses of
[the category on G2](https://www.g2.com/categories/mind-mapping-software) four
repeat: Missing Features, Limited Features, Learning Curve, Slow Loading.
[Xmind](https://www.g2.com/products/xmind/) has 28 reviews about a shortage of
capabilities and 22 about the price — but that is almost always "the capability
is there, it is behind the money". At [Coggle](https://www.g2.com/compare/coggle-vs-xmind)
mobile is 6.3 out of 10 against a desktop of 10 out of 10. At
[MindMeister](https://www.capterra.com/p/141357/MindMeister/reviews/) the
complaint is the reverse — there are so many capabilities that one cannot keep
track of them.

**What follows from this for us.** The price and the paid walls are no threat to
us. Performance and mobile are our advantage, and it must not be lost: every one
of the eight capabilities is obliged to work with a finger and not to drop a
frame. And the "Learning Curve" and the "cannot keep track of the capabilities"
are exactly what items 5 and 6 stumble over: a capability that is there but
cannot be seen is indistinguishable in the reviews from a missing one.

---

## 1. The colour of a branch, with inheritance

### What there is now

In a map the colour of a node **is not chosen at all**: `panelSlots` gives the
colour fold only to a diagram ([panel.ts:47](../src/panel.ts:47)). The colour is
taken automatically — a branch of the first level paints the whole of its
subtree, which is done by [tidy.ts:99](../src/layout/tidy.ts:99) by setting
`n.branch`, and the view takes `branchColor(n.branch)`. That is, the inheritance
**already works**; there is only no way to override it.

And there is a second half: a map has nowhere to keep a colour. `n.color` is
written into the file only at diagrams, by the directive `style a fill:#…`
([md.ts:614](../src/md.ts:614)). A map is a list, and an item of a list has no
attributes.

### The decision

**We paint a branch rather than a node.** That is both the request and the way
the model is already arranged: the colour lives on the branch of the first
level, and the children inherit it. So the panel of a node of a map gets a
colour fold, but it is applied to **the root of the branch** the selected node
stands in rather than to the node itself. A choice of colour at a node third
by depth repaints its whole branch — and that honestly shows that the colour
here belongs to a group.

**The keeping is an HTML comment at the end of the line:**

```markdown
- Development <!-- mm: color=sage -->
  - The core
  - The interface
```

The same boundary as at `%% pos`: for GitHub and Obsidian it is a comment that
is not visible, for us it is data. At mermaid maps (`syntax: 'mermaid'`) the
`style` remains, which already works there.

**Why not a separate key of the state of the view.** Foldedness is not written
into the file, and that is right: it is about how one is looking right now.
A colour is about meaning ("the red branch is the risks"), it outlives the
sending of a file and is obliged to be in it.

### The price

The first record we put into the text of a list itself rather than into a
mermaid block. The line `- An idea <!-- mm: color=clay -->` is a touch noisier
than `- An idea`. In exchange there is a colour that is not lost on a reload and
that reaches somebody else's editor.

### How it came out

**We paint not the root of the branch but any node — and the nearest colour
wins.** The plan said "the colour is applied to the root of the branch", but a
search for the nearest colour up the tree costs the same four lines and gives
more: paint a sub-branch and its children follow it, while the rest of the
branch is left alone. And in the panel that explains itself: the colour stands
on the node it was chosen on.

**It turned out there was nothing to paint.** The variable `--branch`, which the
view set on every node of a map, is not used in the CSS at all — it is in not a
single rule. The only thing that shows the colour of a branch today is the
stroke of the line in the "branches" skin. So a colour chosen by hand paints the
lines of the subtree in BOTH skins: in "cards" the lines are otherwise grey,
every one of them, and the choice would have nowhere to land. The thickness by
depth stayed a mark of the "branches".

**The form of the carrier changed after the first commit already.** A
neighbouring session, which was taking markmap apart, found exactly the same
device there under the name of a "magic comment": `<!-- markmap: fold -->` on an
item of a list. Their form is better than a short `<!--c:sage-->` — a namespace
will not collide with somebody else's comment, `key=value` reads with no
documentation, and both properties of a branch travel in one marker rather than
two. While the carrier has not driven off into other people's files it is cheap
to change, afterwards it is dear; checked against their documentation and
rewritten.

---

## 2. The kind of link in a map

### What there is now

A diagram has three styles (`solid`, `dashed`, `thick`) and an arrow; the panel
of a link governs them, and into the file they are written by the mermaid token
itself (`-->`, `-.->`, `==>`). In a map a link **cannot even be selected**:
`.mm-edge-hit` is created only for non-maps ([view.ts:456](../src/view.ts:456)),
and that is deliberate — an edge of a map is wholly set by the nesting of the
list.

### The decision

**The style of an edge is a property of the child rather than of the edge.** In
a tree a node has exactly one edge upwards, so "a dashed link to the parent" is
an attribute of the node itself, and it needs neither a choice of edge nor a new
place in the file: it lies down in the same comment as the colour.

```markdown
- An idea
  - A guess <!-- mm: line=dash -->
```

The drawing is free: `treePath` already gives the path, `.mm-edge` already
understands `data-style` — it is enough to set the attribute.

### About "dotted"

A dashed line (`dashed`) and dots (`dotted`) are different things, and in SVG
both are given by one `stroke-dasharray`. But in mermaid there is no `dotted`:
for a diagram it is inexpressible, and if it were introduced only in a map, one
and the same choice would give a different set in two places. I propose taking
the three styles that already exist at a diagram and not breeding a fourth for
the sake of something there is nothing to write it with at half the blocks.

### How it came out

That is how it was done: `line=dash` and `line=thick` on the line of the child,
and a solid one writes no marker — it is the default. Both the colour and the
line travel in ONE marker: `<!-- mm: color=clay line=thick -->`. The drawing
demanded not a line: the view sets `data-style` on every edge in a row, and the
rules for a dashed and a thick one have long been in the CSS.

**The choice drove off into the colour fold rather than into a button of its
own.** The colour of a branch and the stroke of its line are two properties of
one thing, and keeping them in different places would mean making one hunt. The
panel stayed eleven-slotted at that.

**There are sometimes two markers on a line.** The parsing takes them off from
right to left in a loop, as long as they come off — otherwise a regular
expression anchored to the end of the line would see only the last one, and the
first would drive off into the text of the item.

---

## 3. A link between branches

The dearest item and the most frequent request to markdown maps at all (four
issues out of thirty-five at markmap).

### What there is now

The model is **already a graph**: `Block.edges` is a list of edges, and a map is
a graph whose edges form a tree. A superfluous edge can be drawn today without
touching either the model or the layout: `flowGeom` will lay it out, `chain`
will stretch it, the breaks at the crossings will work by themselves. Only two
things are missing: the gesture and the place in the file.

The gesture is almost there too: a drag from the circle at the edge of a node
already draws a link in a diagram (`maybeLink` → `link` in
[app.ts](../src/app.ts)); in a map the same gesture creates a child right now.

### What is missing: the names

An edge has to be written down as "from here to there", and an item of a list
has no name. There are two ways, and one will have to choose between them
explicitly.

**Way A — links instead of connections.** We have internal links made already:
`[text](#anchor--the-name-of-a-node)` is understood, a click brings the camera
up. A cross-link is exactly that same link, only drawn as an arc. Zero new
format, zero new entities; the link is visible in somebody else's reader too
(as an ordinary link). The minus: the link is made by typing text rather than by
a drag, and it has no style and no arrow of its own.

**Way B — names and explicit edges.** The node that is pointed at is given a
key, the source a list of targets:

```markdown
- Parsing <!--k:parse-->
- Publication <!--x:parse:dash:arrow-->
```

A drag works as in a diagram, the style and the arrow are there, but two kinds
of service comment appear in the file, and the names have to be issued and kept
from collisions — exactly the work `key` already does for diagrams.

**The proposal: A first, then B.** Way A gives ninety per cent of the benefit
for a day of work and breaks nothing: it is enough to draw an arc to the target
of a link that lies in the same document. Way B makes sense only once it turns
out that people draw such links often and lack arrows for them.

### How it came out

Way A, and it cost less than a day: the format was not touched at all, and there
are no new entities. The view gathers the arcs at every rebuild — by a pass over
the nodes that have a `](#` in their text — and draws them with the same
`flowGeom` as the links of a diagram, slipping it a temporary edge. An arc has
no edge of its own and cannot have one: the edges of a map are set by the nesting
of the list, and a superfluous one would break both the tree and the writing into
the file.

Two caveats that were worth noticing at once. An arc is not drawn if the nodes
are already joined by the tree: that would be a second line about one and the
same thing. And it does not catch presses — a link is clicked in the text of the
node itself, and a line intercepting the click would take it away from the
canvas.

An arc deliberately does not look like a link: dotted, thinner and paler. A link
is structure, while an arc only shows where a link in the text leads.

---

## 4. A link to a document

### What there is now

`askLink` puts in an outside address (`[text](https://…)`), `#anchor` walks
inside the open document. There is no link to **another document of the
library**, although a library with projects is there and `⌘K` searches over
documents.

### The decision

An ordinary markdown link to a file: `[the parsing](the-parsing.md)` or an
Obsidian wiki link `[[The parsing]]`. A click on it we intercept: we look for a
document of the library by its heading, save the present one, open the one
found. In somebody else's reader the same link will open the neighbouring file —
that is, it will do exactly the same thing.

The identifier of the library (`d1k2j3`) must not be kept: it does not outlive an
export and means nothing beyond this browser. A name does outlive it.

What will be added to the interface: in the dialogue of a link (it is in the
panel already) a list of the documents of the library under the field of the
address. There will be no need to type a name by hand.

### How it came out

Two spellings are understood: an ordinary link to a file next door —
`[text](Name.md)` — and an Obsidian wiki link `[[Name]]`, including one with a
caption `[[Name|text]]`. The second cost not a line of the format: `[[…]]` used
to travel in the file as ordinary text before too, it simply was not drawn as a
link.

**Such a link is drawn WITH NO address** — `<a class="mm-doc" data-doc="Name">`.
With an address a miss of the handler would take the browser off the page
together with an unsaved edit; with no address there is nowhere to go. Only a
bare file name `.md` next door counts as ours: no scheme, no path, no anchor and
no query — everything else is somebody else's address, and to take one off into
the library by it would mean guessing for the person.

The search for a document goes by the heading, and at a miss through `slug`: a
link is written both as `Parsing a request` and as `parsing-a-request`, and both
times one and the same thing is meant. A button "Document ▾" with the list of
the library appeared in the dialogue of a link, and the field became a text one:
`Parsing.md` matches no `type="url"`.

---

## 5. Fold a branch

### This is done already — and therein lies the whole problem

<kbd>Space</kbd> folds a branch, <kbd>⇧Space</kbd> the sisterly ones, in the
menu of a block and in <kbd>⌘K</kbd> there are "fold everything", "unfold
everything", "fold deeper than the selected". Four commands, and not a single
visible button. markmap has exactly the same issue —
[#32 "buttons to extend and collapse"](https://github.com/markmap/markmap/issues/32) —
for all that the folding works at theirs too.

A capability that cannot be seen is indistinguishable in the reviews from a
missing one. That is the very "Learning Curve" out of the summary minuses of G2.

### The decision

**A circle on a node with children.** At a folded node it is drawn already
(`.mm-collapsed::after` — it shows the number of hidden children). It needs to
be shown at an unfolded one too: on a hover with a mouse, always with a finger —
and made clickable. One element, one handler, zero format.

At the same time that fixes the discovery of the capability: a circle with a
number says "there are four more here" rather than only "this branch is folded".

### How it came out

The circle is a real element rather than a pseudo one: a press on a
pseudo-element arrives at the node itself, and there is nothing to tell it from a
press on the node. It is out of the flow (`position: absolute`), because the size
of a node is measured by the DOM and a circle in the flow would push the node
itself apart. The number on a folded one is the whole subtree rather than the
direct children: a "3" with fifteen hidden would promise something other than
what will unfold.

**The side of the circle turned out to be a task of its own.** The former dot
always hung on the right and therefore lied on a vertical tree and on the left
half of a two-sided layout — and that one is switched on in the example, where
three nodes out of thirteen grow leftwards. The side is given by `n.side`, but it
is set by the layout, while `syncDom` goes BEFORE it: a side written there would
lag by one pass, and on the very first drawing all the circles would hang on the
right. Caught during a check live. Now the side is set by the frame, after the
layout already, by the map of `folds` — next to the place where the frame moves
the nodes themselves.

**The offset is −5 rather than −7.** With a circle of 14 pixels nine stay inside
the rectangle of the node. That is not taste: a cursor that has run onto the
circle of an unfolded branch is obliged to keep the `:hover` of the node too,
otherwise the circle would vanish from under the cursor at exactly the moment one
was about to press it. Checked by measurement: on the circle the `:hover` is kept
by both the node and the circle itself.

**A finger.** The rule "visible only under the cursor" lives inside
`@media (hover: hover)`, so on a touch screen the circle is always visible. The
zone of a press is widened by a transparent `::after` ten pixels outwards — 34
instead of 14, the same device as at the dots on the edge of a node. The
`::after` is absolute: otherwise it would become a second element of the grid and
shift the number sideways.

---

## 6. Edit the text

### Also done already

A double click edits the text, a double tap too, and in the panel of a node
there is "edit" (but only with a finger: with a mouse `panelSlots` hides it,
because a double click is there). The problem is the same as in item 5: with a
mouse the only way to an edit is to guess about the double click.

### The decision

<kbd>F2</kbd> — a separate key for editing, and a row "Edit" in the menu of a
right click on a node (right now there is only copy, duplicate, delete).
<kbd>Enter</kbd> is taken by the neighbour and will stay taken: in a map adding
is an action more frequent than editing.

Both surfaces are assembled already; two lines are added to the registry of
commands.

### How it came out

<kbd>F2</kbd>, the command `edit-text` in the registry (and so a row in ⌘K too),
"Edit" as the first row in the menu of a right click. Checked: ⌘K on the query
"edit" gives exactly one row, a right click opens the menu
"Edit F2 · Copy ⌘C · Duplicate ⌘D · Delete ⌫", and both start an edit with the
text selected whole.

**Along the way a small thing in the CSS came to light.** An edit sets
`contenteditable="plaintext-only"` rather than `"true"`, so the rule that hides
the circle for the duration of an edit had to be written by the presence of the
attribute. Next to it, a line above, the same selector `[contenteditable="true"]`
sets the cursor and the selection of text in an edit — that rule never fired.
I did not touch it: it is older than this work and has nothing to do with
discovery.

---

## 7. A click on a tick

### This is an error rather than a shortage

Right now a press on `.mm-box` toggles the tick and **deliberately does not
select** the node ([app.ts:1182](../src/app.ts:1182)). And `toggleCheck` is
applied by `forSelection`, that is, to the whole selection:

```ts
function toggleCheck(n: Node) {
	const next = n.checked === undefined ? false : n.checked ? undefined : true
	forSelection((x) => { x.checked = next })
}
```

So a click on the tick of an unselected node toggles the ticks **at the selected
ones** rather than at the one that was clicked. One was pressed, another changed.

### The decision

`select(n)` before the toggling. Two lines, and both troubles go away at once:
the node is selected (as was asked) and the tick changes at the one that was
hit. The group toggling remains: select several and press the tick of any of
them.

### How it came out

Done exactly like that. Only an unselected node is selected — an already
selected one has its selection left alone, otherwise the group toggling would be
destroyed by its own press (the same rule as at an ordinary click on a node).

Checked live: "Gather the list of channels" with a tick is selected, a press on
the tick of "Write the texts" — at the first the tick did not stir, at the second
it toggled, and the selection moved over to it. Before the fix the tick changed
at the first.

---

## 8. The highlight while dragging

### The cause was found

[computeDrop](../src/app.ts:930) runs through the visible nodes and
**overwrites** the candidate with the last suitable one:

```ts
for (const n of view.visibleNodes()) {
	…
	best = { target: n, mode }
}
return best
```

A node counts as suitable if the cursor has landed in its rectangle, widened by
24 pixels sideways and 12 downwards. The widened rectangles of neighbours
overlap — at sisters in a column almost always — and it is not the nearest that
wins but the last by the order of the walk. Hence "it is not always highlighted
correctly": the highlight looks random because it is random.

The second half: when the cursor has landed in the gap between the nodes and not
in a single widened rectangle, there is no candidate at all — the highlight goes
out for no reason.

### The decision

Choose **the nearest** rather than the last: the distance from the cursor to the
rectangle of the node (zero inside), and at an equality the smaller `uid`, so
that the choice does not flicker between the frames. And take the nearest within
a radius even if the cursor landed in nobody: in the gap between two sisters a
person is aiming at one of them rather than at emptiness.

Take it out into a pure function (`dropTarget(point, rects)` next to `nearest` in
[arrange.ts](../src/layout/arrange.ts)) and check it by numbers: the nearest wins
over the farther one at an overlap; the choice does not depend on the order of
the list; in the gap the nearest is chosen; beyond the radius nobody is.

### How it came out

Seven tests, and the first of them is that very case: two nodes, the cursor in
the gap three pixels from the upper one and five from the lower. The old rule
gave out the lower one at any order of the list (checked by a separate run of
the rule itself), the new one the upper, also at any order.

**The radius became one of the screen.** The old 24 pixels sideways and 12
downwards were of the world: on a general view they covered half a diagram, on a
close-up they shrank to a couple of pixels on the screen. Now it is
`DROP_PX / cam.z` — the same measure as at the snapping and at the edge of a
gantt bar, and for the same reason: one aims by eye rather than in units of the
world.

**The distance is counted to the rectangle rather than to the middle.**
Otherwise a wide node would lose to a narrow neighbour while standing right up
against the cursor with its own edge.

---

## What else is worth doing

Out of the trackers and the reviews, in descending order of benefit for us.

**A focus on a branch** ([markmap #81](https://github.com/markmap/markmap/issues/81)).
Temporarily show only the selected node with its subtree. We have half of it
ready: "fold the sisters" (<kbd>⇧Space</kbd>) gives the same effect, but it
changes the document rather than the view. An honest "focus" is a state of the
view, like foldedness.

**An export into OPML and FreeMind** ([#113](https://github.com/markmap/markmap/issues/113),
[#114](https://github.com/markmap/markmap/issues/114)). Two formats XMind,
FreeMind and MindManager exchange in. That is a door outwards for those who come
from them — and a door inwards (an import) is more important and cheaper: OPML is
the same list, only in XML.

**Hold on to mobile.** Half the tracker of obsidian-mind-map is a broken phone,
and at Coggle mobile is twice as bad as the desktop. At ours it works, and every
one of the eight capabilities is obliged to work with a finger: the circle of
folding as a target of no less than 34 pixels, the colour and the kind of link
through a fold rather than through keys.

**Do not sprawl.** MindMeister has the complaint "there are so many capabilities
one cannot keep track". Eight items are about ten new rows in the menu of a node,
while the limit of our panel is twelve slots and is checked by a test. The colour
of a branch and the kind of link are obliged to drive off into folds rather than
to stand as buttons in a row.

---

## The order of the work

All eight are done, in this order:

1. **Items 7 and 8** — the errors.
2. **Items 5 and 6** — discovery.
3. **Item 1** — the colour of a branch, the first record in the text of a list.
4. **Item 2** — the kind of link, on the ready carrier out of the first.
5. **Item 4** — a link to a document.
6. **Item 3** — a link between branches, way A.

The order justified itself twice: the carrier out of item 1 came to the second
for free, and the arcs of the third landed on links that by that time were
understood already.

The first two steps change nothing in the format and fix what today works
wrongly or imperceptibly. The format is touched starting from the third — and it
is touched once, with one carrier for the colour and for the kind of link.
