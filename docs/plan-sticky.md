# Stickies: the project — DONE

> **All seven items are closed** — that is visible in the summary below, where each one
> carries its own mark, two "done, differently" among them. In the code a sticky is a kind
> in `BlockKind`, the rail offers it, and the colour of its ink on a warm fill lives in a
> token of its own, `--sticky-ink`. "The order of the work" at the end is left as a record
> of why it was done in exactly that order.

The request: stickies, as on a board. To be laid around the canvas, in different colours,
the text inside being markdown; sometimes not text in place but a whole neighbouring
document.

As in [plan-canvas.md](plan-canvas.md) and [plan-mindmap.md](plan-mindmap.md), this is not
a list of wishes but a project: what the sample showed, what is there now, where it fits
the code that is written, what decision was taken and what it was paid for with.

The main question is the same as before: **where does this live in markdown**. A sticky
has three properties that no existing object has — a free place on the canvas, a solid
colour and a body of several paragraphs. Two of the three have to be put somewhere in the
file, and all the rest of the work depends on exactly where.

## The summary

| | What it is | Into the file | New code | Estimate |
|---|---|---|---|---|
| 1. The form of the record | a quote with a `kind=sticky` marker | **yes, a new record** | `md.ts` | **done** |
| 2. A free place | `at=x,y` instead of the column of blocks | **yes, the same key** | `view.ts` | **done** |
| 3. The colour | ten tones of the palette | **yes, the same key** | `palette.ts`, `style.css`, the contrast check | **done, differently** |
| 4. The body as real markdown | headings and nested lists inside | no | `inline.ts` | **done** |
| 5. A document inside a sticky | a quote of a single link + `embed` | **yes, the same key** | `app.ts` | **done** |
| 6. The rail, the panel, ⌘K | add and repaint | no | `rail.ts`, `panel.ts`, `app.ts` | **done, at a price** |
| 7. The size and the overflow | `w=`, a cut by height | **yes, the same key** | `layout/sticky.ts` | **done, differently** |

About four and a half days in all. Four of the seven items write one and the same comment
into the file — and that is the main decision of the project: **one new record for the
whole capability**.

---

## What the sample showed

Seven things are visible on the board that was sent, and they are worth dividing into
those that fit our format and those that do not fit at all.

**It fits.** A solid fill with colour rather than a pale card: a sticky reads as a sticky
precisely because the tone is taken at full strength. The body is not a line but a small
document: a heading, a numbered list, a nested numbered list of the second level. A free
place: four stickies stand in a row at the top, the map below, and between them an
emptiness that nobody collapses. The rail on the left is a column of colour swatches, and
the choice of colour is in the same place as the choice of object. An empty sticky (the
lilac square on the left) is the one that is being placed right now: empty, it has a size
too.

**It does not fit.** The signature of the author with an avatar on every sticky is a trace
of shared work; in markdown it has nowhere to lie, and to invent a record for it would be
to lie about what is not in the product. Different sizes of stickies by eye — for us a
size is counted rather than drawn with a mouse by a corner; that is solvable (item 7) but
noticeably dearer than it looks.

## What is there now

Three pieces of code that are already written do more than half the work.

**The code block** is a one-node block: `parseCode` gathers the body word for word,
`layoutCode` puts one node with an indent, and `view.ts` writes the text through
`textContent`. A sticky is built exactly the same way, up to the styling and the layout of
the body. So a new kind of block is not new machinery but an eighth line in the same `if`.

**The magic comment** `<!-- mm: key=value -->` is already parsed at the items of a list
(`MARK` in `md.ts`): it takes `color=` and complains about an unknown key and about a
record with no `=`. For a sticky it gives a place for all of its properties and gives the
remarks of the parsing on a typo for free.

**The palette** is ten muted tones with names (`sage`, `blue`, `mustard`, `rust`, `slate`,
`teal`, `plum`, `olive`, `clay`, `steel`). A sticky needs no set of colours of its own:
the same dictionary, the same record in the file, the same reverse unfolding
`colorFromFill`.

What there is none of at all: a free place on the canvas (the blocks go in a column,
`ox/oy` are assigned by the layout), a solid fill (everywhere there is a 20-per-cent tone
on paper) and block markdown in the body of an object (at the moment the inline kind is
rendered: bold, code, links, a line break).

---

## 1. Where a sticky lives in markdown

Three variants, and the choice between them determines everything else.

**A. A quote with a marker.**

```markdown
> <!-- mm: kind=sticky color=plum at=1240,-320 -->
> ### Marketing
> 1. ASO, SEO
> 2. Seeding on TikTok, Insta, Utube
> 3. Affiliate
```

