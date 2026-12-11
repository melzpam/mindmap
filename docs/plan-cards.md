# A list that becomes cards: the layered picture

> The task: a diagram of four tinted boxes standing one under another, each holding a
> row of cards, each card a heading and three lines of text; a label in the left margin
> against every box, a note in the right one; arrows between the boxes with words on
> them; a legend at the foot. The kind of picture an architecture is explained with.
> Today our canvas cannot draw it, and this is what it would take.

The example below is the picture itself, written out in English — the rules of the
project allow no other language in the repository, and the structure is what matters
here, not the words.

---

## What the picture is made of

| The part | What it is | Have we got it |
|---|---|---|
| a tinted box with a title and a sub-title | a group of cards | **no** |
| a card: a heading and three lines under it | a node whose text is several lines | a list item already keeps its continuation lines, and `.mm-multiline` draws them left-aligned; the first line is not a heading, and the box is not a card |
| five cards in a row, two in the row below | rows inside a group | **no** |
| the numbers 1…5 in circles on the cards | a badge | **no** |
| one card outlined with a dashed stroke | a card that stands apart | **no** (an edge has `line=dash`, a node has nothing) |
| the labels in the left margin: THE REQUEST, LEVEL 3… | a row's name beside the row | `layoutBoard` already prints lane names in the left margin |
| the notes in the right margin: ANSWERS FOR IT… | a note against a row | **no** as a part of the block; a sheet put there by hand does it today |
| the arrows between the boxes, with "the request" and "the answer" on them | links between blocks | there, with three line styles, a caption and a head that can be taken off |
| the two-headed arrow between two cards | a link both ways | **no**: `<-->` is not read |
| the dashed arrows past the levels | a link that is an exception | there, `-.->` |
| the legend at the foot | three rows of samples | a sheet, by hand |
| the big heading and the lead over the whole thing | the document's own title | the title lives in the crumb, and the lead is lost between two headings |

Eight of the thirteen rows are a single new thing: **a group of cards**. The rest are
either already ours or a few lines apiece.

## What not to invent

Four mechanisms already carry most of the weight, and the design leans on them rather
than beside them.

1. **A list already holds a card.** `parseMindmap` folds a line indented under an item
   into that item's text, and the view marks such a node `.mm-multiline`. A heading with
   a body is therefore not a new kind of content — it is a node whose text has a first
   line and a rest.
2. **A grid of rows and columns is laid out by [board.ts](../src/layout/board.ts)**, and
   it already prints a row's name in the left margin and paints the bands. A group of
   cards is that engine with the columns counted by width instead of being named.
3. **A block already has a place of its own** (`at=` in a marker above it) and a heading
   one drags it by; a sheet already has a colour and a width of its own (`color=`, `w=`).
   A group needs no new way to be moved or named, and the keys for its colour and width
   are borrowed rather than invented — today a block's marker knows only `at=`, and
   `color=` and `w=` would join it there.
4. **Links already join any two objects** with a caption and a style, and they are
   written as rows one can click on GitHub. The arrows between the boxes are those rows.

## The proposal: `kind=cards`

A nested list under a marker. The marker is the format's universal carrier — it is how
a sheet, a links block and a place are written already.

````md
## The access gateway

<!-- mm: kind=cards color=mustard rail="Level 3" aside="The AI team — the gateway and the judge; security with legal and HR — the access policy" -->

the Company Brain connector: one door and one control point

1. **Reading the request**
   Who asks: the account, the department, the post. What for. A vague request is sent
   back for one more word
2. **Routing**
   Which aggregates answer the question. Raw data only where the aggregates fall short
3. **Collecting**
   Takes the data from several sources and brings them together
4. **The judge**
   Checks what was collected against the post, the rights and the purpose: to show, to
   summarise or to withhold
5. **The answer**
   Only the allowed data, in the shape that was asked for, with the source and the period

- **The access policy** — the role, the post, the department, the kinds of data. What
  the policy closes never reaches the collecting
- **The journal** — who asked, what for, which sources, what was shown and what was not
````

Six rules, and every one of them is a reading of ordinary markdown rather than a syntax
of our own:

| The writing | What it becomes |
|---|---|
| the first paragraph after the heading | the group's sub-title, beside its name |
| an item of a list | a card |
| the bold run at the head of an item, or its first line | the card's heading; the `—`, `:` or line break after it is swallowed |
| everything else in the item | the card's body |
| **an ordered** list | cards with 1, 2, 3 … in a circle |
| two lists one after another | two rows of cards |
| `<!-- mm: line=dash -->` on an item | that card's outline is dashed |

The two lists are the quiet victory here: the picture's gateway is five numbered steps
and two wide cards under them, and in markdown that is exactly an ordered list followed
by a bulleted one. Nothing had to be invented to say "a new row starts here".

**`line=` on a card means its own outline, not a line to a parent.** In a map the key
says how the branch is drawn to its parent; a card has no parent and no branch, so the
only line it has is the one around it. One key, two readings, each the only one possible
in its block.

**What is written back.** The canonical form is the one above: the heading bold on its
own line, the body indented under it. The `—` form (`- **Routing** — which aggregates…`)
is read and turned into the canonical one on the first edit — the same bargain the
format already strikes with the `after a1` of a gantt: we read more than we write.

