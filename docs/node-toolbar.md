# The node panel of Whimsical: what every button does and what of it we should do

Taken apart from the code rather than from the icons: the captions were pulled out of
the bundle (`rK(\`…\`)` — the strings of the interface, `tooltip: Z.$bh(\`…\`)` — the
tooltips), the order and the grouping come from the definition of the panel itself.

The key piece was found next to the caption `Curvy`:

```
`object-layout-` [ {M: rK(`Horizontal`)}, {M: rK(`Vertical`)} ]
`object-lines-`  [ {M: rK(`Curvy`)},      {M: rK(`Angular`)}  ]
                 { M: rK(d ? `Expand` : `Collapse`), Ri: `defmod-/` }
```

It removes all the ambiguity of the middle groups: this is not "the style of a node"
but **the direction in which the tree grows** and **the shape of the edges**.

---

## The panel taken apart from left to right

| № | Button | What it does |
|---:|---|---|
| 1 | **B** | bold |
| 2 | *I* | italic |
| 3 | ⋮ | more text: strikethrough, code, headings 1–3, a larger / smaller size |
| 4 | ☰ | a bulleted list inside the node |
| 5 | ⋮ | more lists: numbered, a checklist, a foldable one |
| 6 | 🔗▸ | a link; in the dropdown — an external one, a link to an object, to a block |
| 7 | **@** | a mention of a person |
| 8 | ▮ (highlighted) | **Horizontal** — the tree grows sideways |
| 9 | ⤵ | **Vertical** — the tree grows downwards |
| 10 | ∿ (highlighted) | **Curvy** — the edges as curves |
| 11 | ⌐ | **Angular** — the edges as broken lines (in the tooltips it is called `Elbow`) |
| 12 | ♥♪▸ | **Multicolor**; beside it in the same group `Fill` and `Outline`, in the dropdown — the palette |
| 13 | 🖼 | insert an image |
| 14 | ✨ | AI |
| 15 | ⧉ | duplicate |
| 16 | 💬 | a comment |
| 17 | … | the rest: locking, grouping, `Copy as PNG / SVG / Markdown / Mermaid`, deleting |

Separately: in the same piece of code there is **Expand / Collapse** on `⌘/` — for us
that is <kbd>Space</kbd>.

A curiosity among the findings: Whimsical has `Copy as Markdown` and `Copy as Mermaid`.
That is, what is a source for us is an export format for them.

---

## What of this fits our model

There is one criterion: **can it be expressed in markdown**. What cannot be expressed
we either do not do, or do as a state of the interface with no record in the file — and
then it has to be called that honestly.

### To do: cheap and fits straight away

| Button | How | Estimate |
|---|---|---|
| Strikethrough | `~~text~~`, the markup is drawn already | 15 min |
| A link | `[text](url)` is drawn already, a button and an input field are needed | 1 h |
| **Angular** | a second shape for the edge of a map: a broken line instead of a Bézier, next to `treePath` | 1 h |
| **Horizontal / Vertical** | a second direction of growth for the tree in `tidy.ts`; now only sideways | 2 h |
| An image | `![](url)` in the text of a node, drawn as an `<img>` with a limit on the height | 2 h |

The direction and the shape of the edges are a state of the view, not of the content.
Keep them in localStorage next to the theme and the skin rather than in the file: that is
the same decision as the one already taken for folded branches.

### Done

Strikethrough, a link, `Angular`, `Horizontal / Vertical`, multi-line text and
checkboxes. The details are in the [README](../README.md).

**About lists inside a node — the conclusion has changed.** The plan said "to do", but
during the work it turned out that in markdown a nested list *is* the child nodes:
"a list inside a node" and "the children of a node" are one and the same record. For
Whimsical they differ because a node there is a block of formatted text, while for us a
node and an item of a list are the same thing. So instead of a list inside, multi-line
text (a continuation on an indented line) and the checkboxes `- [ ]` / `- [x]` on the
nodes themselves were made — the things the format expresses honestly.

### To do: needs work on the model

| Button | What is in the way | Estimate |
|---|---|---|
| Headings and the size of the text | in markdown there are none inside an item of a list; only a mark of our own would do | — |
| Fill / Outline | separate "the fill" and "the outline" as two modes; for diagrams it is written into the mermaid `style`, for a map there is nowhere | 2 h for the diagrams |
| A comment | a markdown footnote `[^1]` or an HTML comment; the second is not visible in other readers | 3 h |

### Not to do

| Button | Why |
|---|---|
| The mention `@` | there are no people and no workspace in the model |
| AI | a separate product, not a button of a panel |
| Multicolor | this is about the icons in a node, which we do not have |
| Locking, grouping | a state of the canvas with no trace in the file; little sense while there is no shared work |

### A task of its own

`Copy as PNG / SVG` — the export. It is needed, but it is not a button of the panel, it
is a function of the application: draw a block into SVG with no interface and hand it
over as a file. There is a fuss of its own there with embedding the fonts and with the
fact that our nodes are DOM, not SVG. The estimate: a day.

---

## The order of the work

1. **Strikethrough and a link** — they are written on top of the text panel that already
   exists, half a day for both.
2. **Angular and the direction of the tree** — four buttons, two new branches in the
   layout and in the building of the edges. This is the most noticeable of what is left:
   a vertical tree is asked for most often.
3. **Multi-line text and lists** — the largest piece; it will also open the way to
   headings inside a node, should they be needed.
4. **The export** — when sharing a picture rather than a file becomes necessary.

Items 1 and 2 together give a panel close to Whimsical in composition, minus what makes
sense only for them.
