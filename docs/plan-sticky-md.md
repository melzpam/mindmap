# A sticky as a window into a document: the project

> The request: the text in the stickies is markdown; there has to be a way to
> choose an `.md` file and show it in a sticky; the file is taken out of the
> library or opened off the disk; it is edited right there, and the edit is
> saved into the library.

Half of the request works already, and one has to begin by dividing that
honestly: **the text of a sticky is markdown from the first day**, while **a
document inside a sticky** exists but can neither be chosen with a mouse nor
edited. The project is about the second half.

In one phrase the product sounds like this: **a sticky is a window into a
document of the library.** Not a copy of the document, not an extract out of
it, but that same contents, shown on the canvas and editable off the canvas.
The text lives in one place, and that place stays the document rather than the
canvas.

As in [plan-sticky.md](plan-sticky.md), this is no list of wishes: first the
measured "what there is", then the decision, then what it is paid for with.

## The summary

| | What it is | Into the file | The code | The estimate |
|---|---|---|---|---|
| 0. Markdown in the body of a sticky | headings, lists, quotes, a fence of code, pictures | — | — | **there already** |
| 1. Put a document into a sticky | a button of the panel: out of the library, off the disk, carry one's own text out | no, the record is the same | `app.ts`, `md.ts`, `panel.ts` | **done** |
| 2. An edit in place with a write into the document | the contents of the document are edited, a `store.write` is written | no | `app.ts`, `history.ts`, `view.ts` | **done** |
| 3. A file off the disk | a choice of an `.md` → a document of the library → a link; a drop onto the canvas | no | `app.ts` | **done** |
| 4. When there is no document | gone, renamed, embedded into itself | no | `app.ts` | 0.5 days |
| 5. The size and the reading | a ceiling of 400 at the showing, the ordinary one at an edit, a plate with the name | no | `view.ts`, `layout/sticky.ts` | 0.5 days |
| 6. A live file off the disk | a handle to a sticky, a watch over somebody else's edit | no | `app.ts`, a new `handles.ts` | 2 days, separately |

