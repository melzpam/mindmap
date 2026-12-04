# The plan: the debt, the refactoring and the speed

A teardown of all the code of the project as of 3 December 2026: 12,432 lines in `src`,
3,235 in `test`. Every statement here is either shown by the code with a link to a line
or measured; where it could not be checked, that is said plainly.

The main conclusion first: the code is good. The parsing of the format, the layouts and
the rules of the panels are clean modules with tests, the speed is measured and fits the
budget. The debt gathered in three places, and all three are a consequence of one and the
same thing: what did not become a clean module stayed in `app.ts`.

---

## What it was measured with

The measurements are on this machine, a dev build, Chrome in the preview panel. The
document for the load is a 10×10×10 tree, 1,111 nodes, 18 KB.

| What | The demo (80 nodes) | The load (1,111 nodes) |
|---|---:|---:|
| `parseDoc` | 0.22 ms | 0.68 ms |
| `serializeDoc` | 0.05 ms | 0.22 ms |
| A full rebuild (`relayout` synchronously) | — | 7–35 ms |
| A frame of an animation, the JS work | — | 2 ms (p90 — 3 ms) |
| Frames longer than 50 ms over three foldings | — | 1 (91 ms, 45 ms of it JS) |

The numbers agree with the [table in the README](../README.md#speed), taken on an M2 on a
production build: 3,900 nodes — a rebuild of 96 ms, a frame of 6.1 ms.

Two conclusions follow from this, and they determine the whole order of the work below.
The first: the parsing and the writing of markdown cost fractions of a millisecond, and a
snapshot of the history on every edit is the right decision — the circle costs 0.27 ms.
The second: only one place is dear — the frame of a rebuild, where the text of all the
nodes is measured. Everything else in a frame costs 2 ms at a thousand nodes, and there is
nothing to optimise there — there one can only remove what is superfluous for the sake of
cleanliness.

---

## 1. What is broken or diverges from the promise

### 1.1 The circle markdown → model → markdown does not close on mermaid blocks — DONE

The README promises: "Saving returns the file as it was". At the level of the document
that is true — prose, tables and other people's fences are copied word for word. Inside a
mermaid fence the block is written anew out of the model, and the author's record is
rewritten into the dialect of the serialiser.

`serializeDoc(parseDoc(example.md))` differs from the source by 29 characters in thirteen
lines. Five different losses:

| What was in the file | What it became after saving | What was lost |
|---|---|---|
| `human --> publish[Publication]` | `review -->\|no\| publish[Publication]` | the label of a node drives off to the first mention |
| `publish -.rollback.-> draft` | `publish -.->\|rollback\| draft` | the author's form of the label of an edge |
| `Layout          :done, …` | `Layout :done, …` | the alignment of the columns in a gantt |
| `Render :done, a2, after a1, 10d` | `Render :done, a2, 2026-01-20, 10d` | **the link between the tasks**: `after a1` turns into a date |
| `root((Product))` | `((Product))` | the name of the root of a mermaid map |
| `s1 --> s2 --> s3 --> s4` | four separate lines | a chain of edges |

The fourth line is the only one already written into the README as a known gap. The other
five are declared nowhere, and the consequence of all of them is the same: a person opened
a document, moved one node in one diagram — and got a diff of thirteen lines in four
others. For a project that stands on the file being the truth, that is the dearest debt of
all the ones found.

**What to do.** Do not touch the serialiser, but stop calling it where it is not needed.
During the parsing remember in the block its source lines and its canonical form
(`serializeBlock` of the model just parsed). When writing, compare the canonical form with
the present one: if it matches, the model has not changed since the parsing, and the source
lines go into the file word for word; if it diverges, the block was edited, and a new
record is written. The author's formatting lives exactly until the moment the person
changes that diagram themselves.

The price: a field in `Block`, a dozen lines in `parseDoc` and `serializeDoc`, one extra
serialisation during the parsing (0.05 ms for the whole demo document). It is checked by a
one-line test: the circle on `example.md` is obliged to close character for character.

It came out exactly like that: two fields `srcLines` and `srcCanon` in `Block`, eight lines
in `parseDoc`, the function `blockLines` in `serializeDoc`. The circle on `example.md`
closes character for character (3016 characters), and the test was added first in
`markdown.test.ts`. A full rewrite used to change 28 lines in four blocks of the demo
document: dates instead of `after`, the alignment of the gantt columns, the chain
`s1 --> … --> s6`, `root((Product))` with no identifier (mermaid no longer reads that one)
and the form of the label `-.rollback.->`. Five tests used to check these normalisations
through the circle — now they check them at the writing itself, through `serializeBlock`,
and at the same time demand that an untouched block come back word for word.

### 1.2 An edit in the markdown panel loses the embedded documents — DONE

`applyDoc` puts the new document in place and calls `resolveEmbeds`
([app.ts:193](../src/app.ts:193)) — without that a sticky with `embed=yes` has no text to
show. The second path of putting a document in place, `applyFromText`
([app.ts:4318](../src/app.ts:4318)), does the same thing but does not call `resolveEmbeds`.
So after any edit in the markdown panel an embedded document vanishes until the next
reload.

That is a conclusion from the code; I did not check it live — there are no stickies in the
demo document, and setting up an experiment on an open document at that moment was not an
option. The check is three steps: a second document in the library, a sticky with a link to
it and `embed=yes`, an edit of any line in the panel.

It is fixed by one line. But the cause is not a forgotten line, it is that there are two
paths of putting a document in place and they are almost the same: `applyDoc` and
`applyFromText` differ by three calls out of six. They are worth bringing together into one
with flags.

The three-step check confirmed everything — and found that there were not two paths but
three, and the worst of them is not named above. The very first document is parsed right in
the declaration (`app.ts:65`) and gets onto the canvas at the end of the file, bypassing
`applyDoc`: that means a sticky with a link used to show "The document … is not in the
library" straight after the page loaded, before any edit — and one only had to do something
and the embedding appeared. This would have fixed itself had there been one path.

Done: `applyFromText` is reduced to one call of `applyDoc` with flags (`fit`, `animate`,
`keepUid`), `resolveEmbeds` stayed inside `applyDoc`, plus one explicit call in the "start"
section — with an explanation of why it is there. At the same time editing the text stopped
leaving the note window of the old document open. A lesson for the future: the first
version put `resolveEmbeds(doc)` next to the declaration on line 65, the types kept quiet
about it, and the application did not come up — `MARK_LINE` is declared below, and the call
fell into the dead zone of a `const`. Only a run catches that.

### 1.3 `flash` quenches itself — DONE

`flash(text)` writes a message into the summary and sets `setTimeout(updateStats, 1600)`
([app.ts:4251](../src/app.ts:4251)) without cancelling the previous timer. Two messages in a
row and the second will disappear after what is left of the first, that is, almost at once.
One line of `clearTimeout`.

### 1.4 Dead code — DONE

| Where | What | A note |
|---|---|---|
| [edges.ts:177](../src/layout/edges.ts:177) | `borderPoint` | a wrapper over `anchor`, called by nobody |
| [md.ts:919](../src/md.ts:919) | `pathOf` | not called |
| [md.ts:913](../src/md.ts:913) | `walkVisible` | calls only itself |
| [gantt.ts:22](../src/layout/gantt.ts:22) | `LABEL_WIDTH` | a re-export of `LABEL_W` into nowhere |
| [view.ts:219](../src/view.ts:219) | `lastFrameMs`, `onFrame` | written every frame, read by nobody |
| [view.ts:783](../src/view.ts:783) | `n.sx = n.alive === 0 ? n.ax : n.ax` | both branches are the same |
| [app.ts:319](../src/app.ts:319), [app.ts:1022](../src/app.ts:1022) | `DAY_MS` and `DAY` | one and the same constant under two names |
| [app.ts:288](../src/app.ts:288), [app.ts:434](../src/app.ts:434) | `_n` in `toggleMark`, `setColor` | the parameter is not used |

`noUnusedLocals` is switched on in the tsconfig, but it does not catch exported things and
parameters — hence the list. `noUnusedParameters` is worth switching on, it is clean.

All eight lines of the table were removed; `noUnusedParameters` is switched on and keeps
quiet on the present code. A caveat for the future: it deliberately skips a name with an
underscore, so it is precisely `_n` that it would not have found — the list above was
gathered by reading, and the flag stands as a fence for new code. Together with
`lastFrameMs` the measurement of the time of a frame in `frame()` went too: there was
nobody to read it, and the speed has to be measured from the outside anyway. Exported dead
code (`borderPoint`, `pathOf`, `walkVisible`, `LABEL_WIDTH`) is caught by no flag — only by
reading or by a tool like `knip`.

### 1.5 The tests are not checked by the types — DONE

`tsconfig.json` says `"include": ["src"]`. That means `tsc --noEmit` in `npm run check`
goes past the `test` folder, and `node --test --experimental-strip-types` only strips the
types rather than checking them. 3,235 lines of tests live with no type check: a test may
call a function with wrong arguments and quietly do something other than what is written in
its name.

It is fixed by adding `"test"` to `include`. That has to be done as a separate step:
probably errors will come out that nobody has seen so far.

39 errors came out, but only three of them were real: an `m` with no check for `null` in
`edges.test.ts` and an unused import in `inline.test.ts`. The remaining 36 were "the module
`node:test` was not found" and the same about `node:assert/strict` and `node:fs`. We did not
install `@types/node` for their sake: the built-in modules are described in
`test/node.d.ts` to the extent the tests call them — and `ok` is declared there as narrowing
(`asserts value`), which made the first finding disappear by itself. That the check is real
is visible by experiment: a `serializeDoc(42)` written into a test stops `npm run check`.

### 1.6 The small things — **DONE**

- ~~`Store.put` swallows the exception of `setItem`.~~ **Done.** The decision was right — a
  full quota must not drop the canvas — but the person was not told about it, and they went
  on editing a document that is no longer saved. Now the store has an `onStuck` and a
  `live`, and the message goes into the same summary as the rest. It speaks on the
  transition rather than on every write: otherwise on a long text the message would pour
  once a second. Two fields rather than one, because the store comes up first and on a first
  launch already writes the example into it — and the summary to show it in does not exist
  yet; so the application first asks `live` and only then subscribes.
- ~~`place` presses the panel against `canvas.getBoundingClientRect()`, which is eight
  pixels wider than the window.~~ **The item was wrong, but the error is real.** The canvas
  is exactly flush with the window, and the margin on the right is exactly eight pixels —
  that is measured. The trouble is elsewhere: `.ctx` had `max-width: calc(100vw - 16px)`,
  with no `--lib` and no `--pane`, unlike the top panel. An open markdown editor narrows
  the canvas, the panel stays the same width, butts into the left edge — and hangs over the
  editor, exactly contrary to what the comment at `place` promises. Measured before: the
  canvas 236 px, the panel 276 px, an overhang of 48 px. After the correction of the
  max-width: eight on the left, eight on the right, and the buttons scroll inside.
  That same error turned out to have a twin — in the media query for a narrow screen the
  same `max-width: calc(100vw - 16px)` stood at `.bar`, overriding the main rule where
  `--lib` and `--pane` are accounted for. There it is worse: the panel does not hang over
  the editor, it goes under it (the editor has a `z-index` of 25, the panel 10), and the
  scrolling does not switch on — the row thinks it has room enough. Measured on a window of
  560 with the editor open: the canvas 140 px, the panel 530 px, the contents 528 px, so
  there is nothing to scroll, and two of the seven buttons are reachable. After the
  correction: the panel 124 px, the right edge at 132 with a canvas of 140 — the same eight
  pixels — the scrolling switched on, and at the end of the row "Commands" is visible.
  And a third one, the widest: the hint about the gestures is pressed against the right edge
  of the window in the main rule and not only in the media query — that is, it drove under
  the editor at any width of screen, and not by an edge but whole. On a window of 1024 with
  the editor open it stood at 722–1012 with the canvas ending at 604 — a person simply
  stopped seeing it. Now `--pane` is accounted for in both rules, and `--lib` in the
  `max-width`: at any combination of panels the hint stands twelve pixels (eight on a narrow
  screen) from the edge of the canvas. When no canvas is left at all — a phone with a
  full-screen editor — it collapses into a column 26 px wide, covered by the editor
  entirely; that is measured and left as it is: hiding the invisible by a mechanism of its
  own is dearer than putting up with it.

  Three errors of one kind are no longer an accident but a missed rule: the panels lie in
  `#app`, that is, across the whole width of the window, and each one is obliged to know
  about the narrowed canvas itself. `.bar` (in the main rule) and `.rail` knew; `.ctx`,
  `.bar` in the media query and both hints did not.
- ~~A decoration `path` is shifted by a transform when drawn.~~ **Done.** A decoration now
  keeps the points rather than a ready `d` string, and travels by the same numbers as
  everything else; the string is assembled by the view (`smoothPath`). The shifting itself
  moved out of `relayout` into [deco.ts](../src/layout/deco.ts) — that is the only place
  where all the kinds of decoration are listed, and the first where it is checked by
  numbers.

---

## 2. The structural debt

### 2.1 `app.ts` — 4,419 lines and 27 module variables

That is 36% of all the code and the only file with not a single test (together with
`view.ts` — half of the code base). In it there are: the search over the model, the
selection, the history, the editing of five kinds of block, sixteen kinds of dragging, the
keyboard, the search, the clipboard, the node panel, the rail, the menu of a diagram, the
notes, the file, the library, ⌘K, the top panel and the markdown editor.

It is important to understand why it is like that. This is not a neglected file — it is a
sediment. Everything that could be formulated as a rule left it: `rail.ts`, `panel.ts`,
`cmd.ts`, `gesture.ts`, `snap.ts`, `arrange.ts`, `clip.ts`, `outline.ts` — each with a test
of its own. What is left in `app.ts` is what this procedure has not reached yet. So the
cure is the same, just continued.

The next three pieces, by descending benefit:

**a. `keys.ts` — the table of keys.** It takes away ~230 lines and removes the divergence
of 2.2. The rule is clean and is checked by numbers, like the rail and the panel.

**b. `drag.ts` — the gestures.** A `Drag` union of sixteen variants
([app.ts:978](../src/app.ts:978)) and a `pointermove` handler of 475 lines
([app.ts:1456](../src/app.ts:1456)). The handler itself is written well — a flat sequence of
`if (drag.kind === …) return`, with no nesting. But the decisions inside it are pure and ask
to come out: "what a press right here begins", "where a move will land", "which cell is
under a point". Take the decision out and leave the execution in `app.ts` — and the gestures
will get tests for the first time. **DONE**: eight decisions were taken out, 120 lines in
`drag.ts` and 12 tests. But the main thing here is not what was taken out but that `app.ts`
did not get any thinner for it: it was 4468 lines, it became 4469.

That is how it had to come out. Those decisions are not pieces of code but one-line
expressions scattered around the handler: the threshold of a move was counted on the spot in
four branches, the third of a node in `computeDrop`, the day of a gantt in the branch of a
bar. The exchange came out one for one: instead of an expression there is a call with a
name. The benefit is not in the volume.

The benefit is that the rules have become visible. The largest is `grabKind`: before, to
answer "which blocks can be dragged at all", one had to read a chain of `else if` and notice
that `b.board === 'swimlane'` stands BEFORE the check for a diagram (otherwise a card of a
lane would drive by coordinate), that the right edge is asked about only at a gantt
(otherwise any node of a diagram grabbed by the edge would start stretching), and that the
root of a map gets nothing. Now it is seven lines of a table and four tests, two of them
exactly about that order.

Along the way the boundaries that were not readable in the expressions got written down:
`barDays` does not divide by an uncomputed scale, `barEnd` does not let a bar become shorter
than a day (a zero one is indistinguishable from a milestone), `dropMode` does not divide by
a zero height. Not one of them was broken — but now they are fixed in place.

Checked by comparison: a battery of nine gestures (a node of a diagram with snapping, a move
of a node of a map into the middle, into the upper and into the lower third of another one, a
card of a board into another column and under one already lying there, a card of a lane into
another lane, a bar of a gantt by three days and a stretch by two, the selection rectangle, a
pan) on the demo document gives markdown with the same SHA-256 as the code before the
extraction — byte for byte, the length included. A sticky and a move "after" were checked
separately: `at=600,100` → `at=711,174` in the file, "Product" stands after "The launch".

**c. `prefs.ts` — the settings.** Eleven `localStorage` keys, each read and written by a
string literal, the default repeated at the point of reading. Twenty lines of typed getters —
and it becomes visible what the application remembers about the person. **DONE**: it came
out as not twenty lines but a hundred with the comments, and two things turned out to matter
more than the typing itself.

The first: the default is the first value of the list rather than a separate field. A
separate one would have to be kept in step with the list, while the first one cannot drift.
The second: a foreign value in the store stopped getting inside. The former
`getItem('mm-lines') as 'curvy' | 'angular'` let into the view any string anybody put there;
now the default takes its place — checked live, with `mm-theme: "CARDS"` the application
opens with cards rather than with no styling.

The keys are the same as they were: the name of a setting is translated into a key by a rule
(`exportSkin` → `mm-export-skin`) rather than by a table that would drift, and that is fixed
by a test — a different key would mean that on the next launch a person got somebody else's
settings instead of their own. The panel of documents lost its `localStorage` too: it now
reports outwards that it has opened — exactly as its own heading says, that all it can do is
the text of documents through `Store`.

Checked live: ⌘K → "grid" → Enter writes `mm-grid: on` and tops up the list of recent
commands; a skin, a direction, the edges, the minimap and the panel planted in the store all
come up after a reload; an empty store gives the dark skin, a tree sideways, curved edges and
the minimap by place.

The top panel and the menus should be touched last of all: there are 600 lines there, but
they are already assembled out of the registry of commands, that is, the debt there is only in
the volume.

### 2.2 The keys are declared twice and diverge — DONE

In the registry of commands every record has a `keys` field — and `cmd.ts` honestly says:
"Only for showing". The real binding lives in a `switch` at
[app.ts:2097](../src/app.ts:2097), in twelve almost identical blocks of the form
`if (mod && e.key.toLowerCase() === 'd') { … }`. Two declarations of one and the same thing
inevitably diverged:

- `⌘D` (duplicate), `⌘F` (find), `⌘A` (select all), `⌘⌫` (delete, keeping the edges), `⌫`
  (delete), `1`–`7` (the shape of a node) work from the keyboard, but there are no commands
  with such identifiers in the registry at all;
- so ⌘K does not find them. "Duplicate", "Delete", "Find", "Select all" — four everyday
  actions that are not in the palette of commands, although the palette is declared as the
  place where everything is.

**What to do.** Make the registry the source of truth: `keys: '⌘D'` is parsed into a
matcher, and one `keydown` handler looks the command up. Register the eight missing actions.
The test: not a single combination is declared twice in one context, and every `keys` string
has a live binding.

The parsing of the string lives in the new `keys.ts` (`parseKeys`, `matchKeys`, `comboName`),
and `Cmds` got a `byKey`: the `keydown` handler asks the registry whose key this is, and the
twelve `if (mod && …)` blocks went away entirely. The `keys` string is now not a caption but
a binding: there is nothing for it to diverge from, because it is one string.

There turned out to be more than eight missing: `⌘D`, `⌘F`, `⌘A`, `⌫`, `⌘⌫`, the seven shapes
by the digits, Enter on the root of a map (the root has no neighbour, and Enter adds a child)
and Enter as a second name for Tab on a board, in a gantt, in a table and in a sequence —
`keys: 'Tab / Enter'` shows both keys rather than keeping quiet about one.

Two rules came out of this by themselves:

- **An inapplicable command does not take the key away.** `byKey` checks `when`, and if there
  is no command, `preventDefault` is not called: `⌘D` with no selection goes to the browser,
  and a digit in a map stays a digit. The former `switch` took the event always.
- **An unconditional key cannot be taken twice.** `claim` drops the assembly of the registry
  (that is, the very first run) with an intelligible message. Sharing a key by `when` is
  lawful: six different Tabs live in six kinds of block.

The modifiers are compared exactly, and that fixed a small thing nobody knew about: `⌘3` no
longer changes the shape of a node, and `⌘F`/`⇧F`/`F` do not get confused with one another.
Checked live on the demo document: the digits, `⌘D`, `⌫`, `⌘⌫` (the chain "Did the check
pass? → Does it need proofreading?" really did glue together), `⌘A`, `⌘F`, `⌘K` there and
back, Tab and Enter on a board, Enter on the root of a map.

One key this check did not catch, and it turned out to be broken: `normKey` trimmed the
string of spaces, and the space key — in the event its name *is* a space — turned into an
empty string. The record `Space` was parsed correctly, the press was not found:
<kbd>Space</kbd> and <kbd>⇧Space</kbd> stopped folding the branches. The test was as much to
blame as the code — it compared only the parsing of the record and not the matching of a
press, and now it compares both directions.

### 2.3 `blockOf` — a linear search in 55 places — DONE

```ts
function blockOf(n: Node): Block | null {
	for (const b of doc.blocks) if (b.nodes.includes(n)) return b
	return null
}
```

An `Array.includes` over all the nodes of all the blocks, 55 call sites; next to it the same
sort of `blockOfEdge`, `nodeById`, `edgeById`. At 80 nodes that is nothing, and at a thousand
it is almost nothing too. But it is called, among other places, from nineteen `when()`
predicates of the registry of commands, which are recomputed on every keystroke in ⌘K, and
from `refreshCtx` on every redraw of the panel.

A `Map<Node, Block>` built in `applyDoc` and `mutate` makes all four searches constant and
takes fifteen lines. That is not for the sake of speed — it is so as to stop wondering
whether it is dear to call `blockOf` one more time.

Done with four maps, but they are assembled not in `applyDoc` and `mutate` but on the first
question after them: `reindex()` simply throws the cache away, and an edit of a letter in a
caption is not paid for with a rebuild of maps nobody will ask about. The cache has to be
thrown away in exactly two places, and that is checkable: `doc` is assigned once (in
`applyDoc`), and the composition of the nodes, the edges and the blocks changes only inside
`mutate` — all twenty places that touch them lie in its `fn`.

One subtlety was worth a rule of its own. `blockOf` is called from inside `mutate` too — say,
when a group of nodes is being deleted — while the maps describe the settled document. So a
miss in a map does not count as the answer "no": it costs the same scan that every call used
to cost before, and the answer is remembered. By uid, on the contrary, a miss is final: the
uid is set by `assignUids` after an edit, and a newborn node does not have one yet — by uid
one asks only about what is drawn.

Checked live: a group deletion on a board (⌘A, ⌫, ⌘Z), a node born after the loading and found
by its uid from the DOM, the selection of an edge, a paste of markdown and a move to another
document — nowhere did the maps answer about the former one.

### 2.4 What NOT to refactor

**`Node` is a bag of forty fields**, where `ganttStart`, `lane`, `score`, `mx` and five
fields of animation exist at the same time although they belong to different kinds of block.
It asks to be laid out into nested objects — and it should not be. The model is one on
purpose: "only the layout differs". A split would touch all eleven layouters, all the tests
and the whole of `view.ts`, and would give the person nothing. The same about `Block`.

**A history of markdown snapshots.** It looks wasteful — the full text of the document on
every edit — but it is measured: the circle is 0.27 ms at a thousand nodes. A journal of
inverse operations would demand an inverse for every command and would be able to diverge
from the file. Leave it.

**The flat sequence of `if`s in `pointermove`.** It is not worth rewriting into a table of
handlers for the sake of beauty: an early return per kind reads better than a dispatcher.
Taking things out — yes (2.1b), rewriting — no.

---

## 3. The speed: what can be removed — DONE

Once more: there is no bottleneck. Everything below is about superfluous work, not about
slowness.

**A frame of an animation** does three full walks of the tree and two walks of the edges:
`frame` calls `allNodes` for the interpolation ([view.ts:1170](../src/view.ts:1170)),
`paintOnce` a second time for the transforms ([view.ts:1239](../src/view.ts:1239)),
`remember` a third ([view.ts:1259](../src/view.ts:1259)), and `allEdges` is counted twice in
a row ([view.ts:1264](../src/view.ts:1264) and [view.ts:1272](../src/view.ts:1272)), each
time gathering a `Set` of live uids per block anew. A cache of the lists, thrown away in
`syncDom` and on a folding, removes all of this. The gain at a thousand nodes is fractions of
a millisecond out of two.

**`remember()` every frame** writes the positions of all the nodes into a `Map`, although it
is needed only when the file is parsed again. It is enough to call it at the end of the
animation.

**`crossings` every frame** is a pairwise check of the crossings of the edges of a diagram,
O(E²) with a sieve by the frame. On the demo that is dozens of pairs, but it grows
quadratically; during an animation the crossings need not be counted at all and can be
recounted once on the last frame.

**`drawXlinks`** creates a stub object `probe: Edge` per arc every frame
([view.ts:1399](../src/view.ts:1399)) — rubbish in a hot loop, and it can be created once and
reused.

**`measure()` walks `allNodes()` three times** ([view.ts:663](../src/view.ts:663)) — wipe the
sizes, read, write. The division into three passes is right and is needed for the sake of one
forced recount instead of a thousand, but the list of nodes can be taken once. That is the
very frame of 45 ms at 1,111 nodes: if large documents matter, it is worth measuring only
what has changed its text.

**Done.** The lists of the nodes and the edges of a frame are now cached, and the cache is
thrown away by `syncDom` — and that is not a choice of place but the only possible one: the
composition of what is visible is changed by a folding, by the parsing of a file and by the
addition of a node, and all three go through `relayout`, which begins with `syncDom`. A frame
does not a single one of the three walks of the tree and the two walks of the edges (with the
rebuilding of a `Set` of live uids per block); `measure` takes the list once.

`remember` left the frame altogether — and not "to the end of the animation", as was supposed
here, but into `setDoc`, right before the document is substituted. The memory is needed by
exactly one reader, `restore`, and at exactly that moment: beyond it `this.doc` is already the
new one, and there is nobody to ask about the positions. The cost per frame disappeared, and
an edit of the text in the middle of an animation still picks up the positions to within a
frame — checked on the demo: the node "Layout" held its 804 pixels both before the edit, and
in the middle of the rebuild, and after.

`crossings` are not counted during an animation at all, and that is visible by the numbers: on
the demo document there is one break at rest, zero in the middle of a folding, and one again
after. A stroke counted on the fly would have landed on the wrong line anyway.

`drawXlinks` no longer creates a stub per arc: the object is one for all the arcs and all the
frames, and its ends are substituted. Checked on a document with two arcs — their paths are
different, that is, the reuse did not glue anything together.

What is not here: selective measuring. `measure` still measures all the nodes rather than only
those whose text has changed — that is the frame of 45 ms at 1,111 nodes that is left. It is
worth taking on when somebody needs documents like that.

---

## 4. The order of the work

| # | What | What for | The price | The risk |
|---|---|---|---|---|
| ~~1~~ | ~~The mermaid circle closes (1.1)~~ — done | the file stopped changing by itself | — | — |
| ~~2~~ | ~~Dead code, `DAY`/`DAY_MS`, `clearTimeout` in `flash`, `noUnusedParameters` (1.3, 1.4)~~ — done | eight fewer places with nothing to understand | — | — |
| ~~3~~ | ~~`resolveEmbeds` and the merging of `applyDoc`/`applyFromText` (1.2)~~ — done | the embedded documents survive both the loading and an edit of the text | — | — |
| ~~4~~ | ~~`test` in the `tsconfig` (1.5)~~ — done | the tests are checked by the types | — | — |
| ~~5~~ | ~~`keys.ts` plus the missing commands in the registry (2.2)~~ — done | ⌘K finds everything; the keys stopped diverging | — | — |
| ~~6~~ | ~~`Map<Node, Block>` (2.3)~~ — done | the search stopped being a question | — | — |
| ~~7~~ | ~~The cache of the lists in a frame, `remember` and `crossings` more rarely (3)~~ — done | less superfluous work in the hot loop | — | — |
| ~~8~~ | ~~`prefs.ts` (2.1c)~~ — done | it is visible what the application remembers | — | — |
| ~~9~~ | ~~`drag.ts` (2.1b)~~ — done | the gestures got tests; `app.ts` did not get thinner | — | — |

The first four items are independent and can be done in any order. The ninth is worth doing
last and only after the fifth: by then it will be visible what interface the extracted module
needs.

That is how it came out: all nine items of the order are passed, `drag.ts` last. Then the
three small things from 1.6, which were not in the order of the work, were closed too. The
tests became 363 instead of 117.

One of the three small things turned out to be an invention: the canvas is not wider than the
window, and the margin of the panel always was exactly the one promised. The item was written
by reading the code rather than by measuring it — and it missed. We measured: there is an
error in that place, but a different one, and it could be found only that way. That is worth
remembering about the rest of the plan: whatever in it is not checked by numbers is a guess.

What stays unclosed is only what is named in 2.4, which should not be touched.