## How it is laid out

- The cards of one row share a width (the widest of them) and a height (the tallest).
  That is what makes a row read as a row; an honest fit to the text makes a ragged fence.
- A row wraps when it would run past the group's width: `w=` if it is given, otherwise
  five cards or 1100 px, whichever comes first.
- The frame is drawn around the cards with a padding of 16, the title on the first line
  inside it, the sub-title beside the title in the colour of a caption.
- The tint of the frame is `color=` taken at a tenth of its strength — the same mixing
  the bands of a board already use.
- The group's height follows its rows; nothing is stretched to a common size.

The engine is `layoutBoard` with the columns computed instead of named. Whether that
becomes a flag inside it or a `layoutCards` beside it is a question for the hands: the
difference is thirty lines either way, and the wrapping is the only truly new part.

## The margins

The label on the left and the note on the right could both be sheets placed by hand —
and that is exactly why they should not be. A sheet put beside a group has to be put
there again every time the group grows a card; the alignment that carries the meaning is
kept by the eye and lost on the first edit. So both are the group's own properties:

- `rail="Level 3"` — printed in the left margin against the top of the frame, in the
  small capitals the board's lane names already use. The name is deliberate: in
  `board.ts` a lane is a row with a name in the margin, and this is the same thing.
- `aside="…"` — printed in the right margin against the top of the frame, with a rule in
  the group's colour down its left side. The word before the colon is set in small
  capitals, so `aside="Answers for it: the head of the department"` gives the picture's
  two-part note without a second key.

Both are optional, and a group without them is simply a box of cards.

**Marker values must learn quotes.** `markPairs` splits the marker's body on whitespace,
so no value may hold a space today. One regular expression in that function and one
quoting rule in the writing side fix it for every key that will ever want a phrase. The
frontmatter already strips quotes from its values, so the shape is not a new one either.

## Three small things outside the block

1. **`<-->` for a link both ways.** The picture's CRM and accounting exchange data, and
   that is one line with two heads, not two lines. The parsing of a link's arrow is a
   table; this is a row in it, and a second head on the drawing.
2. **Two links between the same pair stand apart.** Today the geometry draws from edge
   to edge, so "the request" and "the answer" would lie on top of each other. They should
   fan: the n-th link of a pair is shifted by a step along the edge it leaves. Without
   that, every picture of this shape needs a route laid by hand.
3. **The document's title on the canvas.** `# Company Brain` with the lead under it is
   the picture's own heading, and today it lives in the crumb while the lead becomes a
   note. A frontmatter key (`title: canvas`) would draw both at the top left of the
   content, in the serif the style guide already names for a heading. The frontmatter
   mechanism takes a new key in one line.

## What stays in the hand

**The legend.** Three rows of line samples and their meanings. A sheet with text can say
it today; a sheet cannot draw a dashed stroke. Drawing a legend out of the styles the
document actually uses is a pretty idea and a different one — it is not needed to draw
this picture, and a picture needs a legend only when its author decides it does.

**Rotated text.** The picture turns its margin labels on their side because its margin is
narrow. Ours will print them straight. Rotation is a property of a text decoration, half
a day of work, and it buys one of thirteen rows — later.

**A card that spans two columns.** The picture does not need it: its wide cards are wide
because there are two of them in the row, not because one is twice the other. Adding
`span=` before a picture asks for it would be guessing.

## The order of the work

| # | What | What it buys | Roughly |
|---|---|---|---|
| 1 | `kind=cards`: the parsing, the layout, the drawing of a card and a frame | the picture's four boxes stand on the canvas, with their cards, numbers and tints | the bulk of it |
| 2 | quoted marker values, `rail=`, `aside=` | the margins, and every future key that wants a phrase | small |
| 3 | `<-->` and the fanning of parallel links | the arrows between the boxes read right | small |
| 4 | the title and the lead on the canvas | the picture has its own heading | small |

Stage 1 alone draws the picture; the other three are what makes it look like the one
above rather than like a stack of boxes. The legend and the rotation are not in the list
on purpose.

## What could go wrong

- **A list already means a map.** Everything hangs on the marker: a list under
  `kind=cards` is cards, a list without it is a map, and a mistyped marker silently gives
  a tree. The parser's remark for an unknown marker already exists and must cover this
  one; the block's menu should also offer "draw as cards / as a map", so the thing can be
  turned without finding the comment in the text.
- **Cards are not a tree, and the canvas is full of tree gestures.** Tab makes a child,
  the circle on the edge grows a branch, dragging reorders a subtree. In a group of cards
  a child means nothing. Either the gestures that have no meaning are quietly off there,
  or a third level of the list becomes the lines inside a card. The first is honest and
  smaller; the second is a feature nobody asked for.
- **GitHub must keep reading it.** The canonical form renders as a numbered list with a
  bold lead and the body in the same paragraph — readable, which is the whole promise of
  the format. The `—` form reads even better and is why it is accepted at all.
- **One block or four?** The picture is four groups standing one under another, and that
  is the column blocks already fall into. Making the whole picture one block would mean
  inventing a container of containers for no gain: the arrows between the groups are
  links, which cross blocks by design.