A quote is rendered everywhere — on GitHub, in Obsidian, in any viewer — and looks there
exactly like what it is: a piece of text taken out of the flow. The comment is invisible in
the rendering. The borders of a sticky are visible to the eye: a quote ends at the first
line with no `>`. Nested lists inside a quote are ordinary markdown, nothing has to be
invented.

**B. A fence of our own,** ```` ```mm-sticky ````. The body lies there word for word, with
no prefixes. But in someone else's markdown such a piece is shown as a code listing —
exactly the opposite of what is needed: the point of a sticky is that there is text inside
it, not a program. And a nested fence inside a fence is impossible, that is, an example of
code cannot be put into a sticky.

**C. A `##` heading of our own with a marker.** The body is clean markdown with no
prefixes at all and takes in anything. But a board of twenty stickies turns into a
document of twenty sections: a sticky stops being a small thing in the margins and becomes
a chapter. For four stickies that is bearable, for twenty it is not.

**A was chosen.** The price is named honestly: the `> ` prefix on every line is in the way
when the file is edited by hand in an editor. But stickies are almost always written by the
application and read with the eyes in a rendering, and there the prefix is not there.

### What will have to be refined in the parsing

A quote at the moment is prose: it goes into the `note` of the neighbouring block and is
shown as a dot at the heading. The new rule: **only a quote with the marker `kind=sticky`
becomes a sticky**; a quote with no marker stays a note as it was. That way not a single
existing document changes its meaning — and that is the condition without which the format
cannot be touched at all.

### The heading of the block

A sticky has no `## …` line of its own. Its name is given by the first line of the body, if
that is a heading (`### Marketing` → "Marketing"), otherwise by the first words of the
first line. The name is not needed for beauty: by it the block is searched for in ⌘K,
renamed and shown in the presentation mode.

### The writing

`serializeBlock` for a sticky writes the marker and the body word for word — the same way
as for a code block. The body is not reparsed: what a person wrote inside is what will
stay, the empty lines and their own indents included.

### How it came out

As written. The block came out as a one-node one, like a code block, and there is nothing
to lay out in it: the margins are drawn by the styles, not by the layout.

Two clarifications surfaced along the way. The first: a sticky has no `##` line of its own,
and its name is given by the first line of the body — and so a caption above the sheet
would be an echo of that same line, and it is not there. A caption is given only to a
sticky for which a heading was written separately. The second: if the body is a link, its
text serves as the name rather than the source with the brackets: in ⌘K people search for
"Growth ideas", not for "[Growth ideas](growth-ideas.md)".

The protection of old documents is checked by a test, and that is the main test of the
whole capability: a quote with no marker still goes into the note of the block.

---

## 2. A free place on the canvas

The blocks go from the top down: the layout keeps a `cursorY`, assigns each block
`ox = -r.x`, `oy = cursorY - r.y` and moves the cursor by the height plus `BLOCK_GAP`. That
does not suit a sticky: the four stickies in the sample stand in a row, not in a column.

**The decision.** The key `at=x,y` in the same marker. If there is an `at=`, the block takes
`ox/oy` from there and does not move the cursor, that is, it drops out of the column
altogether. If there is no `at=`, it stands in the column in its own place by the file,
like any other block. The second matters more than the first: a sticky written by hand in
the text must get as far as the canvas without demanding coordinates.

The numbers are pixels in the coordinates of the document, the same as for `%% pos`, whole.
The separator is a comma with no space: the marker is parsed by splitting on spaces, and
`at=1240,-320` is obliged to be one word.

Drag a sticky and the coordinates are rewritten. That is the same path as a manual layout
of a diagram: what saves is not the dragging but `afterDrag()` with `touch()`, and we have
already caught the error "laid it out by hand and it did not get into the file" on this.

What else will have to be touched: the bounds of the document for "fit everything" and for
the minimap (a sticky far off to the side widens the canvas), the export of a picture (a
sticky is drawn as a block, no separate code is needed) and the search for a target when
dragging a node — `dropTarget` must not count a sticky as a branch that a node can be
hooked to.

### How it came out

As written, with one small thing added: the snapping. The targets are the edges of the
other blocks — stickies are placed in a row, and lining them up by eye is extra work, while
the mechanism of snapping was already written for moving nodes.

Moving a sticky is the only gesture in the application that moves a whole block. That is as
it should be: only a sticky has a place in the file, the other blocks have nowhere to move
to.

---

## 3. The colour

The dictionary of names is taken ready: the same ten tones of the palette. No new words
appear in the format, and `color=plum` on a sticky means the same as on an item of a list.

**But the fill is different.** Everywhere with us a tone goes as a 20-per-cent underlay on
paper, while a sticky has to be solid — a solid fill is exactly what makes it a sticky,
that is visible in the sample. So a sticky is the only place where a tone is taken at full
strength, and the only one where the text lies not on paper but on a colour.

