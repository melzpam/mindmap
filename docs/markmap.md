# markmap: what it does better and what of that to take — TAKEN

> **All six items of "what I propose to take" are done**, verified against the code on
> 2026-12-03. The notes are `.mm-note`, a dot on the nearest node; the form of the magic
> comment is `<!-- mm: key=value -->`; the `classic` theme is the third item in "View";
> the remarks of the parsing are `doc.warnings` and the menu "The parsing did not
> understand" on a click on the summary; frontmatter as an optional override of the view
> is `parseFront` with the keys `skin`, `theme`, `grow`, `lines`; `==highlighted==` and
> an `<img>` with sizes are in [inline.ts](../src/inline.ts). The section "what we do not
> take" stands.

A teardown of [markmap](https://github.com/markmap/markmap) — the project closest to us
in intent: the same refusal of a format of its own, the same thought that "a map is
markdown". Read from the sources of version 1.1.2 (a clone from 2026-12-01), not from the
site.

This is a teardown for the sake of borrowing rather than a comparison of products:
markmap has 13 thousand stars and eight years of history, and there is nothing to argue
about here. There is one question — what it thought up better and what of that fits us.

## How they differ at all

**markmap is a reader. We are an editor.** In the public API of the view
([view/src/markmap.ts](https://github.com/markmap/markmap/blob/master/packages/view/src/markmap.ts))
there are twenty-odd methods, and not one that changes the text: `setTree`, `setFolded`,
`focusNode`, `expandAll`, `foldToLevel`, `zoomBy`, `fit`, `hitAt`. The words
`contenteditable`, `editable` and the like are not in the sources at all. A map is edited
in a neighbouring editor — in VS Code, in a field on a site — and markmap draws it.

Everything else follows from that. It needs no manual layout, no history, no clipboard, no
group selection, no moving of nodes, no panel above a node — it has not one of these
things, and that is not a shortage but a different task. The sizes are close all the same:
10.4 thousand lines of sources for us against 7.3 for them (with no tests on either side)
— that is, the whole editor costs us about a third on top rather than a second project of
the same size.

And the other way round: it can be a library. Eleven packages (`parse`, `core`, `render`,
`view`, `canvas`, `toolbar`, `element`, `autoloader`, `cli`, `page`, `plugin-math`), an
autoloader that turns `.markmap` blocks on someone else's page into maps as it scrolls, a
web component, a CLI. We are an application; there is nothing to embed us into someone
else's page with.

---

## The syntax: where theirs is more convenient

### Headings are branches too

In markmap **both the headings and the items of a list become nodes of one tree**: `#` is
the root, `##` a branch of the first level, and a nested list continues it deeper. A ready
README opens as a map with not a single edit.

For us `##` begins a **new block** — a separate diagram on the canvas — and a map is only
a list under it. A document of nine sections is nine diagrams for us, for them it is one
map with nine branches.

Which is better depends on what kind of document it is. Their way is stronger on ordinary
text: any article is visible as a tree. Ours is stronger on a document made of several
diagrams of different kinds: for us a gantt may lie under one `##` and a board under
another, while a code block never becomes a map for them.

**Whether to take it.** Whole — no, that would change the model of the document. But one
thing is worth taking: at the moment nesting inside a block is set **only** by a list,
and `###` headings inside a block mean nothing. Allowing `###` as a node inside a map is a
cheap approximation of their model that does not touch the borders of the blocks.

### Notes — their best idea

Everything that is neither a heading nor an item of a list — a paragraph, a quote, a
table, a code block — becomes a **note** on the nearest node: a dot next to the caption,
and a click opens a popover.

```markdown
## The release

Do it in order and stop at the very first error.

- Put the version tag

  ```sh
  git tag v1.0.0
  ```
```

The paragraph belongs to the heading, the code block to the item of the list. The map
stays short, the document whole.

For us everything that was not parsed lies in `doc.lines` and is **not visible at all** on
the canvas. The text is kept when writing, but there is no way to get at it from the map.

**This is a direct improvement, and it is ours in spirit**: the format already allows it,
there is nothing to draw but a dot, and we already have a popover — a menu on the same
primitive. The cheapest large win in the whole teardown.

### The settings in the document itself

```markdown
---
markmap:
  theme: cards
  layout: two-sided
  colorScheme: auto
  foldLevel: 2
---
```

Frontmatter with a `markmap` key, and then a check by a schema
([core/src/options.ts](https://github.com/markmap/markmap/blob/master/packages/core/src/options.ts)):
every key has a validator, unknown keys and unfit values give a warning rather than
breaking the map in silence. The colours are separately checked for safety — they end up
in a `<style>`, and `isSafeCSSValue` does not let `;{}<>` or comments in there.

Our settings of the view live in `localStorage` as nine keys (`mm-skin`, `mm-theme`,
`mm-grow`, `mm-lines`, `mm-minimap`, `mm-grid`, `mm-haptics`, `mm-lib-open`, `mm-hint`)
and do not get into the file. That is deliberate — the view is not the content — but the
decision has a price: having opened the same file in another browser, a person gets a
different map, and having sent it to a colleague cannot pass on that their tree grows
downwards.

**Half of it is worth taking.** Not to move the state of the view into the file whole, but
to let the document **set** it if the author wanted to: frontmatter as an optional
override, with `localStorage` as the default. And to take the check by a schema with
warnings whole: at the moment a `%% pos` of ours with rubbish in it is ignored in silence.

### The magic comments

```markdown
- item 1 <!-- markmap: foldAll -->
## heading 2 <!-- markmap: fold -->
```

A comment at the end of a line, invisible in any other rendering of markdown.

**We arrived at the same thing independently.** In [plan-mindmap.md](plan-mindmap.md)
exactly this carrier was proposed for the colour of a branch and the type of an edge
(`- Development <!--c:sage-->`). The difference is in the shape: they have a namespace and
a word of action (`<!-- markmap: fold -->`), while mine was short (`<!--c:sage-->`).

**Their form is better, and it is worth taking.** `<!-- mm: color=sage -->` reads with no
documentation, will not collide with someone else's comment and leaves room for the keys
that come next. The eight extra characters in a line are an honest price for it still
being clear a year later what this is.

We part ways on something else: markmap puts the **state of folding** into the file, while
we keep it in memory. Their choice is explainable — a reader has nowhere else — but
"folded" is not a property of the document, it is how it is being looked at right now.
Here we stay with ours.

### The small things of the markup

| | markmap | ours |
|---|---|---|
| `**bold**`, `*italic*`, `` `code` `` | yes | yes |
| `~~struck through~~` | yes | yes |
| `==highlighted==` | yes | **no** |
| `- [x]` a checkbox | yes | yes |
| `![alt](url)` a picture | yes | yes |
| `<img width height>` with a size | yes | **no** |
| `$e^{i\pi}$` formulas | a plugin | **no** |
| a link | yes | yes, plus a jump inside the document |

An `<img>` with explicit sizes is a clever small thing: the picture is laid out at once,
with no waiting for it to load. For us a node with a picture is first measured empty and
then laid out again on the `load` event — a working solution, but on a document with a
dozen pictures that is a dozen re-layouts.

---

## What is done better by them

**Notes instead of lost text.** Described above. The main thing.

**Themes are data, not a branch in the code.** A theme for them is an object with
`tokens`, `node.render`, `node.anchor`, `edge.render`
([render/src/themes/classic.ts](https://github.com/markmap/markmap/blob/master/packages/render/src/themes/classic.ts)).
Three themes (`classic`, `cards`, `minimal`) and three layouts (`tree`, `two-sided`,
`org-chart`) combine freely — nine looks out of six descriptions. We have two themes
(`card`, `branch`) sewn into the CSS and into `view.ts`, while "two sides" and "the tree
downwards" are separate flags of the layout. They combine, but to add a third theme means
writing branches in three places.

**Two renderers.** SVG for ordinary maps and canvas for very large ones
(`packages/canvas`). We have one path — DOM plus one SVG; it is faster than SVG on text,
but on a map of thousands of nodes a thousand DOM elements will take their toll. We have
not measured this.

**A check of the settings with warnings.** Described above.

**An export in Node.** A map is drawn into SVG and PNG not only in a browser but from a
CLI too — that is, in a documentation build. Our export is only from the application, by
hand.

---

## What is better with us

Not for the score, but so as not to break it while borrowing.

**Editing.** A map can be built, not only looked at: <kbd>Tab</kbd>, <kbd>Enter</kbd>,
moving with the mouse, undo, a markdown clipboard.

**More than one diagram.** Diagrams, lanes, boards, a gantt, a sequence, a user journey —
in one document, out of the same markdown. markmap can do a map and only a map.

**A manual layout.** Positions, snapping to neighbours and to the grid, alignment, equal
intervals, the bend points of an edge — and all of it in the file, as mermaid comments.
markmap's layout is always automatic; a node cannot be moved.

**A two-way link with the text.** A markdown editor next to the canvas, editing in both
directions, re-reading the file from disk. markmap's editing is one-way: from the document
into the map.

**Work with a finger.** The gestures, large targets, the vibration motor. In the tracker
of obsidian-mind-map half the reports are a broken mobile; markmap has gestures
(`view/src/gestures.ts`), but there is nothing to edit there anyway.

---

## Classic: what it is and what to take

`classic` is the original look of markmap, the very one it is recognised by. Taken apart
from [themes/classic.ts](https://github.com/markmap/markmap/blob/master/packages/render/src/themes/classic.ts):

| | markmap classic | our `theme-branch` |
|---|---|---|
| The caption | underlined by the line of the branch | with no frame, the line separate |
| The thickness of the line | `1 + 3 / 2^depth` → 4, 2.5, 1.75, 1.4 | `max(2, 9 − (depth−1)·2.4)` → 9, 6.6, 4.2, 2 |
| Where the edge ends | **at the end of the underline** | in the middle of the side of the node |
| The shape | an S-curve through the middle of the span | a cubic with the whiskers outwards |
| The circle of folding | radius 6, at the outer end of the underline | being added now, −5 px from the side |
| The colour | the branch of the first level, inherited | the same |

**The main thing in classic is not the underline but the fact that it is one line.** The
edge arrives at the node and **continues under its caption** in the same colour and the
same thickness, and from the end of the underline the edges to the children go out.
That is why the map reads as a branch of a tree with words written along it rather than as
a set of captions joined by lines. In our `theme-branch` there is no frame, but the line
arrives at the middle of the side and breaks off — the caption stands **beside** the
branch rather than **on** it.

The technique is simple, and we have everything for it:

1. `anchor` — the point where an edge goes out. For classic that is the end of the
   underline, that is, the corner of the node along its bottom rather than the middle of
   the side. For us that is `treePath`, and "along the branch / across" is counted there
   already; changing `across` from the middle to the bottom is one line.
2. The underline is a `border-bottom` on the node in the colour `--branch` and the
   thickness `branchWidth(depth)`. The element is already painted by the `--branch`
   variable.
3. Reduce the thickness: our 9 pixels at the first level look fat next to their 4, because
   for us that is a line **between** the nodes, while for them it is also an underlay
   beneath the text. As soon as the caption sits on the line, the former thickness will
   become heavy.

**I propose not to change `theme-branch` but to add a third theme.** It does not coincide
with ours in any of the three decisions, and a theme for us is a switch in the "View"
menu, where a third item is cheaper than an argument over which `branch` is the right
one.

The price is honest: our themes are sewn into the CSS and into `view.ts`, and a third one
will first require what markmap already has — moving a theme into data. It is sensible to
do that exactly now, at the third theme, rather than at the fifth.

---

## What I propose to take, in order

1. **The notes.** Text that did not become a node as a dot on the nearest node, opened by
   a click. The largest by benefit, and the format does not change at all: everything
   lies in `doc.lines` already.
2. **The form of the magic comment.** `<!-- mm: key=value -->` instead of the short form
   from [plan-mindmap.md](plan-mindmap.md) — to be decided before the colour of a branch
   drives off into the files, otherwise both will have to be supported.
3. **The `classic` theme.** As the third item in the "View" menu, together with moving a
   theme into data.
4. **A check of the settings with warnings.** At the moment an unfit `%% pos` vanishes in
   silence; it should say what is wrong with it.
5. **Frontmatter as an optional override of the view.** A document may say "look at me as
   a tree downwards"; if it did not say so, it is taken from `localStorage`.
6. **`==highlighted==` and an `<img>` with sizes.** Two small things of the markup, both
   cheap, and the second also removes the re-layout on `load`.

## What we do not take

**Headings as branches of one tree.** It would change the model of the document, in which
`##` is the border of a block and blocks come in different kinds. Instead — `###` as a node
inside a block that is a map.

**Folding in the file.** "Folded" is how it is being looked at now, not what is written. A
reader has no choice, we do.

**The canvas renderer.** A second path of rendering for the sake of maps that nobody has
built with us yet. First measure DOM on a thousand nodes, then decide.

**The packages and the web component.** We are an application, not a library. Embedding is
a different product, and it should not be started with the packaging.
