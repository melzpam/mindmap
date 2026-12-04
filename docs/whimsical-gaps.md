# Whimsical: what was left to take — TAKEN

> **All sixteen items of "what of this to do" are done**, verified against the code on
> 2026-12-03. A table and a code block are kinds in `BlockKind`, and the rail offers
> them; "insert a parent" is `addParent` on ⌥Enter; the way back along a link is
> there — `findAnchor` understands both `#block` and `#block--node`, and ⌘L puts a link
> to a block into the clipboard (copying is not taken as far as a node, only the jump);
> the bends of an edge by hand are in the model and in the markup. Out of the state of
> the view: the presentation, the minimap, "fit the selection", ⌘K, the grid with
> alignment and distribution (`arrange.ts`), equal gaps and the measurement (`snap.ts`),
> folding branches in all four ways, a response on snapping. The export: a choice of
> skin, a PNG into the clipboard, external pictures as a `data:` string — and OPML over
> and above the list. The document stays as a teardown: what they have, what we
> deliberately do not take and where we are ahead.

Taken apart on 2026-12-02 from the current bundles of the application. The first
teardown — [how the canvas is built](whimsical-teardown.md) — answered the question
"what is it made of"; this one answers another: **which capabilities of the canvas they
have and we do not, and which of them are worth doing**.

## How it was obtained

`GET /dashboard` hands back the HTML of the application with no sign-in, together with
all the `modulepreload`s. Nine chunks from `/s/app/assets/`, 21 MB of uncompressed JS:

| Chunk | Size |
|---|---:|
| `app.main` | 5.5 MB |
| `menu` | 5.4 MB |
| `objects` | 2.7 MB |
| `defineProperty` | 2.5 MB |
| `highlight` | 2.4 MB |
| `notifications` | 1.4 MB |
| `pages` | 762 KB |
| `views` | 257 KB |
| `guests` | 151 KB |

There are no sources: `sourceMappingURL` leads to `mapmaker.whimsical.net`, which does
not answer from the outside. On the other hand the names of the ClojureScript namespaces
in the bundle are not minified — out of them **372 `board.*` modules** and **7,270 named
keys** of the form `board.present.state/slide-ids` were pulled. That is more precise than
clicking around the interface: functions that have no button of their own are visible, and
so are the parts each one is assembled from.

The largest groups of modules: `object` (37), `plan` (22), `editor` (20), `connector`
(18), `wireframe` (17), `canvas` (17), `mindmap` (13), `clipboard` (12), `contextbar`
(10).

---

## The findings

### The guides are not one feature but five

```
board.guides.state.alignment      alignment by the edges and the centres
board.guides.state.snap           the snapping itself
board.guides.state.spacing        equal intervals
board.guides.state.measure        measuring the distances between objects
board.guides.state.toggle         the switches: hide-guides?, no-snap?,
                                  snap-to-objects?, haptics?
```

The parameters: `snap-distance` and a separate `focused-pane-snap-distance`. The drawing
layer is called `measurement-guides`; in the debugging there are two switches — for
highlighting the candidates of alignment and the candidates of an interval — plus a typed
error `Error in spacing-candidate-objects`.

Of these five we have two: the snapping and the lines of alignment
([snap.ts](../src/layout/snap.ts), a tolerance of 7 px of screen). There are no equal
intervals and there is no measurement.

A detail of its own: `board.guides.state.toggle/haptics?` and the `sendHaptic` bridge into
the desktop application — a switch in the settings promises a tap on the trackpad at the
moment of snapping. In a browser there is no trackpad feedback, but on a phone there is
`navigator.vibrate`, and a finger is precisely less precise than a mouse.

### The grid

```
board.grid.state/grid-size · hide-grid? · force-hide-grid? · snap-distance
board.grid.state/large-nudge-size
board.grid.state.snap-objects
board.canvas.facets.grid/grid-opacity
```

In the interface there are three independent switches: `snap to grid`, `snap to objects`,
`sticky objects`. Plus a large step of nudging by the arrows, separate from the small one.
We have no grid at all.

### The minimap

`board.minimap.state/minimap-setting` (a setting of how it is shown, not just on/off),
`board.minimap.views/minimap-border`, `viewport-rect-bg`. In the engine
`createMinimapLayer` is responsible for this. We have none.

### The presentation mode — 30 keys