A consequence follows: **the ink on a sticky is its own**. Light on dark tones, dark on
light ones — the pair is chosen by the lightness of the tone, once, in `palette.ts`.

And from the same place comes work that is easy not to notice:
`scripts/check-contrast.mjs` at the moment reads the tokens from `style.css` and knows
nothing about the palette in `palette.ts`. Ten new "tone — ink" pairs are obliged to pass
4.5:1 in both skins, so the check has to be taught to read the palette too. All the
mathematics is in it already; the work is a dozen lines, and without them the contrast
contract stops being a contract.

### How it came out: the tone had to be lightened

The main correction of the project. "A tone at full strength" did not pass on contrast —
and could not: our tones are in the middle of the range, and the middle is bad both with
light text and with dark. A measurement of the ten tones:

| | against light ink | against dark |
|---|---|---|
| sage | 3.20 | 3.69 |
| blue | 4.07 | 2.90 |
| mustard | 2.66 | 4.44 |
| rust | 4.16 | 2.84 |
| slate | 5.12 | 2.31 |
| teal | 3.63 | 3.26 |
| plum | 4.80 | 2.46 |
| olive | 4.00 | 2.95 |
| clay | 3.75 | 3.15 |
| steel | 4.36 | 2.71 |

Two out of ten take the threshold of 4.5. So the paper of a sticky is lighter than the
tone: six parts of the tone to four of white, and the worst pair then is 5.18. The ink is
one for all ten and does not flip over with the skin — a sheet of coloured paper does not
fade because the desk under it has gone dark — and that is the only colour of the
application outside the tables of the skins.

The contrast check has been taught to read `palette.ts` rather than only `style.css`: the
ten "paper — ink" pairs would otherwise be the only place in the product where nobody
measures the contrast.

---

## 4. The body: markdown for real

In the sample there is a heading inside a sticky, a numbered list and a nested numbered
list of the second level. For us the text of a node is rendered as inline markdown: bold,
italic, struck through, code, links, a line break. There is no list and no heading there.

**The decision.** A small block renderer in `inline.ts`: the headings `#…######`, bulleted
and numbered lists with nesting by indent, paragraphs. Everything else goes through the
inline renderer that is already written. The numbering of a nested level is done by means
of the list rather than by hand: an `<ol>` inside an `<li>`.

The price is honest: that is about eighty lines and tests of its own, and it is the dearest
item of the project. A cheaper variant would be "show it as it is, together with the `1.`
and the `-` at the start of the lines" — works at once, looks like unrendered text. The
sample shows exactly the rendered kind, so we take the dear path, but do it last: a sticky
works without it already.

What will not be in the body: tables and diagrams. A diagram inside a sticky is a block
inside a block, and if it becomes necessary, that is a different capability with a
different price.

### How it came out

As written, plus two blocks over the plan — a code fence and a quote. Both were needed not
by a sticky but by an embedded document: with no fence it would have dumped the source of a
diagram as lines, with no quote it would have shown its own stickies as a "greater than"
sign. Together with them the block parsing stretched to what is in a sheet of paper at all.

A nested list lies inside its own item rather than next to it. The difference is not
cosmetic: a neighbouring `<ol>` would start the numbering over, and the second level would
look like the first.

---

## 5. A document inside a sticky

The request: "the text inside may be a separate `.md` document". The addressing for that is
there already — an ordinary link `[Growth ideas](growth-ideas.md)` opens a neighbouring
document of the library (`docName()` in `inline.ts`, the jump in `app.ts`).

**The decision.** A quote whose body is one such link, plus the key `embed`:

```markdown
> <!-- mm: kind=sticky color=teal at=600,-320 embed=yes -->
> [Growth ideas](growth-ideas.md)
```

With no `embed` that is a sticky with a link: press it and you go there. With `embed` the
sticky shows the contents of that document. No new addressing appears, and in someone
else's rendering a meaningful quote with a link is visible rather than an empty space.

Three rules without which this breaks:

- **Read only.** The text of an embedded document cannot be edited on the canvas: the edit
  would go into someone else's file, while the person sees a sticky in front of them.
  Editing opens the document itself.
- **One level.** An embedded document does not embed further: otherwise a document that
  includes itself hangs the drawing. Nested stickies inside an embedded document are shown
  as links.
- **A vanished document is visible.** Delete the document and the sticky shows it plainly,
  and the marker stays in the file: bring the document back and the contents come back.

### How it came out

The contents are substituted after the parsing into a field that is not in the file: in the
file there is a link, in the field what was found by it just now. It lives until the next
parsing, as befits a hint.