In all about a day for the steps 4–5; the sixth is not a part of the
promise but a continuation, and it has a price of its own (the section "A live
file").

**The main thing in the table is the middle column.** Not one step adds a
single key to the format: the record `embed=yes` with a link in the body exists
already and is described in the README already. The capability lies wholly on
what is in the file already.

---

## What there is already

Measured by the code rather than by memory.

**The body of a sticky is real markdown.** The showing is done by
`renderBlocks` ([src/inline.ts](../src/inline.ts)): headings, lists with
nesting and numbering, quotes, a fence of code (inside it there is no markup),
paragraphs out of several lines. Inside a line: bold, italic, code, links,
pictures (both by markdown and by an `<img>` tag for the sake of the sizes),
wiki links `[[A name]]` to a neighbouring document. There are no tables —
neither in a sticky nor anywhere else in the product.

In the file a sticky is a quote with a marker, and its body lies in it as it
is:

```markdown
> <!-- mm: kind=sticky color=mustard at=0,0 w=240 h=240 -->
> ## The checklist of the launch
> 1. Check the dome
> 2. Call everybody
```

An edit shows that same text with no decorating markup — the source, which is
what lies in the file. So the first part of the request is closed, and there is
nothing to redo in that place.

**A document inside a sticky is there too** — in exactly the shape the README
describes: a body out of one link plus an `embed=yes`.

```markdown
> <!-- mm: kind=sticky color=teal at=600,-320 embed=yes -->
> [Ideas of growth](ideas-of-growth.md)
```

It works like this ([src/app.ts](../src/app.ts), `resolveEmbeds`): by the name
out of the link a document of the library is looked for, its text is put into
`b.embedText`, the service markers `mm:` are cut out of it, and the depth is
exactly one. The ceiling of the height at such a sticky is its own — 400
instead of 1600 (`STICKY_EMBED_MAX_H`) — so that a board out of documents does
not become a wall. One's own contents are not put inside themselves — that is
that very cycle.

**The store and the library** ([src/store.ts](../src/store.ts)): the documents
lie in `localStorage` by the keys `mm-doc-<id>`, and the pointer is the
`mm-lib`. There are a `text(id)`, a `create(md)`, a `write(id, md)`, a
`rename` and a `groups()`. The `write` also recounts the name of the document
by its first heading (`titleOf`) — that will come in useful and that same thing
will turn out to be a trap, see step 2. When there is no room in the store, the
`onStuck` fires, and the person sees a message rather than silence.

**A file off the disk can already do a whole document** (`open`, `save`,
`watchFile`): the `showOpenFilePicker` gives a handle, the writing goes back
into that same file, and once in a second and a half the mark of the time is
checked, and somebody else's edit — out of an editor next door or from an agent
the `.md` was given to — is taken up with no jump of the camera. That is an
important precedent: a live tie to the disk at ours is no fantasy, it is
written and works. But it is one for a whole document.

## What there is not

Three things, and they are exactly the project.

1. **A document cannot be chosen with a mouse.** The `embed=yes` is set only by
   hand in the file. In the product there is no such capability: neither a
   button nor a row of a menu.
2. **It cannot be edited.** For now that is a deliberate decision: a click on
   an embedded sticky does not open an edit but opens the document itself —
   "it is edited where it lives". In the code that is written down directly:
   "there is no writing back and there must not be, otherwise an edit of the
   canvas would drive off into somebody else's document".
3. **An `.md` off the disk cannot be taken into a sticky.** A file can be
   opened only as a whole document, replacing the canvas with it.

The request cancels point 2. That is a turn away from a decision taken
earlier, and it has to be treated as such: not "to mend" but **to change the
promise**, writing out the new one just as plainly.

---

## The decision

### The rule everything stands on

**In the file of the canvas lies a link rather than the contents.**

A window sticky never copies the text of the document into itself. In the
`.md` of the canvas stays exactly what is there now: the marker `embed=yes` and
a row with a link. The contents live in one place — in the document of the
library — and an edit off the canvas changes precisely it.

Why that is more important than everything else: as soon as the text found
itself in two files, a divergence would appear, and after it a merge, and after
the merge the question "which version is the right one", to which a product
with no server has no honest answer. One contents, one file.

### The two states of a sticky

| | A body of its own | A window into a document |
|---|---|---|
| In the file of the canvas | the text | a link + an `embed=yes` |
| What is seen | that text | the contents of the document |
| An edit writes | into the canvas | into the document of the library |
| The ceiling of the height | 1600 | 400 at the showing, 1600 at an edit |
| The name in the corner | none | the name of the document |

There will be no third state. "A copy that is sometimes updated" is that same
divergence, only postponed.

### How a sticky becomes a window

Four transitions, all of them out of the panel of a selected sticky, a new
button "Document" with a menu:

- **Out of the library…** — a list of the documents (`store.groups()`, without
  the current one), and a choice sets the link and the `embed=yes`. The
  mechanics of the list are written already: the same choice is at the link of
  a node ("Out of the library ▾").
- **Carry the text out into a document** — out of the body of the sticky a
  document is created (`store.create`), and the sticky turns into a window into
  it. That is the main way "from below upwards": one wrote on a sticky, saw
  that it is no longer a note but a document — and carried it out, without
  losing the place on the canvas.
- **Open a file off the disk…** — step 3.
- **Unlink** — the reverse transition: the contents of the document become the
  sticky's own body, and the document stays in the library untouched. That is
  the one place where a copy is created, and the person ordered it themself.

### An edit in place

The entry into an edit at a window is the same as at an ordinary sticky (a
click, an `Enter`, the button "Edit"). Further on there are three decisions,
each with a price of its own.

**The first: the file is edited rather than the showing.** At the showing the
service markers `mm:` are cut out of the document. In an edit they are seen.
That looks like an inconsistency, but there is no other honest option: what is
written back is exactly what was shown in the editor, and so what has to be
shown is the file as it is. The alternative — to cut the markers out at the
entry and sew them back in at the exit — is an attempt to guess where to return
a row the person could have moved; one wrong guess carries somebody else's
canvas away.

Out of that follows the boundary of the applicability too, and it is worth
saying it aloud: **a window is good for a document of text and bad for a
document of a canvas.** A document full of markers is edited in a sticky
rarely — for it there is an "Open the document" in the panel, and that is no
excuse but the right tool.

**The second: the writing is a `store.write`, with all its consequences.** The
writing recounts the name of the document by its first heading. So an edit of
the first row renames the document in the library. That is no bug, that is the
behaviour of the store, and one has to submit to it: since the name has
changed, **we rewrite the link in our own canvas ourselves** — it is in our
memory, and leaving it hanging on the old name would be laziness. The links out
of other documents will break, as they break now too at a renaming out of the
library.

**The third: what counts as the end of an edit.** The keys are not its own: an
`Esc` drops the edit, an `Enter` and a loss of the focus write it, a
`⇧Enter` is a line break — the rule every node lives by, and a window sheet
does not get one of its own to learn. After the writing: a `resolveEmbeds`
anew, the layout, a repaint of the list of the library. All the other stickies
looking into that same document are updated by that same round — that is free.

**The undo (`⌘Z`).** The history of the canvas knows only the canvas, while the
edit has gone into another file. We promise exactly one step: into the record of
the history goes the former text of the document, and the undo returns it
through that same `store.write`. Further than one step cannot be promised, and
that has to be written in the README honestly: a document is not a canvas, and
its history is not ours.

**Somebody else's edit during ours.** The document could have been changed from
the outside while the window was open: another tab, another sticky, an agent.
At the writing we check the text we began with against what is in the store
now. If they diverged, we write all the same (the person has only just typed
that, and throwing their work out is worse), but the former version we put into
that very step of the undo and say directly: "The document was changed from the
outside, the former version is in the undo". A silent loss is not allowed, and
a silent refusal to write is not either.

### A file off the disk

Two levels, and it is important not to confuse their promises.

**The import (step 3, works everywhere).** An `.md` was chosen — its contents
become a document of the library (`store.create`), and the sticky looks into
it. The tie to the file on the disk breaks at that, and that is exactly what
the product says about OPML already: "to re-read and to save back we cannot and
will not promise". Here belongs a dragging of an `.md` onto the canvas too: the
file was dropped, and in that place a window sticky appeared.

**A live file (step 6, Chrome and Edge only).** A `FileSystemFileHandle` to
every such sticky, a storing of the handles in IndexedDB (in `localStorage`
they do not lie), a repeated request of the permission after a reload — only by
a gesture of a person — and a watch over the mark of the time, as in
`watchFile`. In Safari and Firefox there is no such API, and there the import
stays. That is why the step is taken outside the bounds of the promise: half
the people will get the capability, and half a message that the browser does
not give it.

### When there is no document

Four cases, and every one has its own text on the paper of the sticky:

- **Gone or renamed** — "There is no document «Ideas of growth»", and a button
  "Find anew" (the same list of the library). The link in the file stays: the
  document will be brought back and the contents will come back. That is how it
  works now too.
- **It is the canvas itself** — now a "not in the library" is shown, and that is
  untrue: the document is there, it is simply open. What is needed is a message
  of its own ("It is the document itself") and a refusal of the edit — it is
  being carried on on the canvas already.
- **An empty document** — no mistake; we show empty paper and the name in the
  corner.
- **The store is overfull** — the writing did not go through, the text stays in
  the editor, and the person sees the same message as everywhere (`onStuck`).

### A link by the name

It stays by the name — `[Ideas of growth](ideas-of-growth.md)` — and that is
deliberate: such a link will be opened by somebody else's reader too, which has
no library of ours, while the identifier `dmx8q49rj0` means nothing nowhere.
The price is known: a renaming breaks the link. To put an `id=` into the marker
as well means to start a second truth about one and the same thing in the file;
when the name and the identifier diverge, one will have to choose, and no choice
will be obvious to the reader of the file.

## The plan of work

Every step is brought to a green `npm run check` and to a check on the live
canvas (the order is as in [sticky-whimsical.md](sticky-whimsical.md)).

**Step 1. Put a document into a sticky — done.** The button "Document" in the
panel of a sticky, a menu whose rows depend on the state, a record of the
`embed=yes` and of the link into the body. The showing does not change — it can
do that already. The files: `app.ts` (the transitions), `md.ts` (`docHref` and
`docBody` — the turning of "a body → a link" as a pure function), `panel.ts`
(the slot). Measured on the live canvas:

| what was done | what came out |
|---|---|
| the panel of a sticky | ten buttons, the second is "Put a document in" |
| its menu at a sticky with a text | "From the library…", "Carry the text out into a document" |
| its menu at an empty sticky | "From the library…" alone — there is nothing to carry out |
| "Carry the text out" | a new document in the library, the body became `[The checklist of the launch](The%20checklist%20of%20the%20launch.md)`, the `embed` is on, the showing is the document's text, the button says "Document: The checklist of the launch" |
| its menu at a window | "Open the document" with the name, "Another document…", a rule, "Unlink" |
| "From the library…" | a list of the documents without the current one, and a choice turns the sheet into a window: the paper and the size are the former ones |
| "Unlink" | the contents became the sheet's own body, the document stayed in the library, the button says "Put a document in" again |

*A value in itself: before that it was done only by an edit of the file by hand.*

**Step 2. An edit in place — done.** The `startEdit` of a window puts the
`store.text(id)` under the cursor; the end of the edit writes a `store.write`,
takes the links along at a change of the name, puts down a step of the undo and
repaints every window into that document. The files: `app.ts`, `history.ts` (a
step carries a `LibEdit` — the two texts of the document), `view.ts`
(`showRawText` takes a text of its own). The tests: three in `inline.test.ts` —
a step with a document does not fall away as a repeat, does not merge with a
neighbour, and gives its `before` to the undo and its `after` to the redo. The
plate with the name of the document is step 5, together with the ceiling.

One thing the measurement corrected, and it is worth writing down: the link is
rewritten not at the edited sheet alone but at EVERY window into this document
on this canvas. A second window left on the former name goes blank at once —
seen with the eyes, and the fix costs a filter of the blocks taken before the
writing, while the document still answers to the old name.

| what was done | what came out |
|---|---|
| a click on a window sheet | an edit opened in the FILE of the document, the `<!-- mm: … -->` markers included, while in the showing there are none |
| wrote and finished with `Enter` | the document holds exactly what stood in the editor, to the letter; in the canvas's file the link alone |
| a second window into the same document | repainted by the same round |
| an edit of the first line | the library renamed the document, and both windows took the new link `[Ideas of growth](Ideas%20of%20growth.md)` |
| `⌘Z` | the text of the document, its name and both links came back together; `⌘⇧Z` took them forward again |
| somebody wrote into the document while the edit was open | ours was written all the same, THEIR version lies in the undo, and the line said: "The document was changed from the outside — the former version is in the undo" |

**Step 3. A file off the disk — done.** The `showOpenFilePicker` with a spare
`<input type=file>` behind it — one `pickTextFile` for everyone who asks for a
file, the panel's "Open a file" included — an import into the library
(`importDoc`), a link. Plus a taking of a file dropped onto the canvas: the place
has been named by the drop, so nothing is asked. The files: `app.ts`. No test of
its own: what could be a pure function here — the address of a document in a link
— is covered already (`markdown.test.ts`, step 1), and what is left is a dialog of
the browser and a drop, which are measured on the live canvas.

One thing the measurement showed, and it is worth writing down: any file has to be
intercepted, not only one we can read. The browser's own answer to a dropped file
is to open it in place of the page — the canvas would be gone along with
everything unsaved — and without the same interception on `dragover` the drop does
not come at all.

| what was done | what came out |
|---|---|
| the row "A file off the disk…" in the fold `Document ▾` | the hint ".md, .opml, .mm" beside it; the dialog of the browser a probe cannot press, so for the measurement the picker was replaced by a stand-in |
| a file was chosen | the document "Imported off the disk" in the library, the sheet a window into it, the button says "Document: Imported off the disk", and the line: "the tie to the file is broken" |
| a `.md` dropped at (700, 420) | a window sheet of 240 × 240 at `at=154,-207` — its middle a pixel from the point of the drop, off the rounding of the place to a whole pixel at a zoom of 2 |
| what went into the file | `> <!-- mm: kind=sticky color=mustard at=154,-207 w=240 h=240 embed=yes -->` and a row with the link; the document holds the bytes of the file to the letter |
| a file without a heading | the library took the name off the first live line, as at every document — the name on the disk stayed on the disk |
| a `.pdf` dropped | the drop is intercepted all the same, the page in place, nothing is made, and the line says: "A sheet is made out of a .md, an .opml or a .mm" |
| a `.pdf` and an `.md` in one drop | the one that fits is taken, the other is not looked at |
| the fold at an empty sheet | "From the library…" and "A file off the disk…"; the carrying out is gone, and the menu is no longer ever empty |
| `⌘Z` after a drop | the sheet left the file, the document stayed in the library — the same as at "Carry the text out" |

**Step 4. When there is no document.** The four cases above, the "Find anew",
the "Unlink". The files: `app.ts`, `view.ts`.

**Step 5. The size and the reading.** A ceiling of 400 at the showing and the
ordinary 1600 for the time of an edit (to be brought back at the exit), a plate
with the name of the document in the corner of the paper, an "Open the
document" in the panel. The files: `layout/sticky.ts`, `view.ts`.

**Step 6. A live file off the disk.** Separately and later: the handles in
IndexedDB, the repeated request of the permission, the watch. The files:
`app.ts`, a new module for the handles.

The documentation goes along with the code: in the README the section on an
embedded document is to be rewritten from "is only shown" to the new promise;
this file stays as a record of why the decision is precisely this one.

## What it is paid for with

- **An undo across two documents is exactly one step.** The history of the
  canvas does not become the history of the library, and to promise more is not
  honest.
- **A link by the name: a renaming breaks it.** Our own link in the open canvas
  we mend, somebody else's we do not, because somebody else's canvases are not
  loaded.
- **The last writing wins.** There is no merge and there will be none; instead
  of it there is the former version in the step of the undo, and a message.
- **In an edit the service markers are seen.** The price of an honest writing:
  we show the file because the file is what we write.
- **A live tie to the disk is not everywhere.** Chrome and Edge give it, Safari
  and Firefox do not; there is the import there.
- **The depth is still one.** A sticky inside an embedded document stays a
  quote rather than a canvas inside a canvas.

## What does not enter this project

Collaborative editing in real time, a history of the versions of a document, a
resolution of conflicts by a merge, a nesting deeper than one level, tables in
markdown, a showing of pictures off the disk by a relative path. All of that is
separate conversations, and not one of them is needed to close the request.