```
board.present.state/slides · slide-ids · slide-count · slide-object-ids
                    slide-visible-object-ids · current-slide-number
                    go-to-first-slide · navigate-to · update-current-slide
                    hide-in-presentation-mode · background-color
                    enter-fullscreen · exit-fullscreen · fullscreen-supported?
                    can-present? · presenting? · start-presenting
board.canvas.facets.present
board.present.sidebar.state · board.present.primary.state
```

A slide is a frame; `shift-,` and `shift-.` walk through the steps, there is a panel of
slides, an "Embed as presentation" and an honest state "No slides" when there are no
frames. A separate mark `hide-in-presentation-mode` on an object — notes that are not
shown to the audience.

### Frames and sections

```
board.frame.section.state/create-section-from-selection · select-section-tool
board.frame.state/set-fold · reset-size · select-frame · selected-frame
board.frame.state.object/object-frame
board.frame.state/press-passes-to-background? · frame-hover-outline-visible?
```

A section is created out of a selection, folds up (`set-fold`), takes in the objects that
fell into it ("Capture frame children"), and a click on its background passes through
rather than selecting the section itself.

We have `kind: 'frame'` in [types.ts:128](../src/types.ts:128) — and that is only a
decoration for a `subgraph` and for lanes: a frame with a caption, not a container.

### The command menu

`command.state/*`, about sixty keys: the categories, a stack of routes (`push-route`,
`pop-route`, `show-back?`), the recent commands (`recent-command-ids`,
`store-recent-and-close`), a search by the keywords of a command (`search-keywords`), a
search across the documents of the workspace (`command.state.files/*`). That is, their ⌘K
is not a list of buttons but navigation.

### The edges

```
board.connector.state/add-label · add-label-at-pos · edit-first-label
                      remove-label · toggle-label-checked
                      remove-connector-segment · add-like-this
board.connector.state.add/preadd-connector-move · user-connector-mode
```

An edge may have several labels, they are placed at an arbitrary point, and a label
sometimes has a checkbox. `remove-connector-segment` is a broken line by hand with points
that can be removed.

We have `bend: {x,y}[]` in [types.ts:113](../src/types.ts:113) already, but only Sugiyama
fills it through dummy nodes ([layered.ts](../src/layout/layered.ts)); a point cannot be
pulled by hand, and it is not written into the file. An edge has one label.

### The map

```
board.mindmap.state/add-parent-node · add-child-node · add-sibling
                    duplicate-child-node · duplicate-selected-node
                    close-gaps · select-closest-node
                    expand-and-scroll-into-view · set-layout · relayout
board.mindmap.canvas/show-collapse-button? · node-child-is-input-object?
board.mindmap.state/drop-image-on-node · rotate-image · flip-image
                    reset-size · edit-image · upload-image
board.mindmap.ai.state/generate-nodes
```

Of this we do not have: inserting a parent above a node, "one more like this", closing the
gaps after a deletion, a jump to the nearest node (our navigation goes strictly along the
tree), and also `Collapse all / level / siblings` and auto-expanding — for us
<kbd>Space</kbd> folds one branch.

Pictures in nodes are a sub-product for them: drop one on a node, turn it, flip it, crop
it, bring back its original size. For us a picture is `![](url)` in the text of a node.

### The selection

```
board.selection.state/zoom-to-selection · select-objects-in-path
                      reorder-selected-objects · selected-objects-with-children
                      deselect-if-invisible · select-active-group
board.contextbar.views.filter-selection
```

"Fit the selection" is almost ready for us: `zoomToFit(padding, only?)` in
[view.ts:686](../src/view.ts:686) already takes a rectangle, and the bounds of the
selection are counted. A lasso (`select-objects-in-path`) and a filter of the selection by
the type of object are not.

### Alignment and order

Six commands of alignment (`alt-a/d/w/s`, `alt-h`, `alt-v`), distribution horizontally,
vertically and by a grid. The order of the layers: `Bring to front` / `forward`,
`Send backward` / `to back`, plus `Lock`. We have none of this.

### The export

`Copy as PNG` in three variants — in the light theme, in the dark one and with a
background — `Copy as SVG`, `Copy as Markdown`, `Copy as Mermaid`, `Copy link to object`,
`Copy link to block`, `Download as CSV` for tables, printing a board.

Our export takes the colours from `getComputedStyle`, that is, always the current skin.

### Tables and code

`common.table.dims.state` — 55 keys for the sizes of rows and columns alone; inserting
and deleting rows and columns, sorting by a column, an export to CSV.

The syntax highlighting in the code blocks is exactly the `highlight` chunk of 2.4 MB.