A cycle is caught more simply than by a check for a cycle: a document does not insert
itself, and beyond that the depth is one anyway — inside an embedded document the stickies
are shown as quotes rather than unfolded again. The service markers are taken out of its
text: a line that had nothing on it but the marker is removed whole, otherwise an empty
quote would be left of a sticky inside the document.

Editing on the canvas is replaced by a jump: it would go into someone else's file, while
the person sees a sticky in front of them and edits, as it seems to them, that.

---

## 6. The rail, the panel, ⌘K

Three surfaces, one line in each.

**The rail** (`rail.ts`): as a tenth type in `BLOCKS` — there are nine of them there, the
limit is twelve, there is room. A press puts a sticky in the colour used last; that is
exactly what "lay them around the board from a menu" means.

**The panel of the selection** (`panel.ts`): a row of colours at a selected sticky. Ten
swatches in a row with a limit of twelve slots leave no room for anything else, so the row
is folded into one button with an unfolding, as is already done at the other foldings.

**⌘K**: "Add a sticky" and "The colour of a sticky" go to the same place as the other
commands; there is one registry of commands and no separate path is needed.

### How it came out: the rail paid for this

A sticky became the tenth type of block — and ran into the limit of the rail. There are ten
types, the map added three buttons of the element to them, which came to thirteen, and the
rule is written in `rail.ts` itself: a thirteenth button means it is time to fold a group,
not that it is time to lengthen the rail.

The junior of the two groups folded, and inside it the things that have a key: the
neighbour (Enter) and the parent (⌥Enter) went under one button, the child stayed in sight —
it is the most frequent action, and it has a key too, Tab.

The colour in the panel is taken from the block rather than from the node: there is one
sheet, and there is nothing to paint inside it. This is the first case where the folding of
the panel works with a property of a block; before that all its properties were properties
of a node.

---

## 7. The size and the overflow

The empty sticky in the sample is a square: it has a size before any text at all. That means
that the width of a sticky is set rather than derived from the text.

**The decision.** The width is the key `w=` in the marker, about 260 pixels by default (a
multiple of the step of the grid). The height is counted by the text, but not endlessly:
above about four hundred pixels the body is cut, the edge is shaded and an "N more lines"
appears, which opens the body whole in a popover — the same one by which the notes of a
block are already shown.

Why not scrolling inside a sticky: on a canvas that itself scrolls and zooms, a nested
scroll is a trap for the mouse wheel. An honest cut and an explicit "show it whole" are
better.

Pulling by a corner with a mouse is work of its own: we already have `resizeEdge()` for the
manual mode, and this would fit it, but on the first pass the size is set by a key and by
the buttons "wider / narrower".

### How it came out: "show it whole" instead of "N more lines"

The cut is done, the number is not. The lines in a body are of different heights: a heading,
an item of a list and a code fence are counted differently, and "7 more lines" would have
come out as an estimate passed off as a count. A plausible lie is worse than none.
"Show it whole" says the same thing and promises nothing.

Pulling by a corner with a mouse is still not there: the width is set by a key and by
buttons with a step of forty pixels. The height is not set at all — it grows by the text up
to the limit.

---

## What there will not be

- **The author and the avatar.** A trace of shared work. In markdown they have nowhere to
  lie, and inventing a record for what is not in the product is lying.
- **An arrow from a sticky to a node.** The edges live inside a block; an arrow between
  blocks is the same task as "an edge between branches" in
  [plan-mindmap.md](plan-mindmap.md), and it has to be solved there, not here.
- **Turning a sticky by a few degrees.** Pretty, does not fit the file with anything but
  one more number, and breaks hitting it with a mouse.
- **A set of colours of its own.** Ten tones of the palette are enough, and a second
  dictionary of colours in the format is forever.

---

## The tests

There is little that is pure in this capability, but what there is is checked with no DOM:

- a quote with a marker → a `sticky` block, a quote with no marker → the note of a block
  (both sides: the second matters more, it is the protection of old documents);
- the parsing and the writing there and back: the body comes back word for word, the empty
  lines and the indents included;
- `at=` without it and with it: with it the block drops out of the column, without it it
  stands in the column in its own place;
- an unknown colour and a crooked `at=` give a remark of the parsing rather than silence;
- the block rendering of the body: a nested numbered list, a heading, a paragraph;
- an embedded document: no document — a visible state; a document that includes itself does
  not hang the drawing.

## The order of the work

1. The format: the parsing, the writing, the rule "a quote with no marker stays a note".
   Without it nothing else makes sense.
2. The layout: a one-node block, `at=`, dropping out of the column.
3. The colour: a solid fill, a pair of inks, the contrast check reading the palette.
4. The surfaces: the rail, the panel, ⌘K, dragging with the coordinates written.
5. The size and the cut.
6. Block markdown in the body — last: a sticky works before it, it simply shows a list as
   lines.
7. The embedded document.