Our `FENCE` in [md.ts:328](../src/md.ts:328) recognises only
`mermaid|flow|flowchart|graph`; a markdown table and a code block in another language stay
text that goes past the canvas.

---

## What of this to do

The criterion is the same as in the [teardown of the node panel](node-toolbar.md): can
this be expressed in markdown — or is it an honest state of the view, whose place is next
to the theme and the folded branches.

### It fits the format

| What | Why it fits | Estimate |
|---|---|---|
| **A table as a kind of block** | a markdown table is reversible with no syntax of our own, and the "rows × columns" layouter is already in [board.ts](../src/layout/board.ts) | 1–2 days |
| **A code block on the canvas** | ``` ``` ``` is ordinary markdown; the highlighting for 3–4 languages has to be written ourselves, 2.4 MB does not fit into a project of 44 KB | 2 h + the highlighting separately |
| **Insert a parent** | indenting a subtree by one level is a single operation over the text | 30 min |
| **A link to a node** | the internal anchors in [inline.ts](../src/inline.ts) are drawn already, what is missing is the way back: copy the link and fly along it | 1 h |
| **The bend points of an edge by hand** | `bend` is in the model, and the coordinates can be written like the `%% pos` that is already thought up | a day |

### A state of the view, not written into the file

| What | Why it pays off | Estimate |
|---|---|---|
| **The presentation mode** | we already have the slides — they are the blocks of the document; `zoomToFit` can take a rect, the bounds of the blocks are known. What is needed is the arrows, fullscreen and hiding the interface | half a day |
| **The minimap** | the camera is one transform, the extents of the nodes are known: rectangles at 1:N and a frame of the screen | 2–3 h |
| **Fit the selection** | the ready `only` parameter of `zoomToFit` | 15 min |
| **⌘K** | at the moment the commands of the panel can only be got at with a mouse; on a phone there are no keys at all | a day |
| **The grid, alignment, distribution** | needed exactly where a diagram ends up after the first move by hand | a day for all of it |
| **Equal intervals and the measurement** | a continuation of [snap.ts](../src/layout/snap.ts): the same candidates, a different hint | half a day |
| **Folding branches wholesale** | `Collapse all / level / siblings` — on top of the state of folded branches that is already there | 40 min |
| **Vibration on snapping** | `navigator.vibrate` on a phone instead of their trackpad | 15 min |

### The export

| What | Estimate |
|---|---|
| A PNG and an SVG in a chosen skin rather than in the current one | 2 h |
| A PNG into the clipboard rather than only as a file | 1 h |
| External pictures in a PNG — through a dataURL before rasterising (closes a known limitation) | 2 h |

### Not to do

| What | Why |
|---|---|
| Wireframes, icons, emoji, freehand | a different product; decided back in the first teardown |
| Comments, voting, a timer, multiplayer, a workspace | a server and people in the model are needed |
| AI generation of nodes | a separate product, not a button of a panel |
| An import from Miro, FigJam, Lucidchart, Excalidraw | for us an import is markdown and mermaid, which people write by hand |
| **The order of the layers, locking, groups** | they look cheap, but our drawing order is the order in the file, and locking and a group have nowhere to live in markdown. Either lie to the file or keep an invisible state in the text; neither is worth four buttons |
| Frames as containers | we already have a container and it is better: a block of the document. A markdown section *is* a frame, only with a name that is visible in the text |

---

## The order of the work

Gone through whole, in this very order; most of it in the pass of
[plan-canvas.md](plan-canvas.md).

1. **A presentation by blocks** — the cheapest of the noticeable ones: half of it is
   written already for the sake of "fit to the screen".
2. **The minimap and "fit the selection"** — the same knowledge of the extents, two
   different uses.
3. **A table and a code block** — an extension of the format rather than of the
   interface: the canvas starts to show what is in the file already and now simply flies
   past.
4. **⌘K** — when the commands become more numerous than fit into a panel.
5. **The geometry of the manual mode** — the grid, alignment, distribution, intervals, the
   measurement: one pass over [snap.ts](../src/layout/snap.ts).
6. **The export and the small things of the map** — as the occasion arises.

## Where we are ahead

`Copy as Markdown` and `Copy as Mermaid` are an export format for them; for us that is the
source, and it is not worth losing for any one feature from the list above.

Their recent releases are pictures in maps, breaks in the edges at the crossings, pasting
from anywhere, multi-page files, a side search, code blocks, a dark theme. Three out of
seven we already have, and the breaks at the crossings are done by the same device — a
stroke of paper under the line.
