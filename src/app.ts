import './style.css'
import exampleMd from './example.md?raw'
import { copyMarkdown, pasteMarkdown, type Pasted } from './clip.ts'
import { cmds, rank, type Rankable } from './cmd.ts'
import { edgePull, edgeStep } from './edge.ts'
import { closeMenu, openMenu, place as placeBox, type MenuItem, type MenuPick } from './menu.ts'
import { panelSlots, type Sel } from './panel.ts'
import { addKind, railSlots, type RailSel } from './rail.ts'
import { buildSvg, inlineImages, PNG_SCALE, toPng } from './export.ts'
import { outlineToMarkdown, parseOutline, toOpml, type Outline } from './outline.ts'
import {
	DOUBLE_TAP_MS,
	LONG_PRESS_MS,
	near,
	pinchStep,
	TOUCH_SLOP,
	wheelStep,
	type Pt,
} from './gesture.ts'
import { History } from './history.ts'
import { Library } from './library.ts'
import {
	barDays,
	barEnd,
	cardSlot,
	cellAt,
	dragSlop,
	dropMode,
	grabKind,
	marquee,
	past,
	treeModeBySide,
} from './drag.ts'
import { Prefs, type Choice } from './prefs.ts'
import { union } from './rect.ts'
import { Store } from './store.ts'
import {
	addCard,
	addFlowNode,
	assignUids,
	freshKey,
	connect,
	disconnect,
	makeNode,
	parseDoc,
	rebuildTree,
	refreshTitles,
	removeFlowNode,
	serializeBlock,
	serializeDoc,
	setBlockTitle,
	slug,
	findAnchor,
	anchorOf as anchorHref,
	anchorText,
	assignLinkUids,
	linkLine,
	subtreeUids,
	clampW,
	clampH,
	docBody,
	docHref,
	STICKY_H,
	STICKY_W,
} from './md.ts'
import {
	docName as linkedDoc,
	escapeHtml,
	renderBlocks,
	renderInline,
	stripLink,
	toggleWrap,
} from './inline.ts'
import { PALETTE, PALETTE_NAMES, STICKY_DEFAULT, stickySwatch } from './palette.ts'
import type {
	Block,
	Camera,
	Doc,
	Edge,
	EdgeStyle,
	FlowDirection,
	Link,
	Node,
	NodeShape,
	Rect,
} from './types.ts'
import { align, compact, distribute, dropTarget, nearest, type AlignEdge, type Dir } from './layout/arrange.ts'
import { measure, snap } from './layout/snap.ts'
import { sequenceSlotAt, sequenceSlotY, sequenceSpan } from './layout/sequence.ts'
import { FIT_FLOOR } from './layout/fit.ts'
import { endBox, endRect } from './layout/links.ts'
import {
	sizeByGrip,
	STICKY_GAP,
	stepSize,
	stickySpot,
	type StickyGrip,
	type StickySide,
} from './layout/sticky.ts'
import { GRID, View } from './view.ts'

const host = document.getElementById('app')!
const canvas = document.createElement('div')
host.appendChild(canvas)
const view = new View(canvas)
const history = new History()

/*
 * The library comes up before the canvas: on the first launch the example is put
 * into it, after that whatever was left off last time opens. There is no empty
 * screen at the start.
 */
const store = new Store(localStorage)
/** What is remembered about the canvas: the skin, the styling, the toggles. Diagrams live in `store`. */
const prefs = new Prefs(localStorage)
if (!store.lib.docs.length) store.setCurrent(store.create(exampleMd))
if (!store.lib.current || !store.lib.docs.some((d) => d.id === store.lib.current)) {
	store.setCurrent(store.lib.docs[0]!.id)
}

let doc: Doc = parseDoc(store.text(store.lib.current!) || exampleMd)
/**
 * The selection is a list, and `selected` is its last element: the one single
 * actions are aimed at (add a child, walk with the arrows). Group ones go over
 * the whole list.
 */
let selection: Node[] = []
let selected: Node | null = null
let selectedEdge: Edge | null = null
/**
 * A link between blocks is selected on its own rather than together with an edge:
 * an edge belongs to a diagram and is edited by that diagram's rules, a link
 * belongs to the canvas. The panel, the deletion and the keys ask about both.
 */
let selectedLink: Link | null = null
let fileHandle: FileSystemFileHandle | null = null
let fileName = 'mindmap.md'

/*
 * ───────────────────────────── searching the model ───────────────────────────
 *
 * Four questions to the document: which block this node is in, which this edge is
 * in, who bears such a uid among the nodes and among the edges. Each used to be a
 * walk over all the blocks with `Array.includes` inside. On eighty nodes that is
 * nothing, but `blockOf` is called from fifty places, the `when()` predicates of
 * the command registry included — and those are recomputed on every ⌘K keystroke.
 *
 * Now the answers lie in maps. They are gathered on the first question after the
 * document changes rather than on every change: there is no reason to pay for
 * editing a letter in a caption with rebuilding maps nobody will ask about.
 *
 * The maps are built from the settled document, while `blockOf` is called from
 * inside `mutate` too — on deleting a group of nodes, for example. So a miss in
 * the map does not count as a "no": the node could have been born in an edit that
 * is still going. A miss costs the walk every call used to cost, and is remembered.
 */
interface Index {
	block: Map<Node, Block>
	edgeBlock: Map<Edge, Block>
	node: Map<string, Node>
	edge: Map<string, Edge>
}

let cache: Index | null = null

/** The document has changed: the search maps promise nothing any more. */
function reindex() {
	cache = null
}

function index(): Index {
	if (cache) return cache
	cache = { block: new Map(), edgeBlock: new Map(), node: new Map(), edge: new Map() }
	for (const b of doc.blocks) {
		for (const n of b.nodes) {
			cache.block.set(n, b)
			cache.node.set(n.uid, n)
		}
		for (const e of b.edges) {
			cache.edgeBlock.set(e, b)
			cache.edge.set(e.uid, e)
		}
	}
	return cache
}

function blockOf(n: Node): Block | null {
	const known = index().block.get(n)
	if (known) return known
	for (const b of doc.blocks) {
		if (b.nodes.includes(n)) {
			index().block.set(n, b)
			return b
		}
	}
	return null
}
function blockOfEdge(e: Edge): Block | null {
	const known = index().edgeBlock.get(e)
	if (known) return known
	for (const b of doc.blocks) {
		if (b.edges.includes(e)) {
			index().edgeBlock.set(e, b)
			return b
		}
	}
	return null
}
// By uid one asks only about what is drawn: the uid is put in by `assignUids`
// after an edit, and a newborn node has none yet. A miss here is an honest
// "there is no such thing", there is nothing to walk.
function nodeById(id: string): Node | null {
	return index().node.get(id) ?? null
}
function edgeById(id: string): Edge | null {
	return index().edge.get(id) ?? null
}

// ───────────────────────────── the selection ─────────────────────────────────

function select(n: Node | null, additive = false) {
	if (!n) selection = []
	else if (!additive) selection = [n]
	else {
		const i = selection.indexOf(n)
		if (i >= 0) selection.splice(i, 1)
		else selection.push(n)
	}
	syncSelection()
}

/** Replace the selection entirely — for the frame and for "select all". */
function selectMany(ns: Node[]) {
	selection = [...ns]
	syncSelection()
}

function syncSelection() {
	selected = selection[selection.length - 1] ?? null
	selectedEdge = null
	selectedLink = null
	view.selectEdge(null)
	view.setSelected(selection.map((x) => x.uid))
	// The handles lead an edge from one node, so on a group selection there are none.
	// And only where they have something to do: in a map, in a diagram and by a sheet.
	// On a board, in a Gantt, in a table and in a sequence they showed, while a press
	// did nothing — four "pluses" promising an action that does not exist.
	//
	// By a sheet the "plus" means something else: not an edge but a sheet like it
	// alongside — a board is flat, there are no edges between sheets. A click creates
	// that neighbour, while a drag, as from any other handle, lays a link.
	//
	// On a board, in a Gantt, in a table and in a sequence there are still no
	// handles, so a link cannot be STARTED from them — ended on them it can, and the
	// swap in its panel turns the arrow round. A handle whose click did nothing would
	// be the old promise of an action that does not exist, now worth a quarter less.
	hideNextSheet()
	const hk = selected ? blockOf(selected)?.kind : null
	const dots = hk === 'mindmap' || hk === 'flow' || hk === 'sticky'
	view.showHandles(
		selection.length === 1 && dots ? selected : null,
		hk === 'mindmap' || hk === 'sticky' ? hk : 'flow'
	)
	refreshCtx()
	onSelect?.()
}

/**
 * What else the selection moves. Set by the source editor further down the file —
 * a hook rather than a direct call, because the editor's own state is declared
 * there, and a call from here would reach it before the line that creates it.
 */
let onSelect: (() => void) | null = null

function selectEdge(e: Edge | Link | null) {
	selection = []
	selected = null
	view.setSelected([])
	view.showHandles(null)
	const link = e && isLink(e)
	selectedEdge = link ? null : (e as Edge | null)
	selectedLink = link ? (e as Link) : null
	view.selectEdge(e?.uid ?? null)
	refreshCtx()
}

// ───────────────────────────── changes to the document ───────────────────────

function mutate(fn: () => void, mergeKey?: string) {
	history.push(doc, mergeKey)
	fn()
	// A sheet's name is derived from its text, and the text has just been edited.
	// Without this the name stayed as the parse had made it until a reload.
	refreshTitles(doc)
	reindex()
	// An edit may have changed a window sheet's link, and what is shown is taken by
	// that link. Forgetting `resolveEmbeds` here has already cost a sheet its
	// contents once — on the second path, the one that puts a whole document in
	// place (see `applyDoc`); these edits became the third path, and their meeting
	// point is one.
	resolveEmbeds(doc)
	// A map's uids depend on the place in the tree, so after any rebuild they have to
	// be put in anew — otherwise the DOM is reused for the wrong nodes.
	assignUids(doc.blocks)
	view.relayout(true)
	refreshCtx()
	updateStats()
	syncBack()
	syncTextFromDoc()
	touch()
}

/**
 * Embedded documents. A sticky with `embed` has a link in its body, while what has
 * to be shown is what lies there now — so the contents are substituted after the
 * parse and live until the next one. The file still holds the link: there is no
 * writing back and must not be, or a canvas edit would go off into another document.
 *
 * The depth is exactly one. A document that includes itself would otherwise hang
 * the drawing, and catching such a case with a cycle check costs more than saying
 * honestly: inside a sticky a document is shown as it is, with its own stickies as
 * quotes.
 */
function resolveEmbeds(d: Doc) {
	for (const b of d.blocks) {
		if (b.kind !== 'sticky') continue
		if (!b.embed) {
			delete b.embedText
			continue
		}
		const link = stripLink(b.nodes[0]?.text ?? '')
		const hit = link ? docNamed(linkedDoc(link.href)) : null
		// We do not put our own contents inside ourselves: that is the very cycle.
		b.embedText =
			hit && hit.id !== store.lib.current
				? store.text(hit.id).replace(MARK_LINE, '').replace(MARK_TAIL, '')
				: undefined
	}
}

/*
 * The markers in an embedded document's text are plumbing rather than text. A line
 * that held nothing but a marker we remove entirely: otherwise a sticky inside the
 * document would leave an empty quote behind.
 */
const MARK_LINE = /^[ \t]*>?[ \t]*<!--\s*mm:[^>]*-->[ \t]*\n?/gm
const MARK_TAIL = /[ \t]*<!--\s*mm:[^>]*-->/g

/*
 * A sheet as a window into a document: three transitions and an edit in place.
 *
 * One rule holds the whole thing up: in the canvas's file lies a LINK, not the
 * contents. The moment the text were in two files, a divergence would appear,
 * behind it a merge, and to the question "which version is right" a product with
 * no server has no honest answer. The write-up is in docs/plan-sticky-md.md.
 */

/** The sheet looks into a document: a link in its body, its contents on the paper. */
function linkSticky(b: Block, n: Node, title: string) {
	mutate(() => {
		n.text = docBody(title)
		b.embed = true
	})
}

/**
 * Carry a sheet's text out into a library document: what was written on the paper
 * becomes a file of its own, and the sheet a window into it. The text does not
 * change by a single character: into the document goes exactly it, into the
 * sheet's body a link. The name is given to the document by its first line, as to
 * any library document.
 */
function promoteSticky(b: Block, n: Node) {
	if (!n.text.trim()) return
	const title = importDoc(n.text)
	linkSticky(b, n, title)
	flash(`The document "${title}" is in the library`)
}

/**
 * A text becomes a document of the library, and the library answers with its name.
 *
 * The name is not given here: the store takes it off the first line, as it does
 * for every document. A file brought in off the disk is no exception — its name on
 * the disk stays on the disk. Writing it into the text as a heading would be an
 * edit of somebody's file nobody asked for, and keeping it beside the text would
 * be a second truth about the same thing (see "A link by the name" in the plan).
 */
function importDoc(md: string): string {
	const id = store.create(md)
	library.refresh()
	return store.lib.docs.find((d) => d.id === id)?.title ?? 'Untitled'
}

/**
 * A file off the disk into a sheet: its text becomes a document of the library,
 * and the sheet a window into that document.
 *
 * The tie to the file on the disk breaks here, and that is said out loud rather
 * than kept quiet: we cannot re-read it and write back into it — the same thing
 * the product says of an outline. A live tie is possible, but only in Chrome and
 * in Edge, and it is a step of its own (docs/plan-sticky-md.md, step 6).
 */
async function importFileFor(b: Block, n: Node) {
	const got = await pickTextFile()
	if (!got) return
	const { md } = textToMarkdown(got.name, got.text)
	const title = importDoc(md)
	linkSticky(b, n, title)
	flash(`The document "${title}" is in the library; the tie to the file is broken`)
}

/**
 * Unlink: the contents stay on the sheet as its own text, the document in the
 * library untouched. This is the one place where contents are doubled, and here
 * they are doubled on a direct request.
 *
 * What is taken is what was shown — the text without the service marks: someone
 * else's marks mean nothing on our canvas. If there is no document, what is left
 * is the name from the link — the sheet had nothing else anyway.
 */
function unlinkSticky(b: Block, n: Node) {
	const text = b.embedText ?? stripLink(n.text)?.text ?? n.text
	mutate(() => {
		n.text = text.trim() || STICKY_NEW
		b.embed = false
	})
}

/**
 * The end of an edit of a window sheet: what was typed goes into the document.
 *
 * Three things happen here besides the writing itself, and each is a promise of
 * its own (docs/plan-sticky-md.md).
 *
 * **The step of the undo carries the text of the document**, because the canvas's
 * snapshot does not: on the canvas lies a link, and it has not changed. Into the
 * step goes what is in the document NOW rather than what the edit began with — if
 * somebody wrote into it in between, it is their version the undo has to bring
 * back, otherwise the undo would quietly take it away as well.
 *
 * **Somebody else's edit does not stop ours.** The person has just typed this;
 * throwing their work away because another tab was quicker would be worse than a
 * divergence. So the last writing wins, the former version lies in the undo, and
 * it is said out loud — a silent loss is not allowed, and a silent refusal to
 * write is not either.
 *
 * **A renamed document takes its links along.** The store names a document by its
 * first heading, so an edit of the first line renames it. The links are in our
 * memory and we rewrite them ourselves — every sheet on this canvas that looks
 * into this document, not the one being edited alone: a second window left on the
 * old name goes blank, and that is measurable. Links out of OTHER documents break,
 * as they break at a renaming out of the library: those canvases are not loaded.
 *
 * Which sheets look here is counted BEFORE the writing: after it the document
 * answers to the new name, and the old links find nobody. And they are rewritten
 * only at a renaming — otherwise an edit would quietly straighten out a link
 * somebody wrote by hand in their own way.
 */
function writeLibEdit(lib: { id: string; before: string }, text: string): string {
	const now = store.text(lib.id)
	const clash = now !== lib.before
	const windows = doc.blocks.filter((b) => {
		if (b.kind !== 'sticky' || !b.embed) return false
		const link = stripLink(b.nodes[0]?.text ?? '')
		return !!link && docNamed(linkedDoc(link.href))?.id === lib.id
	})
	const was = store.lib.docs.find((d) => d.id === lib.id)?.title
	history.push(doc, undefined, { id: lib.id, before: now, after: text })
	store.write(lib.id, text)
	const title = store.lib.docs.find((d) => d.id === lib.id)?.title
	if (title && title !== was) for (const b of windows) b.nodes[0]!.text = docBody(title)
	// Every other sheet looking into this document is repainted by the same round:
	// the contents are taken by the link, and the link is resolved for all at once.
	resolveEmbeds(doc)
	library.refresh()
	// The message is not said here but handed back: the end of the edit writes the
	// summary into that same line a little later and would wipe it at once.
	return clash ? 'The document was changed from the outside — the former version is in the undo' : ''
}

/** The list of library documents under the button: the picked one goes into the sheet. */
function pickDocFor(b: Block, n: Node, anchor: Element | Rect) {
	const others = store.lib.docs.filter((d) => d.id !== store.lib.current)
	openMenu(
		anchor,
		// The hint is what will go into the file: it shows at once that the pick
		// gives a file name rather than some internal "document".
		others.map((d) => ({ kind: 'cmd' as const, id: d.id, title: d.title, hint: docHref(d.title) })),
		(hit) => {
			const d = store.lib.docs.find((x) => x.id === hit.id)
			if (d) linkSticky(b, n, d.title)
		}
	)
}

/**
 * Put the document in place. The single path for everyone who changes it entirely:
 * reading the file, undo, deleting a block, editing in the markdown panel.
 *
 * The differences between these cases are in the flags, and that is no trifle.
 * While there were two paths, the second forgot `resolveEmbeds`, and a sticky with
 * a link to another document lost its contents on any edit of the text.
 *
 * `fit` — fit everything on the screen: a new file was opened, and the camera must
 * start afresh. `animate` — do not wipe the canvas but carry the nodes to their new
 * places: for editing in the panel, where a person types and looks at the same spot.
 * `keepUid` — return the selection to the node with this uid, if it survived.
 */
function applyDoc(next: Doc, opts: { fit?: boolean; animate?: boolean; keepUid?: string | null } = {}) {
	// The note window holds a block's number, and in a new document it means another.
	hideNote()
	doc = next
	reindex()
	resolveEmbeds(doc)
	// Through the one place that drops a selection, not by hand. Here the fields
	// were emptied while the view kept showing what it had last been told to show —
	// and the "plus" handles are a pool of four elements that are hidden, never
	// removed. So after a whole block was deleted they stayed hanging over the bare
	// canvas, at the place where the root had been. Measured: `doc.blocks` 0, not a
	// node left in the DOM, and two `.mm-handle` with `display: grid` at x 105 and
	// x 261. A selected link was not cleared here at all, so `⌫` afterwards reached
	// for a link the document no longer holds.
	selection = []
	syncSelection()
	view.setDoc(doc, opts.animate)
	if (opts.fit) view.zoomToFit()
	if (opts.keepUid) {
		for (const b of doc.blocks) {
			const n = b.nodes.find((x) => x.uid === opts.keepUid)
			if (n) {
				select(n)
				break
			}
		}
	}
	refreshCtx()
	updateStats()
	syncBack()
	syncTextFromDoc()
	touch()
}

/*
 * A step of the history can move a library document too: the edit of a window
 * sheet went into another file, and the canvas's snapshot says nothing about it.
 * The document is written FIRST — `applyDoc` resolves the embeds, and by then
 * what lies behind the link has to be the restored text already.
 */
function undo() {
	const step = history.undo(doc)
	if (!step) return
	if (step.lib) store.write(step.lib.id, step.lib.before)
	applyDoc(step.doc)
	if (step.lib) library.refresh()
}
function redo() {
	const step = history.redo(doc)
	if (!step) return
	if (step.lib) store.write(step.lib.id, step.lib.after)
	applyDoc(step.doc)
	if (step.lib) library.refresh()
}

// ───────────────────────────── editing a map ─────────────────────────────────

function addTreeNode(rel: Node, mode: 'child' | 'sibling') {
	const b = blockOf(rel)
	if (!b || b.kind !== 'mindmap') return
	const parent = mode === 'child' ? rel : rel.parent
	if (!parent) return

	let created: Node | null = null
	mutate(() => {
		const node = makeNode('New node', parent)
		const at = mode === 'child' ? parent.children.length : parent.children.indexOf(rel) + 1
		parent.children.splice(at, 0, node)
		b.nodes.push(node)
		connect(b, parent, node, '', 'solid', false)
		if (parent.collapsed) parent.collapsed = false
		created = node
	})
	if (created) {
		select(created)
		requestAnimationFrame(() => startEdit(created!, true))
	}
}

/**
 * A "plus" on a map's node: which of the two things it means is told by the side
 * it stands on — `treeModeBySide`. Both are what the rail and the keys already do,
 * a child by Tab and a node above by ⌥Enter, so the press cannot mean a third.
 */
function addMapNode(n: Node, side: string) {
	const how = treeModeBySide(side, { side: n.side, hasParent: !!n.parent }, view.opts.vertical)
	if (how === 'before') addParent(n)
	else addTreeNode(n, 'child')
}

// ───────────────────────────── editing a diagram ─────────────────────────────

/** The standard gap between a diagram's steps: "emptiness" is measured by it too. */
const FLOW_GAP = 90

/** Where to offset a new node so it lies along the flow's direction. */
function flowOffset(dir: FlowDirection, n: Node): { x: number; y: number } {
	const gap = FLOW_GAP
	if (dir === 'LR') return { x: n.x + n.w + gap, y: n.y }
	if (dir === 'RL') return { x: n.x - n.w - gap, y: n.y }
	if (dir === 'BT') return { x: n.x, y: n.y - n.h - gap }
	return { x: n.x, y: n.y + n.h + gap }
}

/** The same, but from the side the "plus" was pressed on, not the diagram's flow. */
function sideOffset(side: string, n: Node): { x: number; y: number } {
	const gap = FLOW_GAP
	if (side === 'r') return { x: n.x + n.w + gap, y: n.y }
	if (side === 'l') return { x: n.x - n.w - gap, y: n.y }
	if (side === 't') return { x: n.x, y: n.y - n.h - gap }
	return { x: n.x, y: n.y + n.h + gap }
}

/**
 * What a "plus" pressed on this side of a diagram's node means.
 *
 * Along the flow — the next step, against it — the previous one, across — a branch
 * alongside, from the same predecessors. Otherwise the side would mean nothing: all
 * four points did one and the same thing, and the right one in a top-down diagram
 * put the step under the node. Choosing the direction with the mouse is only
 * possible this way: in an automatic layout a node's place is computed by the
 * algorithm, and "on the right" there is not a coordinate but a branch.
 */
function flowModeBySide(dir: FlowDirection, side: string): 'next' | 'prev' | 'parallel' {
	const ahead = dir === 'LR' ? 'r' : dir === 'RL' ? 'l' : dir === 'BT' ? 't' : 'b'
	const back = { l: 'r', r: 'l', t: 'b', b: 't' }[ahead]
	return side === ahead ? 'next' : side === back ? 'prev' : 'parallel'
}

function addFlowNext(from: Node, mode: 'next' | 'prev' | 'parallel', side?: string) {
	const b = blockOf(from)
	if (!b || b.kind !== 'flow') return
	let created: Node | null = null

	mutate(() => {
		const node = addFlowNode(b, 'Step', 'rect')
		// In an automatic layout a coordinate is only a hint, the place is computed by
		// the algorithm. In a diagram laid out by hand it stays, though: there the node
		// stands exactly on the side that was pressed, and `mx`/`my` are needed to
		// survive a reload — they are written to the file, not `x`/`y`.
		const at = side ? sideOffset(side, from) : flowOffset(b.dir, from)
		node.ax = from.ax + from.aw / 2
		node.ay = from.ay + from.ah / 2
		node.x = at.x
		node.y = at.y
		if (b.manual) {
			node.mx = at.x
			node.my = at.y
		}

		if (mode === 'next') {
			connect(b, from, node)
		} else if (mode === 'prev') {
			// The step before this one: the arrow comes into the chosen node. We do not
			// touch other edges — cutting into the middle of a chain would mean deciding
			// for the person which of them to re-hook.
			connect(b, node, from)
		} else {
			// "Alongside" is a branch from the same predecessors as the chosen one's.
			const preds = b.edges.filter((e) => e.to === from).map((e) => e.from)
			if (preds.length === 0) connect(b, from, node)
			else for (const p of preds) connect(b, p, node)
		}
		created = node
	})

	if (created) {
		select(created)
		requestAnimationFrame(() => startEdit(created!, true))
	}
}

/**
 * Bold / italic / code are applied to the whole caption at once.
 * Whimsical can do it to a selected piece, but there a caption is its own text
 * engine; here a node's text is a line of markdown, and editing a piece would come
 * down to working with caret positions inside contenteditable for a rare case.
 */
function toggleMark(mark: string) {
	forSelection((n) => {
		n.text = toggleWrap(n.text, mark)
	})
}

function duplicate(n: Node) {
	const b = blockOf(n)
	if (!b) return
	// A sheet has one node, and it is the whole block too: the block is duplicated
	// rather than the node — a copy of the node would lie as a second line in the
	// same sheet. The copy is written as markup, like any new block: that way by
	// construction it holds nothing the file does not express.
	if (b.kind === 'sticky') {
		const at = b.at ? { x: b.at.x + STICKY_GAP, y: b.at.y + STICKY_GAP } : undefined
		appendBlock(`${serializeBlock({ ...b, at }).join('\n')}\n`)
		return
	}
	let made: Node | null = null
	mutate(() => {
		if (b.kind === 'mindmap' && n.parent) {
			const copy = makeNode(n.text, n.parent)
			n.parent.children.splice(n.parent.children.indexOf(n) + 1, 0, copy)
			rebuildTree(b)
			made = copy
		} else if (b.kind === 'flow') {
			const copy = addFlowNode(b, n.text, n.shape)
			copy.ax = n.ax
			copy.ay = n.ay
			if (b.manual) {
				copy.mx = (n.mx ?? n.x) + 40
				copy.my = (n.my ?? n.y) + 40
			}
			for (const e of b.edges.filter((x) => x.to === n)) connect(b, e.from, copy, e.label, e.style, e.arrow)
			made = copy
		}
	})
	if (made) select(made)
}

/** A day in milliseconds: the dates on a Gantt chart are counted in them. */
const DAY = 86400000

/** Tab on a board, in a Gantt and in a sequence adds the next element of that kind. */
function addNext(n: Node) {
	const b = blockOf(n)
	if (!b) return
	let made: Node | null = null

	mutate(() => {
		if (b.kind === 'board' || b.board === 'swimlane') {
			const copy = makeNode('New card', null, 'rect', freshKey(b))
			copy.lane = n.lane
			copy.col = n.col
			copy.ax = n.ax
			copy.ay = n.ay
			b.nodes.splice(b.nodes.indexOf(n) + 1, 0, copy)
			if (b.board === 'journey') {
				copy.score = n.score ?? 3
				// In a journey a column is a step, so a new step shifts the tail.
				copy.col = (n.col ?? 0) + 1
				for (const m of b.nodes) if (m !== copy && (m.col ?? 0) > (n.col ?? 0)) m.col = (m.col ?? 0) + 1
				b.columns = b.columns ?? []
				b.columns.splice((n.col ?? 0) + 1, 0, b.columns[n.col ?? 0] ?? '')
			}
			made = copy
		} else if (b.kind === 'cards') {
			made = addCard(b, n)
		} else if (b.kind === 'gantt') {
			const copy = makeNode('New task', null, 'rect', freshKey(b))
			copy.ganttStart = n.ganttEnd ?? Date.now()
			copy.ganttEnd = copy.ganttStart + 7 * DAY
			copy.ganttSection = n.ganttSection
			copy.ganttTags = []
			b.nodes.splice(b.nodes.indexOf(n) + 1, 0, copy)
			made = copy
		} else if (b.kind === 'sequence') {
			const copy = makeNode('Participant', null, 'rect', freshKey(b))
			b.nodes.splice(b.nodes.indexOf(n) + 1, 0, copy)
			made = copy
		} else if (b.kind === 'table') {
			// A table's row is all its cells at once: a table with a hole in a row is not
			// written back without inventing empty ones.
			const at = (n.lane ?? 0) + 1
			for (const m of b.nodes) if ((m.lane ?? 0) >= at) m.lane = (m.lane ?? 0) + 1
			const cols = Math.max(1, (b.columns?.length ?? 0))
			for (let c = 0; c < cols; c++) {
				const cell = makeNode('', null, 'rect', freshKey(b))
				cell.lane = at
				cell.col = c
				b.nodes.push(cell)
				if (c === 0) made = cell
			}
		}
	})

	if (made) {
		select(made)
		requestAnimationFrame(() => startEdit(made!, true))
	}
}

/**
 * The next element of the same kind: a child in a map, a step in a diagram, a card
 * on a board. This is Tab, and the rail's button, and a ⌘K row — one action that in
 * each block is called by its own word. The kind is chosen by `addKind`, and that
 * decision is one for the whole application: otherwise the rail would offer a card
 * where Tab adds a step.
 */
function addElement(n: Node) {
	const b = blockOf(n)
	if (!b || b.kind === 'links') return
	const k = addKind({ kind: b.kind, board: b.board })
	if (k === 'none') return
	if (k === 'child') addTreeNode(n, 'child')
	else if (k === 'step') addFlowNext(n, 'next')
	else addNext(n)
}

/** The kind of element that will be added to the selected node's block. */
function addRole(): ReturnType<typeof addKind> | null {
	const b = selected ? blockOf(selected) : null
	return b && b.kind !== 'links' ? addKind({ kind: b.kind, board: b.board }) : null
}

/** A message after the selected one, between the same participants. */
function addMessageAfter(e: Edge) {
	const b = blockOfEdge(e)
	if (!b || b.kind !== 'sequence') return
	mutate(() => {
		const copy = { ...e, id: `${e.id}x`, uid: '', label: 'message', bend: [] }
		b.edges.splice(b.edges.indexOf(e) + 1, 0, copy)
	})
}

/** A node becomes a checkbox, drops it or changes its state. */
function toggleCheck(n: Node) {
	// The state is taken from the one that was clicked and put on all of them:
	// otherwise half the selection would switch on and half would switch off.
	const next = n.checked === undefined ? false : n.checked ? undefined : true
	forSelection((x) => {
		x.checked = next
	})
}

/**
 * Apply an edit to the whole selection as one step of history. A step per node
 * would mean that undo takes a group action apart piece by piece.
 */
function forSelection(fn: (n: Node) => void, mergeKey?: string) {
	const targets = [...selection]
	if (targets.length === 0) return
	mutate(() => {
		for (const n of targets) fn(n)
	}, mergeKey)
	selectMany(targets)
}

function setColor(color: string | null) {
	forSelection((n) => {
		if (color) n.color = color
		else delete n.color
	})
}

/**
 * A sticky's width by a step of the width scale (`STICKY_W.step`), `steps` — signed.
 * Buttons pressed in a row merge into one step of history: a person fits the
 * width by eye, and every press as a separate record would make "undo"
 * useless.
 */
function stickyResize(b: Block | null, steps: number) {
	if (!b || b.kind !== 'sticky') return
	mutate(() => {
		b.width = clampW((b.width ?? STICKY_W.def) + steps * STICKY_W.step)
	}, 'sticky-w')
}

/**
 * A sticky's size by a step of the scale, and the same button returns the picking.
 *
 * The step goes from the size that is on the screen now: it could have been set by
 * `size=` or picked automatically — to the eye it is one number, and "a step larger"
 * means larger than what is seen rather than what is written. So the size is asked
 * of the view, and asked before the edit: after it the DOM is already recomputed.
 *
 * `d === null` — return the picking: the `size=` record leaves the file, and the
 * size is chosen by the layout again.
 */
function stickyFont(b: Block | null, n: Node, d: number | null) {
	if (!b || b.kind !== 'sticky') return
	// A sheet without a box is set by the style default, and that is the lowest step
	// of the scale — this is checked by a test against style.css.
	const cur = view.stickyFontSize(n.uid) ?? FIT_FLOOR.fs
	mutate(() => {
		if (d === null) delete b.size
		else b.size = stepSize(cur, d)
	}, 'sticky-size')
}

function setShape(shape: NodeShape) {
	forSelection((n) => {
		n.shape = shape
	})
}

/** Returning a diagram to the automatic layout: the manual coordinates are dropped. */
/**
 * Put a diagram into manual mode, and all its nodes into canvas coordinates.
 *
 * The second matters more than the first. The coordinates in the file live in their
 * own system: a block is normalised by its minimum on layout, and that drifts as
 * soon as the diagram above grows taller or shorter. Convert one node and leave the
 * rest, and it will jump away by the block's offset.
 */
function toManual(b: Block) {
	b.manual = true
	for (const n of b.nodes) {
		n.mx = n.x
		n.my = n.y
	}
	// The manual coordinates are rebuilt from the current world ones on every gesture:
	// a block is based on its top left corner, and that corner drifts as soon as the
	// outermost node moves. The edges' routes live in the same system and are rebuilt
	// together with the nodes — otherwise on the next gesture a bend point would be
	// counted from the old corner.
	for (const e of b.edges) if (e.hand?.length) e.hand = e.bend.map((p) => ({ ...p }))
}

/**
 * Remove a bend point. When the last one is gone, no field is left at all: an empty
 * route and no route are one and the same thing, and it must leave no line in the
 * file.
 */
function dropBend(line: Edge | Link, i: number) {
	if (!line.hand || i < 0 || i >= line.hand.length) return
	mutate(() => {
		const rest = line.hand!.filter((_, k) => k !== i)
		line.hand = rest.length ? rest : undefined
	})
	selectEdge(line)
}

// ───────────────────────────── links between blocks ──────────────────────────

/*
 * A link joins what a diagram's own edges cannot: a sheet and a branch of a map,
 * two nodes of different diagrams, a whole diagram and a sheet. In the file it is
 * a row of a `kind=links` block; everything here is about that row.
 *
 * There is no tool and no mode, and that is the point. The handle a selected
 * object already shows does both jobs: a press lays a neighbour down, a drag onto
 * another object lays a link. So "join anything to anything" needed no button in
 * the rail, and the decision written down in `rail.ts` stands untouched.
 */

/** Where a link's end leads: a node in a block, or the whole block. */
type Place = { block: Block; node: Node | null }

/**
 * A link rather than an edge of a diagram. They are told apart by the ends: an
 * edge holds nodes, a link holds the text of an anchor. That is the difference
 * itself, not a flag put beside it.
 */
const isLink = (x: Edge | Link): x is Link => typeof x.from === 'string'

function linkById(id: string): Link | null {
	for (const b of doc.blocks) {
		for (const l of b.links ?? []) if (l.uid === id) return l
	}
	return null
}

/**
 * A line by the uid its hit area carries. There is no index for the links: a
 * document holds a handful of them, while the index is rebuilt after every edit —
 * paying for it would cost more than the walk it saves.
 */
const lineById = (id: string): Edge | Link | null => (id.startsWith('L|') ? linkById(id) : edgeById(id))

/**
 * The blocks that have something on the canvas. A links block has not: it is a set
 * of rows about other blocks. Wherever blocks are counted, paged through as slides,
 * snapped to or asked for a free place, it must not be among them — its 0×0
 * rectangle at the origin would be an empty slide, a phantom guide and a place taken
 * where nothing stands.
 */
const drawnBlocks = () => doc.blocks.filter((b) => b.kind !== 'links')

/** The block of a link — the one whose rows it is written in. */
const blockOfLink = (l: Link) => doc.blocks.find((b) => b.links?.includes(l)) ?? null

/**
 * A link from one place to another.
 *
 * The ends go into the file as addresses, and an address is what a block or a node
 * may fail to have: a block whose name is punctuation alone has no anchor. Then
 * nothing is written and it is said why — a row leading to `#` would be a link
 * that cannot be followed.
 *
 * The new link is selected at once: its panel is then already open on it, and a
 * wrong end is one press from being swapped or undone.
 */
function addLink(a: Place, b: Place) {
	const from = anchorHref(doc, a.block, a.node)
	const to = anchorHref(doc, b.block, b.node)
	if (!from || !to) {
		flash('Such an object cannot be linked: it has no name to address it by')
		return
	}
	// Both ends on one object: there is nothing to draw and nothing to say by it.
	if (from === to) return
	const fresh: Link = {
		uid: '',
		from,
		to,
		fromText: anchorText(a.block, a.node),
		toText: anchorText(b.block, b.node),
		label: '',
		style: 'solid',
		arrow: true,
	}
	const had = doc.blocks.find((x) => x.kind === 'links')
	if (had) {
		mutate(() => {
			had.links = [...(had.links ?? []), fresh]
			assignLinkUids(had.links)
		})
		selectEdge(linkById(fresh.uid))
		return
	}
	// The first link of a document brings the block with it, and as text: that way
	// it is by construction expressible in markdown, and a person opening the file
	// sees how the kind is written (the same rule as in `appendBlock`).
	appendBlock(`## Links\n<!-- mm: kind=links -->\n\n${linkLine(fresh)}\n`)
	selectEdge(linkById(`L|${from}>${to}`))
}

/**
 * Taking a link away. The last one takes its block with it: a `kind=links` marker
 * with no rows under it is a heading about nothing, and it would stay in the file
 * for good — a block is not deleted by deleting what is inside it.
 */
function dropLink(l: Link) {
	const b = blockOfLink(l)
	if (!b?.links) return
	if (b.links.length === 1) {
		dropBlocks([b])
		selectEdge(null)
		return
	}
	mutate(() => {
		b.links = b.links!.filter((x) => x !== l)
		assignLinkUids(b.links)
	})
	selectEdge(null)
}

/**
 * Swapping the ends: the arrow turns round without the row being retyped.
 *
 * A hand-made route is read from the first end to the second, so with the ends
 * swapped it is reversed too — otherwise the line would bend the wrong way round
 * and the swap would look like a bug in the drawing.
 */
function swapLink(l: Link) {
	const b = blockOfLink(l)
	if (!b?.links) return
	mutate(() => {
		const from = l.from
		const text = l.fromText
		l.from = l.to
		l.fromText = l.toText
		l.to = from
		l.toText = text
		if (l.hand) l.hand = [...l.hand].reverse()
		assignLinkUids(b.links!)
	})
	selectEdge(l)
}

/*
 * The connector: the rail's button for the same link.
 *
 * The drag from the handle stays and stays first — it is one gesture, and it
 * names both ends at once. But it is invisible: nothing on the screen says that a
 * handle can be dragged somewhere other than into emptiness, and a person who has
 * not been told simply does not have the feature. The button says it out loud.
 *
 * What the button does NOT do is switch a mode on. It is armed for exactly one
 * link and disarms itself the moment that link is laid, or the moment a press
 * lands on nothing — the same life as the picked sheet of `aimSticky`, and for
 * the same reason written down in `rail.ts`: a tool that stays on makes a second
 * object and a third until it is switched off, and that is what we do not have.
 *
 * The selected object, if there is one, is already the first end. Then the whole
 * link is one press, and the button costs no more than the drag it makes visible.
 */

/** Armed for one link; the first end, when it is already known. */
let linking = false
let linkFrom: Place | null = null

const placeOf = (n: Node): Place | null => {
	const b = blockOf(n)
	return b ? { block: b, node: n } : null
}

/**
 * What lies under a point: a node, or a whole block taken by its caption. The
 * same two targets the drag from the handle knows — one answer for both, or the
 * button and the drag would come to link different things.
 */
function placeAt(x: number, y: number): Place | null {
	const id = view.nodeAt(x, y)
	const n = id ? nodeById(id) : null
	if (n) return placeOf(n)
	const i = view.blockTitleAt(x, y)
	const b = i === null ? null : doc.blocks[i]
	return b && b.kind !== 'links' ? { block: b, node: null } : null
}

/** The button is lit while it waits: an armed tool that looks idle is a trap. */
const paintLinkBtn = () =>
	rail.querySelector('[data-cmd="link-tool"]')?.classList.toggle('on', linking)

function armLink() {
	// A sheet was being placed, and now it is not: two things waiting for one press
	// would both answer it.
	stopAiming()
	linking = true
	linkFrom = selected ? placeOf(selected) : null
	canvas.classList.add('linking')
	paintLinkBtn()
	flash(linkFrom ? 'Press the object to link to' : 'Press the first object, then the second')
	// The first end may be known already — then the line is there before the cursor
	// moves. Waiting for a move would mean a button that lights up and shows nothing.
	if (cursor) linkAim(cursor)
}

/*
 * While the second end is being chosen, the link is already on the screen.
 *
 * The line is drawn by `setPreview` — the very one the drag from a handle draws.
 * Two gestures lay one link, and a second kind of hint for it would be a
 * difference invented rather than found: whichever way it is begun, what follows
 * the cursor looks the same.
 *
 * What is under the cursor lights up as well, as it does under a drag. Without it
 * the line merely ends somewhere inside a box and says nothing about whether that
 * box is the one that will be taken.
 */
let linkOver: string | null = null
let linkTitle: number | null = null

function linkAim(p: Pt) {
	if (!linkFrom) return
	view.setPreview(endBox(linkFrom), view.screenToWorld(p.x, p.y))
	// The target is read by the function the press itself will read it by: what
	// lights up is then what is taken, with nothing in between to disagree.
	const hit = placeAt(p.x, p.y)
	// The first end is not a target: a link onto one object is not laid, so lighting
	// it would promise something that will not happen.
	const to = hit && hit.block === linkFrom.block && hit.node === linkFrom.node ? null : hit
	const over = to?.node?.uid ?? null
	if (over !== linkOver) {
		if (linkOver) view.elementOf(linkOver)?.classList.remove('droptarget')
		linkOver = over
		if (over) view.elementOf(over)?.classList.add('droptarget')
	}
	const title = to && !to.node ? doc.blocks.indexOf(to.block) : null
	if (title !== linkTitle) {
		if (linkTitle !== null) view.titleOf(linkTitle)?.classList.remove('droptarget')
		linkTitle = title
		if (title !== null) view.titleOf(title)?.classList.add('droptarget')
	}
}

/** Disarming; `true` — it was armed, and now it is not. */
function stopLinking(): boolean {
	if (!linking) return false
	linking = false
	linkFrom = null
	canvas.classList.remove('linking')
	paintLinkBtn()
	// The line and the box it lit go with it: they are one hint, not two.
	view.setPreview(null, null)
	if (linkOver) view.elementOf(linkOver)?.classList.remove('droptarget')
	if (linkTitle !== null) view.titleOf(linkTitle)?.classList.remove('droptarget')
	linkOver = null
	linkTitle = null
	return true
}

/**
 * A press while the connector waits. `true` — the press has been taken, and the
 * canvas is not to go on reading it as a selection or a drag.
 */
function linkPress(e: PointerEvent): boolean {
	if (!linking) return false
	e.preventDefault()
	// Anything but the left button is a refusal: the right one opens a menu, and a
	// link laid out from under it would be a surprise (the same rule as for a sheet).
	if (e.button !== 0) {
		stopLinking()
		return true
	}
	const hit = placeAt(e.clientX, e.clientY)
	if (!hit) {
		stopLinking()
		flash('A link is laid between objects; there is nothing in that place')
		return true
	}
	if (!linkFrom) {
		linkFrom = hit
		select(hit.node ?? null)
		flash('Now the second object')
		linkAim({ x: e.clientX, y: e.clientY })
		return true
	}
	const from = linkFrom
	stopLinking()
	addLink(from, hit)
	return true
}

/**
 * Align or lay out the selected. Only on a diagram: in a map a node's place is set
 * by the tree, and there is nothing to move by hand.
 */
function arrangeSelection(kind: AlignEdge | 'dx' | 'dy') {
	const b = selected ? blockOf(selected) : null
	if (!b || b.kind !== 'flow') return
	const nodes = selection.filter((n) => blockOf(n) === b && !n.dummy)
	const spread = kind === 'dx' || kind === 'dy'
	if (nodes.length < (spread ? 3 : 2)) return

	const rects = nodes.map((n) => ({ x: n.x, y: n.y, w: n.w, h: n.h }))
	const shifts = spread ? distribute(rects, kind === 'dx' ? 'x' : 'y') : align(rects, kind)
	mutate(() => {
		toManual(b)
		nodes.forEach((n, i) => {
			n.mx = n.x + shifts[i]!.dx
			n.my = n.y + shifts[i]!.dy
		})
	})
	selectMany(nodes)
}

/**
 * Remove the emptiness in a manual diagram: the layers close up to the standard gap.
 *
 * The automatic layout does not need this — it rebuilds itself. In a manual one,
 * though, deleting a couple of steps leaves a hole, and pulling the tail up by hand is dreary.
 */
function compactBlock(b: Block) {
	const nodes = b.nodes.filter((n) => !n.dummy)
	if (nodes.length < 2) return
	const axis = b.dir === 'LR' || b.dir === 'RL' ? 'x' : 'y'
	const shifts = compact(nodes.map(rectOf), axis, FLOW_GAP)
	mutate(() => {
		toManual(b)
		nodes.forEach((n, i) => {
			n.mx = n.x + shifts[i]!.dx
			n.my = n.y + shifts[i]!.dy
		})
	})
}

/**
 * Following an internal link from a node's text.
 *
 * A link to a diagram works in any markdown reader, and here it also brings the
 * camera along; a link with a node's name works only here, and in another reader it
 * simply will not find the anchor.
 */
/**
 * Open a neighbouring document by the name in a link.
 *
 * We search by the title rather than by the library's identifier: the identifier
 * lives only in this browser and survives neither exporting the file nor sending it
 * on. The name survives — and in another reader the same link will open the
 * neighbouring file, that is do exactly the same thing.
 */
/**
 * A library document by the name in a link. First the exact name, then through a
 * slug: a link is written both as `Parsing an incoming request` and as
 * `parsing-an-incoming-request`, and both times one document is meant.
 */
function docNamed(name: string) {
	const want = name.trim().replace(/\.md$/i, '')
	if (!want) return null
	const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
	return (
		store.lib.docs.find((d) => same(d.title, want)) ??
		store.lib.docs.find((d) => same(slug(d.title), slug(want))) ??
		null
	)
}

function openDocNamed(name: string) {
	const want = name.trim().replace(/\.md$/i, '')
	if (!want) return
	const hit = docNamed(want)
	if (!hit) {
		flash(`There is no document “${want}” in the library`)
		return
	}
	if (hit.id === store.lib.current) {
		flash('This is the open document')
		return
	}
	library.openDoc(hit.id)
}

function jumpTo(href: string) {
	const hit = findAnchor(doc, href)
	if (!hit) {
		flash('There is no anchor with that name')
		return
	}
	const target = hit.node ?? hit.block.nodes.find((n) => !n.dummy)
	if (!target) return
	select(target)
	view.reveal(rectOf(target), 120)
}

/**
 * ⌘L — a link to the diagram into the clipboard. To the diagram, not the node: a
 * list item in markdown has no anchor, and such a link would die in GitHub and
 * Obsidian. A heading, though, is an ordinary anchor and works everywhere.
 */
function copyBlockLink() {
	const b = selected ? blockOf(selected) : null
	if (!b?.title) return
	// Through the same address a link is written by: a second sheet of one name
	// takes `-1`, and a copied link must not quietly point at the first of them.
	const href = anchorHref(doc, b, null)
	if (!href) return
	const md = `[${b.title}](${href})`
	void navigator.clipboard
		?.writeText(md)
		.then(() => flash(`A link to “${b.title}” has been copied`))
		.catch(() => flash('The clipboard is unavailable'))
}

/** A node's rectangle in canvas coordinates. */
const rectOf = (n: Node): Rect => ({ x: n.x, y: n.y, w: n.w, h: n.h })

/**
 * Shifting the selected with the arrows: by a pixel or by a step of the grid.
 *
 * A series of presses adds up to one step of history — by the merge key, the same
 * mechanism that keeps undo from taking a typed word apart letter by letter.
 */
function nudgeSelection(dx: number, dy: number) {
	const b = selected ? blockOf(selected) : null
	if (!b || b.kind !== 'flow') return
	const nodes = selection.filter((n) => blockOf(n) === b && !n.dummy)
	if (!nodes.length) return
	mutate(() => {
		// A shift in an automatic diagram puts it into manual mode — the same rule as
		// for the first drag with the mouse. Otherwise there would be an action that
		// silently does not work: the layout would put the node straight back.
		toManual(b)
		for (const n of nodes) {
			n.mx = n.x + dx
			n.my = n.y + dy
		}
	}, `nudge:${nodes[0]!.uid}`)
	showMeasure()
}

/**
 * The distances to the neighbours while ⌥ is held.
 *
 * Drawn with the same labels as the equal intervals on a drag: this is one and the
 * same knowledge, and it must look the same. The measurement needs no layer of its
 * own — only a reason to show them.
 */
function showMeasure() {
	const b = selected ? blockOf(selected) : null
	if (drag || !b || b.kind !== 'flow') return
	const others = b.nodes.filter((n) => n !== selected && !n.dummy).map(rectOf)
	view.setGuides(measure(rectOf(selected!), others))
}

/**
 * The new node stands ABOVE the current one: that one goes a level deeper with its
 * whole subtree. In markdown this is simply an indent, so nothing but the edges has
 * to be rebuilt — the tree is the source.
 *
 * A root cannot be given a parent: it comes from the block's heading, not a list.
 * A top-level node can: the new parent will itself become a top-level item, and
 * that is lawful, a block may hold as many as you like.
 */
function addParent(n: Node) {
	const b = blockOf(n)
	const parent = n.parent
	if (!b || b.kind !== 'mindmap' || !parent) return
	let created: Node | null = null
	mutate(() => {
		const node = makeNode('New node', parent)
		parent.children.splice(parent.children.indexOf(n), 1, node)
		node.children = [n]
		n.parent = node
		rebuildTree(b)
		created = node
	})
	if (created) {
		select(created)
		requestAnimationFrame(() => startEdit(created!, true))
	}
}

/**
 * Folding by branches. A state of the view, not written to the file — like the
 * tree's direction: in markdown it has nowhere to live.
 */
function foldAll(on: boolean) {
	const b = selected ? blockOf(selected) : null
	if (!b || b.kind !== 'mindmap') return
	for (const n of b.nodes) if (n.children.length) n.collapsed = on
	view.relayout(true)
	refreshCtx()
}

/** Fold everything deeper than the selected: its level and all above it remain. */
function foldToLevel() {
	const b = selected ? blockOf(selected) : null
	if (!b || b.kind !== 'mindmap' || !selected) return
	const depth = selected.depth
	for (const n of b.nodes) if (n.children.length) n.collapsed = n.depth >= depth
	view.relayout(true)
	refreshCtx()
}

/** Fold the sisters: the most useful of the folds — focus on one's own branch. */
function foldSiblings() {
	const p = selected?.parent
	if (!selected || !p) return
	for (const s of p.children) if (s !== selected && s.children.length) s.collapsed = true
	view.relayout(true)
	refreshCtx()
}

/**
 * Focus on a branch: leave the selected node with its subtree in view.
 *
 * Focus has no state of its own, and that is not thrift — it is more honest this
 * way. "Focus" is exactly the two things we already have: fold everything aside on
 * the way to the root and fit what is left on the screen. Giving their combination
 * a third mode would mean one more state to leave — and this one needs no leaving:
 * unfold the branch, and everything is back.
 *
 * The difference from "fold the sisters": there one level is folded, here every one
 * on the way to the root, so only one's own branch stays in view.
 */
function focusBranch() {
	const b = selected ? blockOf(selected) : null
	if (!selected || !b || b.kind !== 'mindmap') return
	// The path from the node to the root: all that is not on it and has children folds.
	const path = new Set<Node>()
	for (let n: Node | null = selected; n; n = n.parent) path.add(n)
	for (const n of b.nodes) {
		if (!n.children.length || path.has(n)) continue
		// Inside the branch itself we touch nothing: focus shows it whole.
		let inside = false
		for (let a: Node | null = n; a; a = a.parent) if (a === selected) inside = true
		if (!inside) n.collapsed = true
	}
	view.relayout(true)
	refreshCtx()
	// We fit the whole branch rather than the selected node: "fit the selected" would
	// bring the camera right up to one word.
	const box: Rect[] = []
	const walk = (n: Node) => {
		box.push({ x: n.x, y: n.y, w: n.w, h: n.h })
		if (!n.collapsed) for (const c of n.children) walk(c)
	}
	walk(selected)
	const r = union(box)
	if (r) view.zoomToFit(window.innerWidth <= 760 ? 20 : 64, r)
}

/**
 * A return to the automatic layout. The edges' manual routes go together with the
 * nodes' manual coordinates: they are placed around a diagram that will not exist
 * after the recompute, and would be left meandering in emptiness.
 */
function toAuto(b: Block) {
	b.manual = false
	for (const n of b.nodes) {
		n.mx = undefined
		n.my = undefined
	}
	for (const e of b.edges) e.hand = undefined
}

/**
 * The stroke of the line coming into a map's node. This is a property of the BRANCH
 * rather than the node: a tree's node has exactly one edge to its parent, so it
 * needs no surface of its own — the choice stands beside the branch's colour.
 */
function setBranchWire(b: Block, n: Node, style: EdgeStyle) {
	const e = b.edges.find((x) => x.to === n)
	if (!e || e.style === style) return
	mutate(() => {
		e.style = style
	})
	select(n)
}

function relayoutBlock(b: Block) {
	if (!b.manual) return
	mutate(() => toAuto(b))
}

function setDirection(b: Block, dir: FlowDirection) {
	if (b.dir === dir) return
	mutate(() => {
		b.dir = dir
		// The direction is set by the flow of the layers, so changing the direction
		// returns the diagram to the automatic layout — or the button would do nothing.
		if (b.manual) toAuto(b)
	})
}

/**
 * Remove blocks entirely — by rewriting the file without them.
 *
 * The same path by which a diagram is deleted from the heading's menu: throwing the
 * block out of `doc.blocks` is not enough, because the writer takes the lines it
 * does not cover from the file verbatim, and the block would return on the next parse.
 */
function dropBlocks(list: Block[]) {
	history.push(doc)
	applyDoc(parseDoc(serializeDoc(doc, list)))
}

function deleteSelection() {
	if (selectedLink) {
		dropLink(selectedLink)
		return
	}
	if (selectedEdge) {
		const b = blockOfEdge(selectedEdge)
		if (!b) return
		const e = selectedEdge
		mutate(() => disconnect(b, e))
		selectEdge(null)
		return
	}
	if (selection.length > 1) {
		const doomed = [...selection]
		// A sheet and a code block are one node and that is all: from the selection such
		// ones leave as a block rather than as a node, otherwise a marker with an empty
		// body is left in the file (for code — an empty fence).
		const whole = [...new Set(doomed.map((n) => blockOf(n)))].filter(
			(b): b is Block => !!b && (b.kind === 'sticky' || b.kind === 'code')
		)
		const cut = (n: Node) => {
			const b = blockOf(n)
			if (!b || whole.includes(b)) return
			if (b.kind === 'mindmap') {
				if (!n.parent) return
				n.parent.children.splice(n.parent.children.indexOf(n), 1)
				rebuildTree(b)
			} else removeFlowNode(b, n)
		}
		if (whole.length) {
			history.push(doc)
			for (const n of doomed) cut(n)
			// A parse anew: it resets the vanishing animation, but a whole block cannot
			// be removed from the file otherwise — see `dropBlocks`.
			applyDoc(parseDoc(serializeDoc(doc, whole)))
			return
		}
		mutate(() => {
			for (const n of doomed) cut(n)
			view.markDying(doomed)
		})
		select(null)
		return
	}

	if (!selected) return
	const n = selected
	const b = blockOf(n)
	if (!b) return

	// A sheet and a code block are one node and that is all: "delete the node" in them
	// means delete the block. Before, only the node left while the block stayed: a
	// marker with an empty body hung in the file, empty paper on the canvas, and there
	// was nothing left to delete it with. Measured: `⌫` on a sheet, `doc.blocks.length`
	// unchanged, the block with zero nodes.
	if (b.kind === 'sticky' || b.kind === 'code') {
		dropBlocks([b])
		return
	}

	// Everywhere but a map a node stands alone: remove it and its edges, and that is all.
	if (b.kind !== 'mindmap') {
		mutate(() => {
			view.markDying([n])
			removeFlowNode(b, n)
		})
		select(null)
		return
	}

	// A map's root is the map itself, exactly as a sheet is its own block: under the
	// root lies the whole tree and nothing else, so "delete this" on it can mean
	// nothing but the block. It used to mean nothing at all — the line here simply
	// returned, so neither ⌫ nor the basket in the panel did anything, and the one
	// road left, "Delete the diagram" in the caption's menu, was shut as well: the
	// panel stood over the caption. Undo brings the diagram back, as it does any
	// other deletion.
	if (!n.parent) {
		dropBlocks([b])
		return
	}
	const doomed: Node[] = []
	const collect = (x: Node) => {
		doomed.push(x)
		for (const c of x.children) collect(c)
	}
	collect(n)
	const ids = new Set(doomed.map((d) => d.uid))
	const next = n.parent

	mutate(() => {
		next.children.splice(next.children.indexOf(n), 1)
		b.nodes = b.nodes.filter((x) => !ids.has(x.uid))
		b.edges = b.edges.filter((e) => !ids.has(e.from.uid) && !ids.has(e.to.uid))
		view.markDying(doomed)
	})
	select(next)
}

/**
 * Remove a step from a chain without breaking it: the incoming edges are re-hooked
 * to the outgoing ones. Deleting the middle of a process and being left with two
 * stumps is almost never what was wanted.
 */
function deleteKeepingLinks(n: Node) {
	const b = blockOf(n)
	if (!b || b.kind !== 'flow') {
		deleteSelection()
		return
	}
	mutate(() => {
		const ins = b.edges.filter((e) => e.to === n && e.from !== n)
		const outs = b.edges.filter((e) => e.from === n && e.to !== n)
		for (const i of ins) {
			for (const o of outs) {
				if (i.from === o.to) continue
				const e = connect(b, i.from, o.to)
				// The label comes from the incoming edge: usually a condition is written
				// before the fork rather than after it.
				if (e && !e.label) e.label = i.label || o.label
			}
		}
		view.markDying([n])
		removeFlowNode(b, n)
	})
	select(null)
}

function toggleCollapse(n: Node) {
	if (n.children.length === 0) return
	n.collapsed = !n.collapsed
	view.relayout(true)
}

// ───────────────────────────── editing text ──────────────────────────────────

let editing: { node?: Node; edge?: Edge | Link; el: HTMLElement; lib?: { id: string; before: string } } | null =
	null

function startEdit(n: Node, all = false) {
	const el = view.elementOf(n.uid)
	if (!el) return
	/*
	 * A window sheet is edited in place, and what is edited is the DOCUMENT: under
	 * the cursor goes its file, and the end of the edit writes it back into the
	 * library (docs/plan-sticky-md.md). It used to be a jump instead of an edit —
	 * "it is edited where it lives" — and that promise is changed deliberately.
	 *
	 * What is shown is the file as it is, the service markers included, while the
	 * showing cuts them out. The inconsistency is deliberate: what is written back
	 * is exactly what was shown in the editor, and guessing where to put a marker
	 * back into a text a person has moved around would cost somebody else's canvas.
	 */
	const b = blockOf(n)
	// A picture has no text to edit: in its body lies a `data:` row, and opening
	// that for editing would put a hundred kilobytes of base64 under the cursor.
	// A picture is replaced by dropping another one, not by typing.
	if (b?.picture) return
	let src: string | undefined
	let lib: { id: string; before: string } | undefined
	if (b?.kind === 'sticky' && b.embed) {
		const link = stripLink(n.text)
		const hit = link ? docNamed(linkedDoc(link.href)) : null
		// There is nothing to edit: the document is gone, or it is this very canvas.
		// The jump stays for those two — it says out loud what is the matter.
		if (!hit || hit.id === store.lib.current) {
			if (link) openDocNamed(linkedDoc(link.href))
			return
		}
		src = store.text(hit.id)
		lib = { id: hit.id, before: src }
	}
	editing = { node: n, el, lib }
	// While editing we show the source markdown: otherwise `**bold**` would turn into
	// "bold" and the markup would be lost on saving.
	view.showRawText(n, true, src)
	// We start the editing on the text itself rather than on the first child: a task
	// node has the tick first, and it is not the tick that must be selected.
	beginContentEdit(el, (el.querySelector('.mm-text') as HTMLElement | null) ?? el, all)
	// The beginning of an edit changes the height of a sheet before a single letter
	// is typed: under the cursor goes the source, where the markers and the empty
	// lines between the paragraphs are lines of their own, and the `height: auto` of
	// an edit lets the paper grow at once. Everything around it — the size handles,
	// the brim strips, the "plus" handles — is counted off the model, and the model
	// has not been measured since the showing. Measured on a 240 × 48 sheet at a size
	// of 18: the paper grew by 74 screen pixels, the lower handles stayed on the
	// former brim and the lower "plus" ended up inside the sheet, 50 pixels above its
	// edge. So the recount is the same one the typing does on every frame — only this
	// one goes before the first letter, which may never be typed at all.
	view.relayout(false)
}

/**
 * A label on a line — on an edge of a diagram and on a link between blocks alike.
 * Both carry one field of words, and the editing is about those words: there is no
 * second kind of label to invent here.
 */
function startEdgeEdit(e: Edge | Link) {
	if (!isLink(e) && !blockOfEdge(e)) return
	if (!e.label) {
		mutate(() => {
			e.label = 'text'
		})
	}
	history.push(doc, `label:${e.uid}`)
	requestAnimationFrame(() => {
		const el = view.labelOf(e.uid)
		if (!el) return
		editing = { edge: e, el }
		el.classList.add('editing')
		beginContentEdit(el, el, true)
	})
}

function beginContentEdit(host_: HTMLElement, textHost: HTMLElement, all: boolean) {
	host_.setAttribute('contenteditable', 'plaintext-only')
	host_.focus()
	const range = document.createRange()
	range.selectNodeContents(textHost)
	if (!all) range.collapse(false)
	const sel = window.getSelection()!
	sel.removeAllRanges()
	sel.addRange(range)
}

/**
 * The text from the node being edited.
 *
 * Inside a node, besides the text itself, live real elements: the fold circle of a
 * map's parent and "show it whole" on a cropped sheet. Both are marked
 * `contenteditable=false` and cannot be edited — but they get into `textContent`
 * on a par with the text, while the CSS that hides "show it whole" does not affect
 * `textContent` at all. Without this filtering, editing appended "−" and "show
 * it whole" to the file: the label of a button was becoming part of the
 * document itself.
 *
 * The filtering goes by "cannot be edited" rather than by class names: this is the
 * same rule by which these elements are marked, and a new button inside a node will
 * fall under it by itself.
 */
/*
 * Line breaks are kept by the browser not only as a character.
 *
 * In `plaintext-only` an Enter that was typed arrives as an ordinary `\n` — but a
 * paste of multi-line text is parsed differently: the browser cuts the content
 * into pieces, and where a line was there is now a new element. In `textContent`
 * the borders between them are invisible, and the lines were glued dead —
 * measured: pasting "Test ale Male\nsat on a pipe" gave "Test ale Malesat on a
 * pipe" in the file, with no break and no space.
 *
 * So the text is collected by a walk rather than by one property: a `<br>` and
 * every piece the browser shows as a separate line give a `\n`. Whether a piece
 * is inline or block is asked of the browser itself, because that is the styles'
 * business: on a sheet, for instance, the body's lines are block `.mm-text`.
 */
function editedText(el: HTMLElement): string {
	let out = ''
	const nl = () => {
		if (out && !out.endsWith('\n')) out += '\n'
	}
	const walk = (host: HTMLElement) => {
		for (const ch of host.childNodes) {
			if (ch instanceof Text) {
				out += ch.nodeValue ?? ''
				continue
			}
			if (!(ch instanceof HTMLElement)) continue
			// The fold circle and "show it whole" are not text: they are marked
			// "cannot be edited", and that is the same rule by which a new button
			// inside a node will fall under the filter by itself.
			if (ch.getAttribute('contenteditable') === 'false') continue
			if (ch.tagName === 'BR') {
				out += '\n'
				continue
			}
			const block = getComputedStyle(ch).display !== 'inline'
			if (block) nl()
			walk(ch)
			if (block) nl()
		}
	}
	walk(el)
	return out
}

/**
 * In plaintext-only a break comes as an ordinary \n, but the trailing empty lines
 * have to be cut: otherwise the node silently grows with every edit. The same
 * tidying serves the window beside the canvas, which shows the text being typed
 * exactly as the commit will write it.
 */
const tidyEdit = (t: string) => t.replace(/\r/g, '').replace(/\n+$/, '').trim()

function endEdit(commit: boolean) {
	if (!editing) return
	const { node, edge, el, lib } = editing
	editing = null
	el.removeAttribute('contenteditable')
	el.classList.remove('editing')
	const tidy = tidyEdit
	const text = tidy(editedText(el))

	let changed = false
	/** What to say about the writing once the summary has been put in its place. */
	let said = ''
	if (node && lib) {
		// A window sheet: under the cursor was the document's file, and the writing
		// goes there. The comparison is with the tidied text — otherwise the trailing
		// line feed of a file alone would count as an edit and write on every exit.
		// An empty text does not commit, as at any node: a document is emptied from
		// the library rather than by a slip of the hand on the canvas.
		if (commit && text && text !== tidy(lib.before)) {
			said = writeLibEdit(lib, text)
			changed = true
		}
		view.showRawText(node, false)
		view.relayout(true)
	} else if (node) {
		if (commit && text && text !== node.text) {
			// The snapshot is put here rather than on the way into the edit: an
			// ordinary click now opens an edit too, and a history step for every
			// click would mean that the first "undo" after a few clicks undoes
			// nothing. The merge key is the old one — edits of one node that go in a
			// row stay one step, otherwise undo would roll back letter by letter.
			history.push(doc, `text:${node.uid}`)
			node.text = text
			// A sheet's name is the first line of its text, so it follows the text
			// here and not at a reload. This edit does not go through `mutate` (see
			// the tail of this function), and the refresh standing there alone left
			// the name as the parse had made it: a sheet typed over to "wwwww" was
			// still called "New sticky", and a link drawn to it went by that name to
			// another sheet of the same one.
			refreshTitles(doc)
			changed = true
		}
		// First put the display back, then measure. The order used to be the other
		// way round, and the measurement landed on the source: the node got its size
		// from `**bold**` while showing "bold". They did not drift apart all at once —
		// text with no markup simply measures the same in both forms.
		view.showRawText(node, false)
		// The recount is needed even when the text did not change: while it was being
		// edited the layout followed what was typed (see `input` on the canvas), and
		// an abandoned edit would leave the sheet stretched under words that are no
		// longer there. Measured: Escape after fifty lines left the paper at 285
		// instead of 240 and the size at 13.
		view.relayout(true)
	} else if (edge) {
		if (commit && text !== edge.label) {
			edge.label = text
			changed = true
			view.relayout(true)
		} else {
			el.textContent = edge.label
		}
	}
	el.blur()
	history.seal()
	updateStats()
	if (said) flash(said)
	/*
	 * Editing text is the same edit of the document as any other, and it must end with
	 * what `mutate` ends with: show the new markdown and start the writing timer.
	 * These two lines were not here, and typed text lived only in memory — until the
	 * next edit of anything else. Measured: the text committed, in the model it is
	 * there, while in localStorage a second and a half later it is still the old one,
	 * and a reload lost it. The markdown panel meanwhile showed something other than
	 * what was on the canvas.
	 *
	 * The showing goes on whether the typing was taken into the document or
	 * abandoned, while the writing waits for a change: the window has been showing
	 * the text as it was typed (`syncTextFromEdit`), and an Escape would leave it
	 * standing on words that are in no document at all.
	 */
	syncTextFromDoc()
	if (changed) touch()
}

// ───────────────────────────── the pointer ───────────────────────────────────

type Drop = { target: Node; mode: 'child' | 'before' | 'after' }

type Drag =
	| { kind: 'pan'; id: number; x: number; y: number; moved: number }
	| { kind: 'maybeLink'; id: number; from: Node; side: string; sx: number; sy: number }
	| {
			kind: 'link'
			id: number
			from: Node
			over: string | null
			/** The number of the block whose caption is under the pointer: a whole-block end. */
			onTitle: number | null
	  }
	/** The node was pressed, but it is not decided yet: is this a click or a drag? */
	| { kind: 'maybe'; id: number; node: Node; sx: number; sy: number }
	/** Dragging a map's node: the place in the tree changes, not the coordinate. */
	| { kind: 'reorder'; id: number; node: Node; banned: Set<string>; drop: Drop | null }
	/** Dragging a diagram's node: the coordinate changes. */
	| {
			kind: 'move'
			id: number
			node: Node
			gx: number
			gy: number
			group: { n: Node; dx: number; dy: number }[]
			/** The neighbours one can snap to; they do not move during the gesture. */
			near: Rect[]
		}
	/** A board's card: the cell changes, not the coordinate. */
	| { kind: 'card'; id: number; node: Node; cell: { lane: number; col: number } | null }
	/** A Gantt bar: a shift in time and a change of section. */
	| { kind: 'bar'; id: number; node: Node; x0: number; start: number; end: number; group: { n: Node; s: number; e: number }[] }
	/** The right edge of a Gantt bar: the duration. */
	| { kind: 'barResize'; id: number; node: Node; x0: number; end: number }
	/** A bend point was pressed: a double click removes it, so we wait for movement. */
	| { kind: 'maybeBend'; id: number; line: Edge | Link; at: number; add: boolean; sx: number; sy: number }
	/** A bend point of a line is being dragged — of a diagram's edge or of a link. */
	| { kind: 'bend'; id: number; line: Edge | Link; at: number; near: Rect[] }
	/** A sequence message was pressed: click or reorder — the movement will decide. */
	| { kind: 'maybeMsg'; id: number; edge: Edge; sx: number; sy: number }
	/** Reordering a message vertically: its place in the order changes. */
	| { kind: 'msg'; id: number; edge: Edge; slot: number }
	/**
	 * Dragging a whole block: the place of the BLOCK on the canvas changes, not of a
	 * node inside it. Two objects begin it — a sheet, and the root of a map, which is
	 * the map itself — and both end in the same `at=` in the file.
	 */
	| { kind: 'block'; id: number; block: Block; gx: number; gy: number; near: Rect[] }
	/**
	 * A heading was pressed: a click opens the block's menu, a movement carries the
	 * block away — which of the two it is, the hand decides.
	 */
	| { kind: 'maybeBlock'; id: number; block: Block; sx: number; sy: number }
	/**
	 * A sheet's size by a grip. The box at the gesture's start is remembered whole:
	 * the still edge is counted from it, and counting it from the current one would
	 * not do — the correction would pile up frame by frame, as with a drag's snapping.
	 */
	| { kind: 'size'; id: number; block: Block; grip: StickyGrip; from: Rect }
	/** The selection frame: dragged over the background with Shift held. */
	| { kind: 'marquee'; id: number; sx: number; sy: number; add: Node[] }

let drag: Drag | null = null

/**
 * The node marked "on the move": it is pale while it is being carried.
 *
 * Exactly one is marked, and the mark must be taken off by whoever put it on —
 * not by every branch of the gesture's end separately. That has already happened:
 * the `move`, `reorder` and `card` branches took the mark off while the sheet's
 * branch did not, and a released sheet stayed pale until the next full DOM
 * rebuild. Measured: after the release `class="mm-node selected dragging"`,
 * opacity 0.35.
 *
 * So the mark lives here in one variable: whoever hangs it has written it down,
 * and it is taken off by the start of `endDrag` and of `cancelDrag`, that is by
 * every path the gesture can possibly end by.
 */
let draggedEl: HTMLElement | null = null

function markDragging(el: HTMLElement | null | undefined) {
	draggedEl?.classList.remove('dragging')
	draggedEl = el ?? null
	draggedEl?.classList.add('dragging')
}

/**
 * The zone by the right edge of a Gantt bar that it is stretched by — in SCREEN
 * pixels. In world units it would shrink together with the scale and become
 * unreachable at a distance. A mouse's zone is too little for a finger: it covers
 * it entirely and does not see where it landed.
 */
const resizeEdge = () => (matchMedia('(pointer: coarse)').matches ? 22 : 12)

/** How close to a neighbour's line a node reaches to it — in SCREEN pixels. */
const SNAP_PX = 7

/**
 * How far from a node it can still be chosen as a drag's target — also in SCREEN
 * pixels, and for the same reason as the Gantt bar: one aims by eye, and in the
 * wide view a node is ten pixels across, so a world radius there would mean one has
 * to hit the letter itself.
 */
const DROP_PX = 32

/**
 * The response to snapping. At Whimsical it is a knock of the trackpad inside their
 * own application; in a browser there is no such thing, but a phone has a vibration
 * motor — and a finger is exactly less precise than a mouse.
 *
 * We buzz on the front: at the moment the snapping appeared. Otherwise the phone
 * would hum the whole drag. On iOS `vibrate` is not supported, there it simply does
 * nothing, and there is no need to promise otherwise.
 */
let wasSnapped = false
const hapticsOn = () => prefs.on('haptics')

function buzz(on: boolean) {
	if (on && !wasSnapped && hapticsOn() && coarse()) navigator.vibrate?.(8)
	wasSnapped = on
}

/** Where each arrow shifts to. */
const NUDGE: Record<string, [number, number] | undefined> = {
	ArrowLeft: [-1, 0],
	ArrowRight: [1, 0],
	ArrowUp: [0, -1],
	ArrowDown: [0, 1],
}

/**
 * The grid's tolerance is also of the screen and smaller than the object one: the
 * points stand close together, and with a large one everything becomes magnetic.
 */
const GRID_PX = 4

/**
 * Snapping to the grid: off by default and remembered between launches.
 *
 * Off because a diagram arrives from the automatic layout, where the coordinates
 * are not multiples of the step: a grid on by default would shift every node on
 * the very first touch.
 */
let snapGrid = prefs.on('grid')

/** The grid for snapping — or null when we are not pulling to it. */
const gridNow = () => (snapGrid ? { step: GRID, tol: GRID_PX / view.cam.z } : null)

/**
 * Puts a card into a cell and restores the order inside it by height, so that the
 * neighbours do not jump about relative to where it was let go.
 */
function dropCard(b: Block, node: Node, lane: number, col: number, wy: number) {
	const isSwimlane = b.board === 'swimlane'
	mutate(() => {
		node.lane = lane
		// In lanes a column is a layer of the graph, assigned by the layout: moving a
		// step to another lane changes the performer, not the place in the flow.
		if (!isSwimlane) node.col = col
		const peers = b.nodes.filter((n) => n !== node && n.lane === lane && n.col === (isSwimlane ? n.col : col))
		const before = cardSlot(peers, wy)
		const rest = b.nodes.filter((n) => n !== node)
		const at = rest.indexOf(peers[before] ?? peers[peers.length - 1] ?? node)
		rest.splice(at < 0 ? rest.length : at + (before >= peers.length ? 1 : 0), 0, node)
		b.nodes = rest
	})
}

/**
 * Where a dragged map node will stand.
 *
 * The rule is taken from Whimsical: a node's top and bottom thirds mean "become a
 * sibling before/after", the middle — "become a child". A root cannot have a
 * sibling, so over it any zone reads as "a child".
 */
function computeDrop(dragged: Node, wx: number, wy: number): Drop | null {
	const b = blockOf(dragged)
	if (!b || b.kind !== 'mindmap') return null
	const banned = subtreeUids(dragged)
	// One's own subtree does not go among the candidates: a node cannot be made a
	// child of its own child.
	const cands = view.visibleNodes().filter((n) => !banned.has(n.uid) && b.nodes.includes(n))
	const i = dropTarget({ x: wx, y: wy }, cands.map(rectOf), DROP_PX / view.cam.z)
	const n = cands[i]
	if (!n) return null

	return { target: n, mode: dropMode({ y: n.y, h: n.h, hasParent: !!n.parent }, wy) }
}

function showDrop(d: Drop | null, prev: Drop | null) {
	if (prev) view.elementOf(prev.target.uid)?.classList.remove('droptarget')
	if (!d) {
		view.setDropLine(null)
		return
	}
	if (d.mode === 'child') {
		view.elementOf(d.target.uid)?.classList.add('droptarget')
		view.setDropLine(null)
	} else {
		view.setDropLine({
			x: d.target.x,
			y: d.mode === 'before' ? d.target.y - 5 : d.target.y + d.target.h + 2,
			w: d.target.w,
		})
	}
}

function applyDrop(dragged: Node, d: Drop) {
	const b = blockOf(dragged)
	if (!b || !dragged.parent) return
	mutate(() => {
		const from = dragged.parent!
		from.children.splice(from.children.indexOf(dragged), 1)
		if (d.mode === 'child') {
			d.target.children.push(dragged)
			dragged.parent = d.target
			d.target.collapsed = false
		} else {
			const p = d.target.parent!
			const i = p.children.indexOf(d.target) + (d.mode === 'after' ? 1 : 0)
			p.children.splice(i, 0, dragged)
			dragged.parent = p
		}
		rebuildTree(b)
	})
}

function capture(id: number) {
	try {
		canvas.setPointerCapture(id)
	} catch {
		/* the capture is not required: without it the gesture would not survive the cursor leaving */
	}
}

/**
 * Releasing must be harmless too. `?.` does not save us here: the method is always
 * there, but it throws if there was no capture — and then the exception would break
 * off the gesture's end, that is the very edit the gesture was started for.
 */
function release(id: number) {
	try {
		canvas.releasePointerCapture(id)
	} catch {
		/* there was no capture — nothing to release */
	}
}

// ───────────────────────────── touches ───────────────────────────────────────

/*
 * A finger has neither a wheel, nor Shift, nor a double click, so three gestures
 * stand in for what a touch screen does not have: a pinch — zoom, a long press —
 * Shift, a double tap — editing the text. Everything else (selection, dragging,
 * edges) the pointer does already: the browser sends the same events for a finger.
 */

/** The fingers lying on the canvas. A mouse does not get here: it has one pointer. */
const fingers = new Map<number, Pt>()
/** A pinch: two fingers that together lead the scale and the pan. */
let pinching: { a: number; b: number; prev: [Pt, Pt] } | null = null
let pressTimer = 0
/** Where the finger awaiting a long press lies; it moved — the wait is off. */
let pressAt: Pt | null = null
let lastTap: { t: number; x: number; y: number; id: string } | null = null
/** When a double tap opened editing itself: damps dblclick if the browser synthesised it. */
let tapEditAt = 0

const ptOf = (e: PointerEvent): Pt => ({ x: e.clientX, y: e.clientY })

/**
 * The small buttons on the canvas: the "plus" on a node's edge, an edge's bend
 * point, a message's grip. All three are circles a dozen and a half pixels wide,
 * and a finger wanders on them; their drag threshold is wider than the usual one.
 */
const BUTTON_DRAG = new Set(['maybeLink', 'maybeBend', 'maybeMsg'])

/**
 * What a sheet is dragged by: four corners and four brims. The order is the
 * handles' order in the view.
 */
const STICKY_GRIPS: StickyGrip[] = ['tl', 'tr', 'br', 'bl', 't', 'r', 'b', 'l']

/** The press went past the threshold — so this is a drag already, not a click. */
const moved = (e: PointerEvent, d: { sx: number; sy: number; kind: string }) =>
	past({ x: d.sx, y: d.sy }, ptOf(e), dragSlop(e.pointerType === 'touch', BUTTON_DRAG.has(d.kind)))

/**
 * A gesture that has not yet changed anything in the document can be dropped
 * halfway: a finger that landed second asks for a pinch, not for dragging a node.
 * A started edit (a drag, a stretch, a frame) cannot be: it changes the model already.
 */
function dropPendingDrag(): boolean {
	if (!drag) return true
	if (drag.kind === 'pan') canvas.classList.remove('panning')
	else if (
		drag.kind !== 'maybe' &&
		drag.kind !== 'maybeLink' &&
		drag.kind !== 'maybeMsg' &&
		drag.kind !== 'maybeBend' &&
		drag.kind !== 'maybeBlock'
	)
		return false
	drag = null
	return true
}

/** A finger is lifted: the pinch falls apart, the remaining one leads the pan on. */
function untrackTouch(e: PointerEvent) {
	fingers.delete(e.pointerId)
	clearTimeout(pressTimer)
	pressAt = null
	if (!pinching || (fingers.has(pinching.a) && fingers.has(pinching.b))) return
	pinching = null
	const rest = [...fingers.entries()][0]
	if (!rest) return
	// The canvas must not freeze under the second finger while it is still on the
	// screen. `moved` is large at once: this is a pinch's tail rather than a tap on
	// the background, and there is no need to drop the selection when it lifts.
	drag = { kind: 'pan', id: rest[0], x: rest[1].x, y: rest[1].y, moved: 99 }
	canvas.classList.add('panning')
}

/**
 * The press listener for fingers. It stands BEFORE the main one, and that matters
 * twice: a pinch manages to take the event for itself, and a long press to remember
 * the selection before an ordinary tap replaces it.
 */
canvas.addEventListener('pointerdown', (e) => {
	if (e.pointerType !== 'touch') return
	fingers.set(e.pointerId, ptOf(e))
	clearTimeout(pressTimer)
	pressAt = null

	if (fingers.size > 1) {
		// A second finger starts a pinch — the main listener does not get the event,
		// otherwise it would at once rewrite the gesture as a pan.
		if (fingers.size === 2 && dropPendingDrag()) {
			const [a, b] = [...fingers.keys()] as [number, number]
			pinching = { a, b, prev: [{ ...fingers.get(a)! }, { ...fingers.get(b)! }] }
		}
		e.stopImmediatePropagation()
		return
	}

	const t = e.target as HTMLElement
	const nodeEl = t.closest('.mm-node') as HTMLElement | null
	const edgeHit = t.closest('.mm-edge-hit') as SVGPathElement | null
	const id = nodeEl?.dataset.id ?? (edgeHit?.dataset.edge ? `e:${edgeHit.dataset.edge}` : '')
	const now = Date.now()
	const at = ptOf(e)

	// A double tap is editing the text. A single one cannot start it: it selects, and
	// the selection is needed on its own.
	const twice =
		lastTap && lastTap.id === id && now - lastTap.t < DOUBLE_TAP_MS && near(at, lastTap, TOUCH_SLOP * 2)
	if (twice && id) {
		lastTap = null
		drag = null
		tapEditAt = now
		e.stopImmediatePropagation()
		if (id.startsWith('e:')) {
			const edge = edgeById(id.slice(2))
			if (edge) {
				selectEdge(edge)
				startEdgeEdit(edge)
			}
		} else {
			const n = nodeById(id)
			if (n) {
				select(n)
				startEdit(n, true)
			}
		}
		return
	}
	lastTap = { t: now, x: at.x, y: at.y, id }

	// A long press stands in for Shift: on a node — add to the selection, on the
	// background — a frame. The timer looks at the gesture the main listener starts next.
	pressAt = at
	const was = [...selection]
	pressTimer = window.setTimeout(() => {
		pressAt = null
		if (!drag || drag.id !== e.pointerId) return
		if (drag.kind === 'maybe') {
			const n = drag.node
			selectMany(was.includes(n) ? was.filter((m) => m !== n) : [...was, n])
			// We do not break the gesture off: a finger can drag without lifting — and will
			// drag the whole group. Let go, and just the added node remains.
		} else if (drag.kind === 'pan' && drag.moved < TOUCH_SLOP) {
			canvas.classList.remove('panning')
			drag = { kind: 'marquee', id: e.pointerId, sx: at.x, sy: at.y, add: was }
		}
	}, LONG_PRESS_MS)
})

/*
 * Hovering over a sheet's "plus" shows the future neighbour, leaving removes it.
 *
 * Only with a mouse: a finger has no hovering, and showing the preview on a touch
 * would mean flashing a sheet an instant before the real one appears. During a
 * gesture — also no: something is being dragged there already. Nor while the
 * connector is armed: the handles of the object just taken as the first end lie
 * right under the cursor, and a sheet offered there would argue with the line
 * being aimed.
 */
canvas.addEventListener('pointerover', (e) => {
	const t = e.target as HTMLElement
	if (drag || linking || e.pointerType === 'touch' || !t.classList?.contains('mm-handle')) return
	showNextSheet(t.dataset.side ?? 'r')
})

/*
 * While the text is being typed the layout follows it — otherwise the node is one
 * size on the screen and another in the model.
 *
 * A node with text grows right in the DOM: a sheet pushes down, a map's node
 * spreads sideways. Everything else is counted from the model — the size handles,
 * the brim strips, the "plus" handles, the neighbour's place — and the model knows
 * nothing until the edit is over. Measured on a 240 × 240 sheet: fourteen lines
 * stretched the paper to 497 world pixels while the bottom handles stayed at 240 —
 * a lag of 82 screen pixels at a zoom of 2, and it shows at once.
 *
 * The recount here is exactly the one the edit ends with, only without the
 * animation: the exit from the edit will show nothing new, which means there will
 * be no jump on the way out either. The type-size pick becomes live along the way —
 * text that outgrows the box gets smaller as it is typed, not after.
 *
 * One frame for all the presses: `input` comes for every letter, and the recount
 * is the single place that forces a style recalculation, so calling it per letter
 * would mean measuring the whole document twenty times a second.
 */
let editFrame = 0

canvas.addEventListener('input', (e) => {
	if (!editing || !editing.el.contains(e.target as HTMLElement) || editFrame) return
	editFrame = requestAnimationFrame(() => {
		editFrame = 0
		// The edit may have ended while the frame waited: the recount after it is done.
		if (!editing) return
		view.relayout(false)
		syncTextFromEdit()
	})
})

canvas.addEventListener('pointerout', (e) => {
	if ((e.target as HTMLElement).classList?.contains('mm-handle')) hideNextSheet()
})

/*
 * The armed connector takes the press before anybody else, and it has to be a
 * listener of its own, in the capture phase.
 *
 * A whole diagram is pointed at by its caption, and the captions' layer stops a
 * press of its own accord: a click on a heading opens the block's menu, and the
 * canvas must not read the same press as a pan. Capture runs before that stop and
 * before the canvas's own handler, so one listener here sees a press on a
 * heading, on a node and on emptiness alike — which is exactly the three answers
 * the connector has.
 *
 * Taken, it goes no further: a node pressed as a link's end must not also be
 * selected and begin a drag.
 */
canvas.addEventListener(
	'pointerdown',
	(e) => {
		if (linkPress(e)) e.stopPropagation()
	},
	true
)

canvas.addEventListener('pointerdown', (e) => {
	// In the presentation the canvas neither selects nor pans but turns the pages:
	// the right half forward, the left back. Otherwise the presentation cannot be
	// paged from a phone — there are no keys there.
	if (slide !== null) {
		e.preventDefault()
		showSlide(slide + (e.clientX > window.innerWidth / 2 ? 1 : -1))
		return
	}

	// The sheet from the rail was waiting only for a place — and the press is that
	// place. The first button puts it down, any other cancels: the right one opens
	// its own menu, and a sheet laid down from under it would be a surprise.
	if (aiming) {
		stopAiming()
		if (e.button === 0) {
			e.preventDefault()
			putSticky({ x: e.clientX, y: e.clientY })
			return
		}
	}

	const t = e.target as HTMLElement
	const nodeEl = t.closest('.mm-node') as HTMLElement | null

	// A press outside what is being edited commits the edit; inside — no. Otherwise a
	// finger could not place the caret in the text: a tap on it would close it.
	if (editing && !editing.el.contains(t)) endEdit(true)

	// 1. a point on a node's edge: a click creates a child — by a sheet, a sheet like
	// it alongside — a drag draws an edge, and only in a diagram
	if (t.classList.contains('mm-handle') && selected) {
		// The preview has done its work: the real sheet is about to appear.
		hideNextSheet()
		drag = {
			kind: 'maybeLink',
			id: e.pointerId,
			from: selected,
			side: t.dataset.side ?? 'r',
			sx: e.clientX,
			sy: e.clientY,
		}
		capture(e.pointerId)
		e.preventDefault()
		return
	}

	// 1.1. a grip of the selected sheet: the size is changed by it. A corner leads
	// two sides, a brim one. The handle has no drag threshold: the button is a size
	// handle or nothing, and a click on it without movement changes nothing — the
	// size will come out as it was.
	if (t.classList.contains('mm-grip') && selected) {
		const b = blockOf(selected)
		const grip = STICKY_GRIPS.find((c) => c === t.dataset.grip)
		if (b?.kind === 'sticky' && grip) {
			drag = {
				kind: 'size',
				id: e.pointerId,
				block: b,
				grip,
				from: {
					x: Math.round(b.bounds.x),
					y: Math.round(b.bounds.y),
					w: Math.round(b.bounds.w),
					h: Math.round(b.bounds.h),
				},
			}
			capture(e.pointerId)
			e.preventDefault()
			return
		}
	}

	// 1.2. a bend point of the selected line: it is dragged itself or a new one
	// started. A link bends by the same points as an edge — one gesture, because for
	// the eye they are one line.
	if (t.classList.contains('mm-bend') && (selectedEdge || selectedLink)) {
		drag = {
			kind: 'maybeBend',
			id: e.pointerId,
			line: (selectedEdge ?? selectedLink)!,
			at: Number(t.dataset.i),
			add: t.dataset.mid === '1',
			sx: e.clientX,
			sy: e.clientY,
		}
		capture(e.pointerId)
		e.preventDefault()
		e.stopPropagation()
		return
	}

	// 1.4. the fold circle — we fold the branch and do not touch the selection:
	// `toggleCollapse` works on the node it is given, and more often it is someone
	// else's branch that is folded — the one in the way of looking at one's own.
	if (t.classList.contains('mm-fold') && nodeEl) {
		const n = nodeById(nodeEl.dataset.id!)
		if (n) toggleCollapse(n)
		e.stopPropagation()
		return
	}

	// 1.5. the tick — we select the node and toggle it
	if (t.classList.contains('mm-box') && nodeEl) {
		const n = nodeById(nodeEl.dataset.id!)
		if (n) {
			// The selection goes BEFORE the toggling, and that is not decoration:
			// `toggleCheck` applies to the whole selection, so without it a click on
			// the tick of an unselected node changed the ticks of the selected ones —
			// you pressed one, another changed.
			//
			// The selection of an already selected node we do not touch: group
			// toggling stays — select several and press any one.
			if (!selection.includes(n)) select(n)
			toggleCheck(n)
		}
		e.stopPropagation()
		return
	}

	// 2. a node — we select it and remember it as a candidate for dragging
	if (nodeEl && !nodeEl.hasAttribute('contenteditable')) {
		const n = nodeById(nodeEl.dataset.id!)
		// Shift adds to the selection or removes from it; an ordinary click on an
		// already selected node does not drop the selection — otherwise a group drag
		// would be impossible: the press itself would destroy it.
		if (e.shiftKey) select(n, true)
		else if (!n || !selection.includes(n)) select(n)
		if (n) {
			drag = { kind: 'maybe', id: e.pointerId, node: n, sx: e.clientX, sy: e.clientY }
			capture(e.pointerId)
		}
		e.stopPropagation()
		return
	}
	if (nodeEl) return

	// 3. an edge — we select it (caught by the wide transparent copy)
	const hit = t.closest('.mm-edge-hit') as SVGPathElement | null
	if (hit?.dataset.edge) {
		const line = lineById(hit.dataset.edge)
		selectEdge(line)
		// The order of the messages is the diagram's content, so they can be
		// reordered; in diagrams the vertical means nothing, and there is no reason
		// to drag an edge.
		if (line && !isLink(line) && blockOfEdge(line)?.kind === 'sequence') {
			drag = { kind: 'maybeMsg', id: e.pointerId, edge: line, sx: e.clientX, sy: e.clientY }
			capture(e.pointerId)
		}
		return
	}

	if (t.closest('.mm-label')) return

	// 4. the background: with Shift — the selection frame, otherwise the pan
	if (e.shiftKey) {
		drag = { kind: 'marquee', id: e.pointerId, sx: e.clientX, sy: e.clientY, add: [...selection] }
		capture(e.pointerId)
		return
	}
	drag = { kind: 'pan', id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 }
	canvas.classList.add('panning')
	capture(e.pointerId)
})

/**
 * Where the cursor last was over the canvas, in screen coordinates.
 *
 * A key puts a sheet under the cursor, and mouse events do not reach it: the
 * browser does not let one ask "where is the mouse now", so one has to remember it
 * oneself. Screen rather than world: between the mouse's movement and the key press
 * the camera could have been wheeled away, and the world point is no longer there.
 */
let cursor: { x: number; y: number } | null = null

/*
 * Scrolling at the edge: while something is dragged, the canvas moves by itself.
 *
 * The rule and the numbers are in edge.ts, here only the frames. A frame does two things:
 * shifts the camera and repeats the same pointer movement with its latest
 * position. Repeats rather than duplicates: the pointer stands still, but the world
 * under it has moved, and the node must travel together with the world — with all
 * the snapping, the guides and the target highlighting already written in the
 * handler below. A second piece of code moving the node would diverge from them at once.
 *
 * The pan is not in this list: with it the canvas follows the pointer anyway.
 * Nor is the selection frame, and that is a limitation rather than an oversight:
 * its start lives in screen coordinates, so scrolling would not grow the frame but
 * carry it over the diagram whole.
 */
const EDGE_DRAG = new Set(['move', 'block', 'card', 'reorder', 'link', 'msg', 'bend', 'bar', 'barResize'])

let edge: {
	x: number
	y: number
	alt: boolean
	id: number
	type: string
	pull: { x: number; y: number }
	/** When the pointer entered the band at the edge, and when the last frame was. */
	since: number
	prev: number
	raf: number
} | null = null

/** The canvas in window coordinates: the band at the edge is counted from it. */
function hostBox() {
	const r = canvas.getBoundingClientRect()
	return { x: r.left, y: r.top, w: r.width, h: r.height }
}

function edgeStop() {
	if (edge) cancelAnimationFrame(edge.raf)
	edge = null
}

function edgeWatch(e: PointerEvent) {
	if (!drag || !EDGE_DRAG.has(drag.kind)) return edgeStop()
	// The band is widened by a finger rather than by the device: on a tablet with a
	// mouse the edge stays narrow, because a mouse hits it.
	const pull = edgePull({ x: e.clientX, y: e.clientY }, hostBox(), e.pointerType === 'touch')
	if (!pull.x && !pull.y) return edgeStop()
	const at = { x: e.clientX, y: e.clientY, alt: e.altKey, id: e.pointerId, type: e.pointerType, pull }
	// The delay's clock runs from the first frame at the edge: left and back — anew.
	if (edge) Object.assign(edge, at)
	else {
		const now = performance.now()
		edge = { ...at, since: now, prev: now, raf: requestAnimationFrame(edgeFrame) }
	}
}

function edgeFrame(now: number) {
	const d = edge
	if (!d) return
	if (!drag || !EDGE_DRAG.has(drag.kind)) return edgeStop()
	const s = edgeStep(d.pull, now - d.since, now - d.prev, hostBox())
	d.prev = now
	d.raf = requestAnimationFrame(edgeFrame)
	if (!s.dx && !s.dy) return
	view.panBy(s.dx, s.dy)
	canvas.dispatchEvent(
		new PointerEvent('pointermove', {
			pointerId: d.id,
			pointerType: d.type,
			clientX: d.x,
			clientY: d.y,
			altKey: d.alt,
		})
	)
}

canvas.addEventListener('pointermove', (e) => {
	cursor = { x: e.clientX, y: e.clientY }
	// The sheet picked on the rail rides along with the cursor — and is shown in the
	// very place it will appear in: one `stickySpotAt` gives the place to both.
	if (aiming) view.setSheet(STICKY_DEFAULT, stickySpotAt(cursor), STICKY_NEW)
	// The armed connector has one end on an object and the other on the cursor.
	if (linkFrom) linkAim(cursor)
	if (e.pointerType === 'touch') {
		const p = fingers.get(e.pointerId)
		if (p) {
			p.x = e.clientX
			p.y = e.clientY
		}
		// It moved — so this is not a long press but a drag.
		if (pressAt && !near(p ?? pressAt, pressAt, TOUCH_SLOP)) {
			clearTimeout(pressTimer)
			pressAt = null
		}
		if (pinching) {
			const a = fingers.get(pinching.a)
			const b = fingers.get(pinching.b)
			if (a && b) {
				const step = pinchStep(pinching.prev, [a, b])
				// First the pan, then the scale around the new middle: that way the point
				// between the fingers stays at the same place of the diagram.
				view.panBy(step.dx, step.dy)
				view.zoomAt(step.cx, step.cy, step.zoom)
				pinching.prev = [{ ...a }, { ...b }]
			}
			return
		}
	}
	if (!drag || e.pointerId !== drag.id) return
	edgeWatch(e)

	if (drag.kind === 'maybeLink') {
		if (!moved(e, drag)) return
		// A drag from a handle draws a line from any object: inside one diagram it is
		// that diagram's own edge, between any two objects — a link on the canvas.
		// Which of the two it is, is decided where it is dropped, not where it began.
		drag = { kind: 'link', id: drag.id, from: drag.from, over: null, onTitle: null }
	}

	if (drag.kind === 'maybeMsg') {
		if (!moved(e, drag)) return
		canvas.classList.add('dragging-node')
		view.markEdgeDragging(drag.edge.uid, true)
		drag = { kind: 'msg', id: drag.id, edge: drag.edge, slot: -1 }
	}

	if (drag.kind === 'msg') {
		const b = blockOfEdge(drag.edge)!
		const w = view.screenToWorld(e.clientX, e.clientY)
		drag.slot = sequenceSlotAt(b, w.y)
		const span = sequenceSpan(b)
		view.setDropLine({ x: span.x, y: sequenceSlotY(b, drag.slot), w: span.w })
		return
	}

	if (drag.kind === 'maybeBend') {
		if (!moved(e, drag)) return
		const line = drag.line
		const w = view.screenToWorld(e.clientX, e.clientY)
		let near: Rect[]
		if (isLink(line)) {
			history.push(doc, `bend:${line.uid}`)
			// A link has no automatic route to take over: what `linkGeom` draws is the
			// hand itself, so the route is copied rather than computed anew.
			line.hand = (line.hand ?? []).map((p) => ({ ...p }))
			if (drag.add) line.hand.splice(drag.at, 0, { x: w.x, y: w.y })
			// A link's ends are two boxes anywhere on the canvas, and they are what the
			// point is levelled against: inside which block they lie is no business of
			// a line that was laid across the blocks in the first place.
			near = [endRect(line.a), endRect(line.b)].filter((r): r is Rect => !!r)
		} else {
			const b = blockOfEdge(line)
			if (!b) {
				drag = null
				return
			}
			history.push(doc, `bend:${line.uid}`)
			// A route by hand means a manual layout: otherwise the very first recompute of
			// the layers would lay the edge anew, and the point would not go anywhere — it
			// would simply stop meaning anything. The same switch as for dragging a node.
			toManual(b)
			// The current route becomes manual whole: in an automatic diagram the edge
			// could skirt the layers, and zeroing that detour for the sake of one new
			// point would mean breaking the line for nothing.
			line.hand = line.bend.map((p) => ({ ...p }))
			if (drag.add) line.hand.splice(drag.at, 0, { x: w.x, y: w.y })
			// There is something to snap to: the point stands by the nodes' edges and
			// centres and by the grid — a rectangle's six lines work for a point too.
			near = b.nodes.filter((m) => !m.dummy).map((m) => ({ x: m.x, y: m.y, w: m.w, h: m.h }))
		}
		canvas.classList.add('dragging-node')
		drag = { kind: 'bend', id: drag.id, line, at: drag.at, near }
	}

	if (drag.kind === 'bend') {
		const w = view.screenToWorld(e.clientX, e.clientY)
		const point = { x: w.x, y: w.y, w: 0, h: 0 }
		const s = e.altKey ? { dx: 0, dy: 0, guides: [] } : snap(point, drag.near, SNAP_PX / view.cam.z, gridNow())
		view.setGuides(s.guides)
		buzz(s.dx !== 0 || s.dy !== 0)
		const hand = drag.line.hand
		if (hand?.[drag.at]) hand[drag.at] = { x: point.x + s.dx, y: point.y + s.dy }
		view.relayout(false, false)
		refreshCtx()
		return
	}

	// The heading is held and the hand has moved: the block goes whole. From here on
	// the gesture is a drag and nothing else, so the pointer is captured — until here
	// the press was still a click waiting for the block's menu.
	if (drag.kind === 'maybeBlock') {
		if (!moved(e, drag)) return
		const b = drag.block
		history.push(doc, `block:${doc.blocks.indexOf(b)}`)
		const w0 = view.screenToWorld(drag.sx, drag.sy)
		capture(drag.id)
		canvas.classList.add('dragging-node')
		drag = {
			kind: 'block',
			id: drag.id,
			block: b,
			// By the point of the press rather than by the corner: otherwise the block
			// would jump under the cursor on the very first frame.
			gx: w0.x - b.bounds.x,
			gy: w0.y - b.bounds.y,
			near: drawnBlocks()
				.filter((o) => o !== b)
				.map((o) => ({ ...o.bounds })),
		}
	}

	// The threshold: until the finger goes further than a few pixels, this is a click.
	if (drag.kind === 'maybe') {
		if (!moved(e, drag)) return
		const n = drag.node
		const b = blockOf(n)
		// The count is taken from the point of the PRESS rather than from the first
		// movement: otherwise the shift loses a threshold of several pixels, and with
		// one movement event it comes out exactly zero.
		const w0 = view.screenToWorld(drag.sx, drag.sy)
		// What exactly begins is decided by `drag.ts` by the block's kind and the grip.
		const grab = b
			? grabKind({
					kind: b.kind,
					swimlane: b.board === 'swimlane',
					hasParent: !!n.parent,
					atRightEdge: w0.x > n.ax + n.aw - resizeEdge() / view.cam.z,
				})
			: null
		if (!b || !grab) {
			drag = null
			return
		}
		canvas.classList.add('dragging-node')
		markDragging(view.elementOf(n.uid))

		if (grab === 'block') {
			history.push(doc, `block:${n.uid}`)
			drag = {
				kind: 'block',
				id: drag.id,
				block: b,
				// The grip is by the point of the press rather than by the corner: otherwise
				// the block would jump under the cursor on the very first frame.
				gx: w0.x - b.bounds.x,
				gy: w0.y - b.bounds.y,
				// There is something to snap to: the other blocks' edges. Blocks are put
				// in a row, and levelling them by eye is extra work.
				near: drawnBlocks().filter((o) => o !== b).map((o) => ({ ...o.bounds })),
			}
		} else if (grab === 'card') {
			drag = { kind: 'card', id: drag.id, node: n, cell: null }
		} else if (grab === 'barResize') {
			history.push(doc, `bar:${n.uid}`)
			drag = { kind: 'barResize', id: drag.id, node: n, x0: w0.x, end: n.ganttEnd! }
		} else if (grab === 'bar') {
			history.push(doc, `bar:${n.uid}`)
			const peers = selection.filter((m) => m !== n && blockOf(m) === b && m.ganttStart !== undefined)
			drag = {
				kind: 'bar',
				id: drag.id,
				node: n,
				x0: w0.x,
				start: n.ganttStart!,
				end: n.ganttEnd!,
				group: peers.map((m) => ({ n: m, s: m.ganttStart!, e: m.ganttEnd! })),
			}
		} else if (grab === 'reorder') {
			drag = { kind: 'reorder', id: drag.id, node: n, banned: subtreeUids(n), drop: null }
		} else {
			const w = view.screenToWorld(e.clientX, e.clientY)
			history.push(doc, `move:${n.uid}`)
			// The first drag puts the whole diagram onto the manual layout: mixing the
			// algorithm and nodes placed by hand is a sure way to get an unpredictable
			// result. For a diagram that is manual already this is not in vain either —
			// see `toManual`.
			toManual(b)
			// The rest of the selected travel by the same offset, keeping their relative
			// places: otherwise a group drag would collapse them into a point.
			const peers = selection.filter((m) => m !== n && blockOf(m) === b)
			drag = {
				kind: 'move',
				id: drag.id,
				node: n,
				gx: w.x - n.x,
				gy: w.y - n.y,
				group: peers.map((m) => ({ n: m, dx: m.x - n.x, dy: m.y - n.y })),
				// A snapshot of the neighbours at the gesture's start: they stand still, and
				// there is no reason to rebuild the list on every mouse movement.
				near: b.nodes
					.filter((m) => !m.dummy && m !== n && !peers.includes(m))
					.map((m) => ({ x: m.x, y: m.y, w: m.w, h: m.h })),
			}
		}
	}

	if (drag.kind === 'size') {
		const b = drag.block
		const w = view.screenToWorld(e.clientX, e.clientY)
		// The grid holds the size too: a corner stands on the same points the sheet
		// walks by, and a sheet put on the grid stays on it after a stretch.
		// ⌥ removes it entirely — as on a drag, and for exactly the same reason.
		const g = e.altKey ? null : gridNow()
		const to = g ? { x: Math.round(w.x / g.step) * g.step, y: Math.round(w.y / g.step) * g.step } : w
		const box = sizeByGrip(drag.from, drag.grip, to, {
			wMin: STICKY_W.min,
			wMax: STICKY_W.max,
			hMin: STICKY_H.min,
			hMax: b.picture ? STICKY_H.picture : b.embed ? STICKY_H.embed : STICKY_H.max,
		})
		b.at = { x: box.x, y: box.y }
		b.width = box.w
		b.height = box.h
		// With a measurement, unlike a drag: the size has just changed, and it is
		// the measurement that picks the size for the new box.
		view.relayout(false)
		refreshCtx()
		return
	}

	if (drag.kind === 'block') {
		const w = view.screenToWorld(e.clientX, e.clientY)
		const b = drag.block
		const want = { x: w.x - drag.gx, y: w.y - drag.gy, w: b.bounds.w, h: b.bounds.h }
		const s = e.altKey ? { dx: 0, dy: 0, guides: [] } : snap(want, drag.near, SNAP_PX / view.cam.z, gridNow())
		view.setGuides(s.guides)
		buzz(s.dx !== 0 || s.dy !== 0)
		b.at = { x: Math.round(want.x + s.dx), y: Math.round(want.y + s.dy) }
		view.relayout(false, false)
		refreshCtx()
		return
	}

	if (drag.kind === 'marquee') {
		const r = marquee({ x: drag.sx, y: drag.sy }, { x: e.clientX, y: e.clientY })
		const host = canvas.getBoundingClientRect()
		view.setMarquee({ x: r.x - host.left, y: r.y - host.top, w: r.w, h: r.h })
		const a = view.screenToWorld(r.x, r.y)
		const b2 = view.screenToWorld(r.x + r.w, r.y + r.h)
		const hit = view.nodesInRect({ x: a.x, y: a.y, w: b2.x - a.x, h: b2.y - a.y })
		selectMany([...drag.add.filter((n) => !hit.includes(n)), ...hit])
		return
	}

	if (drag.kind === 'card') {
		const b = blockOf(drag.node)!
		const w = view.screenToWorld(e.clientX, e.clientY)
		view.setGhost(drag.node, w.x - drag.node.aw / 2, w.y - drag.node.ah / 2)
		const c = cellAt(b.cells ?? [], w.x, w.y)
		drag.cell = c ? { lane: c.lane, col: c.col } : null
		view.setCellBox(c)
		return
	}

	if (drag.kind === 'bar' || drag.kind === 'barResize') {
		const b = blockOf(drag.node)!
		const w = view.screenToWorld(e.clientX, e.clientY)
		const days = barDays(drag.x0, w.x, b.pxDay ?? 1)
		if (drag.kind === 'bar') {
			drag.node.ganttStart = drag.start + days * DAY
			drag.node.ganttEnd = drag.end + days * DAY
			for (const g of drag.group) {
				g.n.ganttStart = g.s + days * DAY
				g.n.ganttEnd = g.e + days * DAY
			}
		} else {
			drag.node.ganttEnd = barEnd(drag.node.ganttStart!, drag.end, days, DAY)
		}
		view.relayout(false, false)
		refreshCtx()
		return
	}

	if (drag.kind === 'reorder') {
		const w = view.screenToWorld(e.clientX, e.clientY)
		view.setGhost(drag.node, w.x - drag.node.aw / 2, w.y - drag.node.ah / 2)
		const next = computeDrop(drag.node, w.x, w.y)
		if (next?.target !== drag.drop?.target || next?.mode !== drag.drop?.mode) {
			showDrop(next, drag.drop)
			drag.drop = next
		}
		// A stump of an edge from the future parent — one sees where the node will connect.
		const parent = next ? (next.mode === 'child' ? next.target : next.target.parent) : null
		view.setStub(parent, parent ? parent.side : null)
		return
	}

	if (drag.kind === 'move') {
		const w = view.screenToWorld(e.clientX, e.clientY)
		const n = drag.node
		// The snapping is computed from the place the node would land in without it,
		// and only then moves it: otherwise the correction would pile up frame by frame.
		const moving = { x: w.x - drag.gx, y: w.y - drag.gy, w: n.w, h: n.h }
		// ⌥ removes the snapping entirely for the gesture — both object and grid.
		// Without such a cancellation a node could not be put slightly off the even,
		// and that is exactly what one goes into a diagram by hand for.
		const s = e.altKey
			? { dx: 0, dy: 0, guides: [] }
			: snap(moving, drag.near, SNAP_PX / view.cam.z, gridNow())
		view.setGuides(s.guides)
		buzz(s.dx !== 0 || s.dy !== 0)
		drag.node.mx = moving.x + s.dx
		drag.node.my = moving.y + s.dy
		for (const g of drag.group) {
			g.n.mx = drag.node.mx + g.dx
			g.n.my = drag.node.my + g.dy
		}
		// Without a second measurement: the sizes do not change on a drag.
		view.relayout(false, false)
		refreshCtx()
		return
	}

	if (drag.kind === 'pan') {
		const dx = e.clientX - drag.x
		const dy = e.clientY - drag.y
		drag.moved += Math.abs(dx) + Math.abs(dy)
		drag.x = e.clientX
		drag.y = e.clientY
		view.panBy(dx, dy)
		return
	}

	const p = view.screenToWorld(e.clientX, e.clientY)
	view.setPreview(drag.from, p)
	const overId = view.nodeAt(e.clientX, e.clientY)
	if (overId !== drag.over) {
		if (drag.over) view.elementOf(drag.over)?.classList.remove('droptarget')
		drag.over = overId && overId !== drag.from.uid ? overId : null
		if (drag.over) view.elementOf(drag.over)?.classList.add('droptarget')
	}
	// A whole diagram is an end too, and it is pointed at by its caption: that is the
	// only part of a block which is the block itself rather than something in it.
	const title = drag.over ? null : view.blockTitleAt(e.clientX, e.clientY)
	if (title !== drag.onTitle) {
		if (drag.onTitle !== null) view.titleOf(drag.onTitle)?.classList.remove('droptarget')
		drag.onTitle = title
		if (title !== null) view.titleOf(title)?.classList.add('droptarget')
	}
})

/**
 * The tail of a gesture that edited the document directly, bypassing `mutate`:
 * dragging a node, a Gantt bar, a bend point.
 *
 * The main thing here is `touch`. Without it the manual layout lived only in
 * memory: a node was dragged, `%% pos` was written into the text, and the text
 * never went to the library — a reload returned the diagram to the automatic one.
 * The other edits go through `mutate`, and they had the writing from the start.
 */
function afterDrag() {
	assignUids(doc.blocks)
	view.relayout(true)
	syncTextFromDoc()
	updateStats()
	touch()
}

/**
 * A click on a node opens an edit.
 *
 * It used to be this way: a click selects, an edit is opened by a double click. On
 * a node where a word has to be fixed a person clicks — and nothing happens, and
 * about the second click one has to know. Now a press that went nowhere means "I am
 * editing this text": telling it from a drag can be done exactly, because a drag
 * only begins past the drag threshold, and a click that did not move is
 * unmistakable.
 *
 * Three cases do not open an edit, and each of them means something else.
 *
 * With Shift or ⌘ one presses in order to build up a selection. When several are
 * selected, a click on one of them is about the selection too: they are edited one
 * at a time; the long press of a finger, by which one adds to the selection, falls
 * under the same rule. And touch in general: there an edit costs something — it
 * pushes the keyboard out over half the screen, and a tap by which a node is merely
 * selected in order to press a panel button would push it out every time. There an
 * edit is still opened by a double tap, whose cost and intent match.
 *
 * The caret is placed where it was poked — otherwise "clicked on a word" would mean
 * "caret at the end of the line", and one would still have to walk to the word with
 * the arrows.
 */
function clickEdit(n: Node, e: PointerEvent) {
	if (e.pointerType === 'touch') return
	if (e.shiftKey || e.metaKey || e.ctrlKey) return
	if (editing) return
	if (selection.length !== 1 || selection[0] !== n) return
	startEdit(n)
	// The edit may not have started at all: a window sheet whose document is gone —
	// or is this very canvas — opens the document by the same gesture instead.
	const el = view.elementOf(n.uid)
	if (!el?.hasAttribute('contenteditable')) return
	// The place by a point the browser can work out itself. Where it cannot, what is
	// left is the end of the text, the same as with an edit from the keyboard.
	const at = document.caretRangeFromPoint?.(e.clientX, e.clientY)
	if (!at || !el.contains(at.startContainer)) return
	const sel = window.getSelection()
	sel?.removeAllRanges()
	sel?.addRange(at)
}

function endDrag(e: PointerEvent) {
	if (e.pointerType === 'touch') untrackTouch(e)
	if (!drag || e.pointerId !== drag.id) return
	edgeStop()
	const d = drag
	drag = null
	release(e.pointerId)
	canvas.classList.remove('dragging-node')
	markDragging(null)

	// it was an ordinary click
	if (d.kind === 'maybe') {
		clickEdit(d.node, e)
		return
	}
	if (d.kind === 'maybeMsg' || d.kind === 'maybeBend' || d.kind === 'maybeBlock') return

	if (d.kind === 'bend') {
		view.setGuides([])
		wasSnapped = false
		afterDrag()
		return
	}

	if (d.kind === 'block') {
		view.setGuides([])
		wasSnapped = false
		afterDrag()
		return
	}

	if (d.kind === 'size') {
		afterDrag()
		return
	}

	if (d.kind === 'marquee') {
		view.setMarquee(null)
		return
	}

	if (d.kind === 'msg') {
		view.setDropLine(null)
		view.markEdgeDragging(d.edge.uid, false)
		const b = blockOfEdge(d.edge)!
		const from = b.edges.indexOf(d.edge)
		// The insertion place is computed by the original list, so on a move down the
		// index shifts by one after the message itself is taken out.
		const to = d.slot > from ? d.slot - 1 : d.slot
		if (d.slot >= 0 && to !== from) {
			mutate(() => {
				b.edges.splice(from, 1)
				b.edges.splice(to, 0, d.edge)
			})
		}
		selectEdge(d.edge)
		return
	}

	// The point was pressed but not dragged — so a new node is asked for. In a diagram
	// which one exactly is told by the side: along the flow — the next step, against
	// it — the previous one, across — a branch alongside. In a map the points stand
	// along the axis of growth and the side tells as much: the one facing the
	// children makes a child, the one facing the parent a node between the two.
	if (d.kind === 'maybeLink') {
		const b = blockOf(d.from)
		if (b?.kind === 'mindmap') addMapNode(d.from, d.side)
		else if (b?.kind === 'flow') addFlowNext(d.from, flowModeBySide(b.dir, d.side), d.side)
		else if (b?.kind === 'sticky') newStickyBeside(b, d.side)
		return
	}

	if (d.kind === 'reorder') {
		view.setGhost(null)
		showDrop(null, d.drop)
		if (d.drop) {
			applyDrop(d.node, d.drop)
			select(d.node)
		}
		return
	}

	if (d.kind === 'card') {
		view.setGhost(null)
		view.setCellBox(null)
		if (d.cell) {
			const w = view.screenToWorld(e.clientX, e.clientY)
			const b = blockOf(d.node)!
			const moving = selection.includes(d.node)
				? selection.filter((m) => blockOf(m) === b)
				: [d.node]
			for (const m of moving) dropCard(b, m, d.cell.lane, d.cell.col, w.y)
			selectMany(moving)
		}
		return
	}

	if (d.kind === 'bar' || d.kind === 'barResize') {
		afterDrag()
		return
	}

	if (d.kind === 'move') {
		view.setGuides([])
		wasSnapped = false
		afterDrag()
		return
	}

	if (d.kind === 'pan') {
		canvas.classList.remove('panning')
		// A finger fidgets even on a simple tap, so "did not move" for it is wider
		// than for a mouse: otherwise a tap on the background would stop clearing it.
		if (d.moved < (e.pointerType === 'touch' ? 10 : 4)) {
			select(null)
			selectEdge(null)
		}
		return
	}

	view.setPreview(null, null)
	if (d.over) view.elementOf(d.over)?.classList.remove('droptarget')
	if (d.onTitle !== null) view.titleOf(d.onTitle)?.classList.remove('droptarget')

	const b = blockOf(d.from)
	const target = d.over ? nodeById(d.over) : null
	const onBlock = d.onTitle !== null ? doc.blocks[d.onTitle] : null
	if (target || onBlock) {
		const into = target ? blockOf(target) : onBlock
		if (!b || !into) return
		// Inside one diagram a drop makes that diagram's own edge: a link is for what
		// the diagram's edges cannot join, and inside one block they can.
		if (target && into === b && b.kind === 'flow') {
			mutate(() => connect(b, d.from, target))
			select(target)
			return
		}
		addLink({ block: b, node: d.from }, { block: into, node: target })
		return
	}

	// Dropped into emptiness — in a diagram there we create a new step; in a map the
	// structure is set by the tree, by a sheet the board is flat, and a link that
	// invented its own far end would be guessing. So there nothing is created.
	if (!b || b.kind !== 'flow') return
	const p = view.screenToWorld(e.clientX, e.clientY)
	let created: Node | null = null
	mutate(() => {
		const n = addFlowNode(b, 'Step', 'rect')
		n.ax = d.from.ax + d.from.aw / 2
		n.ay = d.from.ay + d.from.ah / 2
		n.x = p.x
		n.y = p.y
		connect(b, d.from, n)
		created = n
	})
	if (created) {
		select(created)
		requestAnimationFrame(() => startEdit(created!, true))
	}
}
/**
 * Drop a started gesture and put everything back as it was.
 *
 * A drag, a bar's stretch and a reorder change the model as they go, but each of
 * them puts a snapshot into history at the start — so "as it was" is an ordinary
 * undo. The other gestures need only clear their hints away.
 */
function cancelDrag(): boolean {
	if (!drag) return false
	const d = drag
	drag = null
	canvas.classList.remove('dragging-node', 'panning')
	markDragging(null)
	view.setGuides([])
	view.setGhost(null)
	view.setDropLine(null)
	view.setCellBox(null)
	view.setPreview(null, null)
	view.setMarquee(null)
	if (d.kind === 'msg') view.markEdgeDragging(d.edge.uid, false)
	if (d.kind === 'reorder' && d.drop) showDrop(null, d.drop)
	if (d.kind === 'move' || d.kind === 'bar' || d.kind === 'barResize') undo()
	if (d.kind === 'marquee') selectMany(d.add)
	return true
}

canvas.addEventListener('pointerup', endDrag)
canvas.addEventListener('pointercancel', endDrag)

// Internal links in a node's text: we travel them ourselves, not the browser.
canvas.addEventListener('click', (e) => {
	const t = e.target as HTMLElement
	// "Show it whole" on a cropped sticky: the body goes into the same window as a
	// block's note. There is no scrolling inside a sheet and there will not be — the
	// canvas itself scrolls with the wheel, and nested scrolling on it is a trap.
	const more = t.closest('.mm-more') as HTMLElement | null
	if (more) {
		e.preventDefault()
		const host_ = more.closest('.mm-node') as HTMLElement | null
		const n = host_?.dataset.id ? nodeById(host_.dataset.id) : null
		if (n) {
			hideNote()
			showPopover(renderBlocks(n.text), more)
		}
		return
	}
	const doc_ = t.closest('a.mm-doc') as HTMLElement | null
	if (doc_) {
		e.preventDefault()
		openDocNamed(doc_.dataset.doc ?? '')
		return
	}
	const a = t.closest('a.mm-jump') as HTMLAnchorElement | null
	if (!a) return
	e.preventDefault()
	jumpTo(a.getAttribute('href') ?? '')
})

canvas.addEventListener(
	'wheel',
	(e) => {
		e.preventDefault()
		// Which of the two movements this was is decided by `wheelStep` — the units,
		// the step's limit and the protection against a non-number are there too.
		const step = wheelStep(e)
		if (step.zoom !== 0) view.zoomAt(e.clientX, e.clientY, Math.exp(step.zoom))
		else view.panBy(step.dx, step.dy)
	},
	{ passive: false }
)

canvas.addEventListener('dblclick', (e) => {
	// The browser can synthesise a double click from a double tap we have just
	// handled ourselves; there is no reason to enter editing a second time.
	if (Date.now() - tapEditAt < 700) return
	const t = e.target as HTMLElement
	// A double click on a bend point removes it. A middle point is not removed
	// this way: it does not exist yet.
	if (t.classList.contains('mm-bend') && t.dataset.mid !== '1' && (selectedEdge || selectedLink)) {
		dropBend((selectedEdge ?? selectedLink)!, Number(t.dataset.i))
		return
	}
	const label = t.closest('.mm-label') as HTMLElement | null
	if (label?.dataset.edge) {
		const line = lineById(label.dataset.edge)
		if (line) {
			selectEdge(line)
			startEdgeEdit(line)
		}
		return
	}
	// A double click on the line itself names it. On a link there is nothing else to
	// aim at: until it is named it has no label, and the gesture would be left
	// without an answer. An edge gets the same way in — one gesture, not two.
	const lineHit = t.closest('.mm-edge-hit') as SVGPathElement | null
	if (lineHit?.dataset.edge) {
		const line = lineById(lineHit.dataset.edge)
		if (line) {
			selectEdge(line)
			startEdgeEdit(line)
		}
		return
	}
	const nodeEl = t.closest('.mm-node') as HTMLElement | null
	if (nodeEl) {
		const n = nodeById(nodeEl.dataset.id!)
		if (n) {
			select(n)
			startEdit(n, true)
		}
	}
})

/**
 * Fit the selected, and without a selection — the diagram under the screen's middle.
 * Without this, "fit" on a document of five diagrams leaves nothing to read.
 */
/**
 * A step by arrow through a diagram. In a map the arrows walk the tree, and rightly;
 * in a diagram there is no tree, so we go to the nearest node in the arrow's
 * direction —
 * just as the eye does.
 */
function stepTo(dir: Dir) {
	const b = selected ? blockOf(selected) : null
	if (!b || !selected) return
	const others = b.nodes.filter((n) => n !== selected && !n.dummy)
	const i = nearest(rectOf(selected), others.map(rectOf), dir)
	if (i >= 0) {
		select(others[i]!)
		view.reveal(rectOf(others[i]!))
	}
}

// ───────────────────────────── the presentation ─────────────────────────────

/*
 * We already have slides: they are the document's blocks. So the presentation draws
 * nothing new — it hides the interface, takes the camera to a block's bounds and
 * walks them with the arrows. Exactly one number is added to the model, the current
 * block's index, and it lives only while showing: there is nothing to write to the file.
 */

/** The index of the block on the screen; null — there is no presentation. */
let slide: number | null = null
/** The camera before the presentation: on leaving, a person must see the document where they left it. */
let camBefore: Camera | null = null

const slideAt = document.createElement('div')
slideAt.className = 'slide-at'
host.appendChild(slideAt)

function showSlide(i: number) {
	const blocks = drawnBlocks()
	const n = blocks.length
	if (!n) return
	slide = Math.max(0, Math.min(n - 1, i))
	// The margins are wider than usual: on a slide a diagram must not butt into the edges.
	view.zoomToFit(window.innerWidth <= 760 ? 24 : 96, blocks[slide]!.bounds)
	slideAt.textContent = `${slide + 1} / ${n}`
}

function startPresent() {
	if (slide !== null || !drawnBlocks().length) return
	camBefore = { ...view.cam }
	select(null)
	setPane(false)
	host.classList.add('presenting')
	// The browser may not give the full screen — the presentation does not break
	// from that, it simply stays in the window.
	void document.documentElement.requestFullscreen?.().catch(() => {})
	showSlide(0)
}

function stopPresent() {
	if (slide === null) return
	slide = null
	host.classList.remove('presenting')
	if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
	if (camBefore) view.setCam(camBefore)
	camBefore = null
}

/*
 * Esc in full-screen mode the browser takes for itself, so leaving is caught here
 * rather than by a key: otherwise a person would leave the full screen and stay in
 * the presentation with no interface.
 */
document.addEventListener('fullscreenchange', () => {
	if (!document.fullscreenElement && slide !== null) stopPresent()
})

function fitSelection() {
	const pad = window.innerWidth <= 760 ? 20 : 64
	const b = union(selection.map((n) => ({ x: n.x, y: n.y, w: n.w, h: n.h })))
	if (b) {
		view.zoomToFit(pad, b)
		return
	}
	const r = canvas.getBoundingClientRect()
	const c = view.screenToWorld(r.left + r.width / 2, r.top + r.height / 2)
	const blocks = drawnBlocks()
	const block = blocks.find((bl) => c.y >= bl.bounds.y && c.y <= bl.bounds.y + bl.bounds.h) ?? blocks[0]
	if (block) view.zoomToFit(pad, block.bounds)
}

// ───────────────────────────── the keyboard ──────────────────────────────────

window.addEventListener('keydown', (e) => {
	// While the caret is in the markdown editor, the canvas gets no keys —
	// except the two common ones that work everywhere.
	if (e.target === ta) {
		const m = e.metaKey || e.ctrlKey
		if (m && e.key === '\\') {
			e.preventDefault()
			setPane(false)
		} else if (m && e.key.toLowerCase() === 's') {
			e.preventDefault()
			void save()
		}
		return
	}

	if (editing) {
		/*
		 * In a sheet and in a code block Enter breaks the line.
		 *
		 * Everywhere else a node is a label — a word or a line — and Enter is the
		 * natural end of writing it. A sheet is not a label but a piece of a
		 * document, with paragraphs and lists in it, and a code block is lines by its
		 * very nature: there Enter ending the edit is the one thing it cannot mean,
		 * and ⇧Enter for an ordinary line break is a rule one has to be told.
		 *
		 * So in those two the edit is ended as it is ended in any such field: by a
		 * press outside it, or by ⌘Enter when the hands are on the keyboard. Escape
		 * still throws the typing away, there as everywhere.
		 */
		const kind = editing.node ? blockOf(editing.node)?.kind : undefined
		const lines = kind === 'sticky' || kind === 'code'
		if (e.key === 'Enter' && !e.shiftKey && (!lines || e.metaKey || e.ctrlKey)) {
			e.preventDefault()
			const n = editing.node
			endEdit(true)
			if (n) select(n)
		} else if (e.key === 'Escape') {
			e.preventDefault()
			endEdit(false)
		}
		return
	}

	// While showing, the keyboard belongs to the presentation entirely: the arrows
	// walk the blocks rather than the tree, and do nothing else in this mode.
	if (slide !== null) {
		e.preventDefault()
		const k = e.key
		if (k === 'Escape') stopPresent()
		else if (k === 'ArrowRight' || k === 'ArrowDown' || k === ' ' || k === 'PageDown') showSlide(slide + 1)
		else if (k === 'ArrowLeft' || k === 'ArrowUp' || k === 'PageUp') showSlide(slide - 1)
		else if (k === 'Home') showSlide(0)
		else if (k === 'End') showSlide(drawnBlocks().length - 1)
		return
	}

	if (e.key === 'Escape' && noteAt !== null) {
		e.preventDefault()
		hideNote()
		return
	}

	// The gesture is dropped first thing: while it goes, the other keys are out of place.
	if (e.key === 'Escape' && cancelDrag()) {
		e.preventDefault()
		return
	}

	// A picked sheet is dropped by the same key: otherwise the pick is taken off
	// only by a press, that is by creating a sheet nobody wants any more.
	if (e.key === 'Escape' && stopAiming()) {
		e.preventDefault()
		return
	}

	// And the armed connector by the same key again: it waits for a press just as
	// the sheet does, and what is taken off by a key must be taken off by that key.
	if (e.key === 'Escape' && stopLinking()) {
		e.preventDefault()
		return
	}

	/*
	 * The key is asked of the registry: a command's `keys` line is the binding, and
	 * there is no second list of keys here. The first applicable one is taken — the
	 * order of registration separates six different "Tab"s, and each one's `when` says
	 * which block it belongs to.
	 *
	 * An inapplicable command the key does not wake and does not take the event away:
	 * ⌘D with no selection must go to the browser rather than vanish silently.
	 */
	const cmd = cmds.byKey(e)
	if (cmd) {
		e.preventDefault()
		cmd.run()
		return
	}

	const line = selectedEdge ?? selectedLink
	if (line) {
		// Deleting a line is the common "Delete" command, it fired above.
		// Tab is a diagram's own: it adds the next message to a sequence, and a link
		// between blocks has no "next" to add.
		if (e.key === 'Tab' && selectedEdge) {
			e.preventDefault()
			addMessageAfter(selectedEdge)
		} else if (e.key === 'Enter') {
			e.preventDefault()
			startEdgeEdit(line)
		}
		return
	}
	if (!selected) return

	const b = blockOf(selected)
	const isFlow = b?.kind === 'flow'

	// ⌥+arrow — a shift by a pixel, ⌥⇧+arrow — by a step of the grid. The arrows
	// without a modifier are taken by walking the tree and will stay taken: a map
	// is the main mode, and walking it matters more. ⌘+arrow we do not take — it
	// is intercepted by the browser and the system.
	const nudge = NUDGE[e.key]
	if (isFlow && e.altKey && nudge) {
		e.preventDefault()
		const k = e.shiftKey ? GRID : 1
		nudgeSelection(nudge[0] * k, nudge[1] * k)
		return
	}

	// Further on — only walking the diagram. Everything that does a deed is called
	// as a command by its own key and does not reach this place.
	switch (e.key) {
		case 'ArrowLeft':
			e.preventDefault()
			if (isFlow) stepTo('l')
			else if (selected.parent) select(selected.parent)
			break
		case 'ArrowRight':
			e.preventDefault()
			if (isFlow) stepTo('r')
			else if (selected.children.length) {
				if (selected.collapsed) toggleCollapse(selected)
				select(selected.children[0]!)
			}
			break
		case 'ArrowUp':
		case 'ArrowDown': {
			e.preventDefault()
			if (isFlow) {
				stepTo(e.key === 'ArrowUp' ? 'u' : 'd')
				break
			}
			const p = selected.parent
			if (!p) break
			const i = p.children.indexOf(selected)
			const j = e.key === 'ArrowUp' ? i - 1 : i + 1
			if (j >= 0 && j < p.children.length) select(p.children[j]!)
			break
		}
	}
})

/*
 * ⌥ is the precision modifier: it is held to see the distances to the neighbours,
 * with it one shifts by the arrows and puts a node past the snapping. The listeners
 * are separate, because this is the key's state rather than a press: the release
 * matters too, and so does the focus leaving the window — or the labels would hang.
 */
window.addEventListener('keydown', (e) => {
	if (e.key === 'Alt' && !busyTyping()) showMeasure()
})
const hideMeasure = () => {
	if (!drag) view.setGuides([])
}
window.addEventListener('keyup', (e) => {
	if (e.key === 'Alt') hideMeasure()
})
window.addEventListener('blur', hideMeasure)

// ───────────────────────────── search ────────────────────────────────────────

/*
 * A document of a hundred nodes is no longer looked over by eye. Search looks
 * through the nodes' text in all the diagrams at once, highlights what it finds and
 * flies from match to match — the camera travels just enough to show the node.
 */

const find = document.createElement('div')
find.className = 'find'
find.innerHTML = `
  <input type="search" placeholder="Find a node" spellcheck="false" />
  <span class="find-count"></span>
  <button data-f="prev" title="Previous (⇧Enter)">↑</button>
  <button data-f="next" title="Next (Enter)">↓</button>
  <button data-f="close" title="Close (Esc)">✕</button>`
host.appendChild(find)

const findInput = find.querySelector('input')!
const findCount = find.querySelector('.find-count')!
let hits: Node[] = []
let hitAt = 0

function runFind(q: string) {
	const needle = q.trim().toLowerCase()
	hits = needle
		? doc.blocks.flatMap((b) => b.nodes.filter((n) => !n.dummy && n.text.toLowerCase().includes(needle)))
		: []
	hitAt = 0
	view.setFound(hits.map((n) => n.uid))
	findCount.textContent = needle ? (hits.length ? `1 / ${hits.length}` : 'none') : ''
	if (hits.length) goHit(0)
}

function goHit(i: number) {
	if (!hits.length) return
	hitAt = (i + hits.length) % hits.length
	const n = hits[hitAt]!
	findCount.textContent = `${hitAt + 1} / ${hits.length}`
	// A folded branch hides what was found; we unfold the path to it.
	for (let p = n.parent; p; p = p.parent) p.collapsed = false
	view.relayout(true)
	select(n)
	view.reveal({ x: n.x, y: n.y, w: n.w, h: n.h }, 120)
}

function openFind(on: boolean) {
	find.classList.toggle('on', on)
	if (on) {
		findInput.focus()
		findInput.select()
		runFind(findInput.value)
	} else {
		view.setFound([])
		hits = []
		canvas.focus()
	}
}

findInput.addEventListener('input', () => runFind(findInput.value))
findInput.addEventListener('keydown', (e) => {
	if (e.key === 'Enter') {
		e.preventDefault()
		goHit(hitAt + (e.shiftKey ? -1 : 1))
	} else if (e.key === 'Escape') {
		e.preventDefault()
		openFind(false)
	}
	e.stopPropagation()
})
find.addEventListener('click', (e) => {
	const f = (e.target as HTMLElement).dataset.f
	if (f === 'next') goHit(hitAt + 1)
	else if (f === 'prev') goHit(hitAt - 1)
	else if (f === 'close') openFind(false)
})

// ───────────────────────────── the clipboard ─────────────────────────────────

/*
 * Copying and pasting go through the clipboard events rather than through
 * `navigator.clipboard`: that one asks permission and does not work everywhere,
 * while the events come from the ⌘C press itself and carry the data with them.
 *
 * While text is being edited the clipboard is not ours: inside a node and in the
 * markdown editor ⌘C must copy the selected letters rather than the whole node.
 */

const busyTyping = () =>
	!!editing ||
	document.activeElement === ta ||
	document.activeElement === findInput ||
	document.activeElement === cmdkInput

/** The selection as markdown — the same for ⌘C and for a menu row. */
function selectionMarkdown(): string {
	const b = selected ? blockOf(selected) : null
	return selection.length && b ? copyMarkdown(selection, b) : ''
}

function putToClipboard(e: ClipboardEvent): boolean {
	const md = selectionMarkdown()
	if (!md) return false
	e.clipboardData?.setData('text/plain', md)
	e.preventDefault()
	return true
}

/**
 * Copying from the menu. Through the clipboard directly rather than through the
 * `copy` event: a press on a menu row is the same action of a person, and the
 * browser lets it through. The reverse — reading the clipboard from the menu — the
 * browser does not allow without permission, so there is no "Paste" in the menu.
 */
function copySelection() {
	const md = selectionMarkdown()
	if (!md) return
	// The browser can refuse even on a live press: the window is not focused, the
	// page is not over https, the permission is withdrawn. Losing a press silently
	// will not do — the more so as the working path is right there and known.
	void navigator.clipboard
		?.writeText(md)
		.then(() => flash(`Copied: ${selection.length} node(s)`))
		.catch(() => flash('The clipboard is unavailable — copy with ⌘C'))
}

document.addEventListener('copy', (e) => {
	if (busyTyping()) return
	if (putToClipboard(e)) flash(`Copied: ${selection.length} node(s)`)
})

document.addEventListener('cut', (e) => {
	if (busyTyping()) return
	if (putToClipboard(e)) deleteSelection()
})

document.addEventListener('paste', (e) => {
	if (busyTyping()) return
	// A picture out of the clipboard is the same object as out of a drop. The
	// clipboard has no place of its own, so the place is the cursor's — exactly as
	// a sheet born from a key takes it.
	const pic = pictureIn(e.clipboardData?.files)
	if (pic) {
		e.preventDefault()
		const r = canvas.getBoundingClientRect()
		void putPicture(pic, cursor ?? { x: r.left + r.width / 2, y: r.top + r.height / 2 })
		return
	}
	const text = e.clipboardData?.getData('text/plain') ?? ''
	if (!text.trim()) return
	e.preventDefault()
	const b = selected ? blockOf(selected) : null
	let res: Pasted = { select: [], grew: false }
	mutate(() => {
		res = pasteMarkdown(doc, text, { block: b, node: selected })
	})
	if (res.grew) {
		// The new block is appended to the end of the document — it is not visible yet.
		assignUids(doc.blocks)
		view.setDoc(doc, true)
	}
	if (res.select.length) {
		selectMany(res.select)
		const n = res.select[0]!
		view.reveal({ x: n.x, y: n.y, w: n.w, h: n.h })
	}
})

// ───────────────────────────── the node's panel ──────────────────────────────

const SHAPES: { id: NodeShape; title: string; svg: string }[] = [
	{ id: 'stadium', title: 'Start / end', svg: '<rect x="2" y="5" width="16" height="10" rx="5"/>' },
	{ id: 'rect', title: 'Process', svg: '<rect x="2" y="5" width="16" height="10" rx="1.5"/>' },
	{ id: 'round', title: 'Block', svg: '<rect x="2" y="5" width="16" height="10" rx="3.5"/>' },
	{ id: 'diamond', title: 'Fork', svg: '<path d="M10 3l8 7-8 7-8-7z"/>' },
	{ id: 'parallelogram', title: 'Input / output', svg: '<path d="M5 5h13l-3 10H2z"/>' },
	{ id: 'hexagon', title: 'Preparation', svg: '<path d="M5 5h10l3 5-3 5H5l-3-5z"/>' },
	{ id: 'circle', title: 'Merge', svg: '<circle cx="10" cy="10" r="6"/>' },
]

const DIRS: FlowDirection[] = ['TD', 'LR', 'BT', 'RL']

const ctx = document.createElement('div')
ctx.className = 'ctx'
host.appendChild(ctx)

/** One works with a finger or a mouse. We check every time: a tablet gets a mouse. */
const coarse = () => matchMedia('(pointer: coarse)').matches

// ───────────────────────────── the left rail ─────────────────────────────────

/*
 * What can be put on the canvas: the block types above, the current block's
 * elements below. The composition is decided by `rail.ts`, here — marks and drawing.
 *
 * The marks are drawn rather than taken from a font: a type's button must show this
 * very diagram rather than "something rectangular". Recognisability here is the
 * whole use — there is no label in the rail, only a hint under the cursor.
 */
const RAIL_ICON: Record<string, string> = {
	'new:map':
		'<circle cx="3.6" cy="10" r="2.1"/><path d="M5.7 10h3.1M8.8 10V5.6h2.6M8.8 10v4.4h2.6"/><rect x="11.4" y="3.2" width="5.4" height="4.8" rx="1.4"/><rect x="11.4" y="12" width="5.4" height="4.8" rx="1.4"/>',
	'new:flow':
		'<rect x="5" y="2.4" width="10" height="4.6" rx="1.3"/><path d="M10 7v4M8.6 9.9 10 11.3l1.4-1.4"/><rect x="5" y="12.4" width="10" height="4.6" rx="1.3"/>',
	'new:lanes':
		'<rect x="2" y="3.6" width="16" height="12.8" rx="1.6"/><path d="M10 3.6v12.8"/><rect x="4.2" y="8.4" width="3.6" height="3.2" rx="1"/><rect x="12.2" y="8.4" width="3.6" height="3.2" rx="1"/>',
	'new:kanban':
		'<rect x="2.2" y="3" width="4.4" height="14" rx="1.3"/><rect x="7.8" y="3" width="4.4" height="9.6" rx="1.3"/><rect x="13.4" y="3" width="4.4" height="5.6" rx="1.3"/>',
	'new:sequence':
		'<rect x="2.6" y="2.4" width="5.6" height="3.2" rx="1"/><rect x="11.8" y="2.4" width="5.6" height="3.2" rx="1"/><path d="M5.4 5.6v11.8M14.6 5.6v11.8"/><path d="M5.4 10.6h9.2M12.6 8.8l1.8 1.8-1.8 1.8"/>',
	'new:gantt':
		'<rect x="2" y="3.8" width="8.6" height="3.4" rx="1.1"/><rect x="5.6" y="8.3" width="9" height="3.4" rx="1.1"/><rect x="9" y="12.8" width="8" height="3.4" rx="1.1"/>',
	'new:code':
		'<rect x="2" y="3.5" width="16" height="13" rx="1.4"/><path d="M7.6 8 5.4 10l2.2 2M12.4 8l2.2 2-2.2 2"/>',
	'new:table':
		'<rect x="2" y="3.5" width="16" height="13" rx="1.4"/><path d="M2 8h16M8 3.5v13M13 3.5v13"/>',
	'new:sticky': '<path d="M3 3.4h14v8.6l-4.6 4.6H3z"/><path d="M17 12h-4.6v4.6"/>',
	// A picture wears the same frame as the code block and the table — it is of that
	// family, a rectangle with something inside — and the something is the one every
	// picture icon in the world has: a sun above a ridge.
	'new:image':
		'<rect x="2" y="3.5" width="16" height="13" rx="1.4"/><circle cx="6.6" cy="7.9" r="1.4"/><path d="M2.4 14.6 7.3 10l2.9 2.7 2.6-2.3 4.4 4.2"/>',
	// The connector: two objects and the line between them, with the arrow at the
	// far end — exactly what will appear on the canvas, and what the handle's drag
	// has been laying all along.
	'link-tool':
		'<circle cx="4.3" cy="5" r="2.3"/><circle cx="15.7" cy="15" r="2.3"/><path d="M6.3 6.4c3.3 1.1 5.4 3.6 7 7.2"/><path d="M11.6 13.2l1.9.5.3-1.9"/>',
	'new:journey':
		'<path d="M2.6 13.6 7 8.2l4.4 4L17.4 5.2"/><circle cx="2.6" cy="13.6" r="1.4"/><circle cx="7" cy="8.2" r="1.4"/><circle cx="11.4" cy="12.2" r="1.4"/><circle cx="17.4" cy="5.2" r="1.4"/>',
	// Elements: where the plus stands relative to the node, there it will stand.
	'add-child': '<rect x="1.4" y="7" width="6.4" height="6" rx="1.6"/><path d="M14.6 6.6v6.8M11.2 10h6.8"/>',
	'add-sibling': '<rect x="7" y="1.4" width="6" height="6.4" rx="1.6"/><path d="M10 11.2v6.8M6.6 14.6h6.8"/>',
	'add-parent': '<rect x="7" y="12.2" width="6" height="6.4" rx="1.6"/><path d="M10 2v6.8M6.6 5.4h6.8"/>',
	'add-more': '<rect x="6.4" y="6.4" width="7.2" height="7.2" rx="1.8"/><circle cx="10" cy="2.6" r="1.3"/><circle cx="10" cy="17.4" r="1.3"/><circle cx="2.6" cy="10" r="1.3"/>',
	'flow-next': '<rect x="5.6" y="1.6" width="8.8" height="5.4" rx="1.3"/><path d="M10 10v8M6 14h8"/>',
	'flow-branch': '<path d="M10 2.6v5.6M10 8.2 5.4 12.8v4.6M10 8.2l4.6 4.6v4.6"/>',
	'board-card': '<rect x="1.8" y="4.6" width="8.4" height="10.8" rx="1.6"/><path d="M15 6.6v6.8M11.6 10h6.8"/>',
	'gantt-task': '<rect x="1.6" y="7.2" width="8.6" height="5.6" rx="1.4"/><path d="M15 6.6v6.8M11.6 10h6.8"/>',
	'seq-actor':
		'<rect x="2.6" y="2.6" width="6.8" height="3.6" rx="1.1"/><path d="M6 6.2v11"/><path d="M15 6.6v6.8M11.6 10h6.8"/>',
}

const rail = document.createElement('div')
rail.className = 'rail'
host.appendChild(rail)

rail.addEventListener('click', (e) => {
	const id = (e.target as HTMLElement).closest('button')?.dataset.cmd
	if (!id) return
	// The pick of a sheet is taken off by another rail button too: having taken up
	// something else means the sheet is no longer being placed. `aimSticky` will
	// switch it back on by itself, and `armLink` the same.
	stopAiming()
	if (id !== 'link-tool') stopLinking()
	cmds.run(id)
	syncBar()
})

/**
 * The rail's composition depends only on the block's kind and on whether the node
 * has a parent. The redraw is cut off by this key: `refreshCtx` is called on every
 * frame of the camera, and the rail has no business there.
 */
let railKey = '\u0000'

function paintRail(force = false) {
	const b = selected ? blockOf(selected) : null
	const sel: RailSel | null =
		b && b.kind !== 'links' ? { kind: b.kind, board: b.board, hasParent: !!selected!.parent } : null
	const key = sel ? `${sel.kind}/${sel.board ?? ''}/${sel.hasParent}` : ''
	if (key === railKey && !force) return
	railKey = key
	rail.innerHTML = railSlots(sel)
		.map((id) => {
			if (id === '|') return '<span class="sep"></span>'
			const c = cmds.get(id)
			// On the first draw there is no registry yet: it is assembled lower in the file.
			// An empty button is not needed there, and the full picture will be given by
			// `paintRail` right after the registry is assembled.
			if (!c) return ''
			const tip = [c.title, c.keys].filter(Boolean).join(' ')
			return `<button data-cmd="${c.id}" title="${escapeHtml(tip)}"><svg viewBox="0 0 20 20">${RAIL_ICON[c.id] ?? ''}</svg></button>`
		})
		.join('')
	// The buttons are made anew, so the armed one has to be lit anew: the state
	// lives in a variable, and the only place it reaches the screen is here.
	paintLinkBtn()
}

ctx.addEventListener('pointerdown', (e) => e.stopPropagation())
ctx.addEventListener('click', (e) => {
	const btn = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null
	if (!btn) return
	const { shape, dir, act, mark, tag, score, arrange } = btn.dataset
	// A fold does not do the deed but opens a menu — and only it knows which.
	if (btn.dataset.fold && selected) {
		const b = blockOf(selected)
		if (b) openFold(btn.dataset.fold, btn, selected, b)
		return
	}
	if (arrange) {
		arrangeSelection(arrange as AlignEdge | 'dx' | 'dy')
		return
	}
	const color = btn.getAttribute('data-color')
	if (tag && selected) {
		const n = selected
		mutate(() => {
			const list = n.ganttTags ?? []
			n.ganttTags = list.includes(tag) ? list.filter((t) => t !== tag) : [...list, tag]
			// The band's colour follows from the mark, so we recompute it here.
			const t = n.ganttTags
			if (t.includes('crit')) n.color = 'clay'
			else if (t.includes('active')) n.color = 'blue'
			else if (t.includes('done')) n.color = 'steel'
			else delete n.color
		})
		select(n)
	} else if (score && selected) {
		const n = selected
		mutate(() => {
			n.score = Number(score)
		})
		select(n)
	} else if (color !== null && selected) setColor(color || null)
	else if (mark && selected) toggleMark(mark)
	else if (shape && selected) setShape(shape as NodeShape)
	else if (dir && selected) {
		const b = blockOf(selected)
		if (b) setDirection(b, dir as FlowDirection)
	} else if ((act === 'wider' || act === 'narrower') && selected) {
		stickyResize(blockOf(selected), act === 'wider' ? 1 : -1)
	} else if (act?.startsWith('size') && selected) {
		// `size` without a sign is "Auto": picking instead of the written size.
		stickyFont(blockOf(selected), selected, act === 'size' ? null : act === 'size+' ? 1 : -1)
	} else if (act === 'del') deleteSelection()
	else if (act === 'add' && selected) addElement(selected)
	else if (act === 'edit' && selected) startEdit(selected, true)
	else if (act === 'check' && selected) toggleCheck(selected)
	else if (act === 'link' && selected) askLink(selected)
	else if (act === 'fold' && selected) toggleCollapse(selected)
	else if (act === 'dup' && selected) duplicate(selected)
	else if (act === 'auto' && selected) {
		const b = blockOf(selected)
		if (b) relayoutBlock(b)
	} else if (act === 'dash' || act === 'thick' || act === 'arrow') {
		// The style and the arrow are the same two fields on an edge and on a link, so
		// the buttons are the same too: whichever of the two is selected is changed.
		const line = selectedEdge ?? selectedLink
		if (line) {
			const want = act === 'dash' ? 'dashed' : 'thick'
			mutate(() => {
				if (act === 'arrow') line.arrow = !line.arrow
				else line.style = line.style === want ? 'solid' : (want as EdgeStyle)
			})
			selectEdge(line)
		}
	} else if (act === 'swap' && selectedLink) swapLink(selectedLink)
	else if (act === 'label') {
		const line = selectedEdge ?? selectedLink
		if (line) startEdgeEdit(line)
	}
})

// ───────────────────────────── the node panel's slots ────────────────────────

/*
 * The panel is drawn by the composition `panelSlots` gave. Here — only what each
 * slot looks like and what lies in its fold; what to show to whom is decided in
 * `panel.ts` and checked with numbers.
 */

const ICON = {
	add: '<svg viewBox="0 0 20 20"><path d="M10 4v12M4 10h12"/></svg>',
	edit: '<svg viewBox="0 0 20 20"><path d="M4 16v-3l9-9 3 3-9 9H4zM12 5l3 3"/></svg>',
	dup: '<svg viewBox="0 0 20 20"><rect x="3" y="3" width="10" height="10" rx="2"/><rect x="7" y="7" width="10" height="10" rx="2"/></svg>',
	del: '<svg viewBox="0 0 20 20"><path d="M4 6h12M8 6V4h4v2M7 6l1 10h4l1-10"/></svg>',
	doc: '<svg viewBox="0 0 20 20"><path d="M5 2.5h6l4 4v11H5zM11 2.5v4h4"/></svg>',
	check: '<svg viewBox="0 0 20 20"><rect x="3" y="3" width="14" height="14" rx="3"/><path d="M6.5 10l2.5 2.5 5-5"/></svg>',
	link: '<svg viewBox="0 0 20 20"><path d="M8 12a3 3 0 0 0 4 0l3-3a3 3 0 0 0-4-4l-1 1M12 8a3 3 0 0 0-4 0l-3 3a3 3 0 0 0 4 4l1-1"/></svg>',
	align: '<svg viewBox="0 0 20 20"><path d="M3 3v14"/><rect x="6" y="4.5" width="11" height="4.2" rx="1"/><rect x="6" y="11.3" width="7" height="4.2" rx="1"/></svg>',
}

const ARRANGE: [string, string, string][] = [
	['l', 'Align left', '<path d="M3 3v14"/><rect x="6" y="4.5" width="11" height="4.2" rx="1"/><rect x="6" y="11.3" width="7" height="4.2" rx="1"/>'],
	['cx', 'Align centre', '<path d="M10 2v16"/><rect x="4.5" y="4.5" width="11" height="4.2" rx="1"/><rect x="6.5" y="11.3" width="7" height="4.2" rx="1"/>'],
	['r', 'Align right', '<path d="M17 3v14"/><rect x="3" y="4.5" width="11" height="4.2" rx="1"/><rect x="7" y="11.3" width="7" height="4.2" rx="1"/>'],
	['t', 'Align top', '<path d="M3 3h14"/><rect x="4.5" y="6" width="4.2" height="11" rx="1"/><rect x="11.3" y="6" width="4.2" height="7" rx="1"/>'],
	['cy', 'Align middle', '<path d="M2 10h16"/><rect x="4.5" y="4.5" width="4.2" height="11" rx="1"/><rect x="11.3" y="6.5" width="4.2" height="7" rx="1"/>'],
	['b', 'Align bottom', '<path d="M3 17h14"/><rect x="4.5" y="3" width="4.2" height="11" rx="1"/><rect x="11.3" y="7" width="4.2" height="7" rx="1"/>'],
]
const SPREAD: [string, string, string][] = [
	['dx', 'Equal gaps across', '<rect x="2.5" y="5" width="3.6" height="10" rx="1"/><rect x="8.2" y="5" width="3.6" height="10" rx="1"/><rect x="13.9" y="5" width="3.6" height="10" rx="1"/>'],
	['dy', 'Equal gaps down', '<rect x="5" y="2.5" width="10" height="3.6" rx="1"/><rect x="5" y="8.2" width="10" height="3.6" rx="1"/><rect x="5" y="13.9" width="10" height="3.6" rx="1"/>'],
]
const GANTT_TAGS: Record<string, string> = {
	done: 'Done',
	active: 'In progress',
	crit: 'Critical',
	milestone: 'Milestone',
}

const svg = (body: string) => `<svg viewBox="0 0 20 20">${body}</svg>`
const btn = (attr: string, title: string, body: string, on = false, cls = '') =>
	`<button ${attr} class="${[on ? 'on' : '', cls].filter(Boolean).join(' ')}" title="${escapeHtml(title)}">${body}</button>`
/** A fold button: it opens into a menu, so it has a name rather than an action. */
const fold = (id: string, title: string, body: string) => btn(`data-fold="${id}"`, title, body)

function slotHtml(id: string, n: Node, b: Block, isFlow: boolean): string {
	if (id === '|') return '<span class="sep"></span>'
	const has = (m: string) => n.text.trim().startsWith(m) && n.text.trim().endsWith(m)

	if (id.startsWith('tag:')) {
		const t = id.slice(4)
		return btn(`data-tag="${t}"`, GANTT_TAGS[t]!, t, !!n.ganttTags?.includes(t), 'wide')
	}
	if (id.startsWith('score:')) {
		const v = Number(id.slice(6))
		return btn(`data-score="${v}"`, `Mood ${v}`, String(v), n.score === v)
	}
	if (id.startsWith('fold:')) {
		const k = id.slice(5)
		if (k === 'text') return fold(k, 'More styles', '⋮')
		if (k === 'doc') {
			// The document's name stands on the button: from the panel one sees what
			// the sheet looks into without opening the menu — the same trick as with
			// the shape and the type size.
			const link = b.embed ? stripLink(n.text) : null
			return fold(k, link ? `Document: ${link.text}` : 'Put a document in', ICON.doc)
		}
		if (k === 'shape') {
			const cur = SHAPES.find((s) => s.id === n.shape) ?? SHAPES[1]!
			// The button shows the current shape: the slot remembers what was chosen, and
			// there is no need to open the menu to recall what stands now.
			return fold(k, `Shape: ${cur.title}`, svg(cur.svg))
		}
		if (k === 'color') {
			// For a sticky the colour is a property of the sheet rather than of the node in
			// it: there is one sheet, and there is nothing to paint inside it.
			if (b.kind === 'sticky') {
				const st = stickySwatch(b.color)
				return `<button data-fold="color" class="swatch" style="--sw-fill:${st.fill};--sw-stroke:${st.stroke}" title="Paper colour"></button>`
			}
			const sw = n.color ? PALETTE[n.color] : null
			const style = sw ? ` style="--sw-fill:${sw.fill};--sw-stroke:${sw.stroke}"` : ''
			return `<button data-fold="color" class="swatch${n.color ? '' : ' none'}"${style} title="Colour"></button>`
		}
		if (k === 'arrange') return fold(k, 'Align and lay out', ICON.align)
		return fold(k, 'More', '…')
	}

	switch (id) {
		case 'bold':
			return btn('data-mark="**"', 'Bold', '<b>B</b>', has('**'))
		case 'italic':
			return btn('data-mark="*"', 'Italic', '<i>I</i>', has('*') && !has('**'))
		case 'check':
			return btn('data-act="check"', 'Task list item', ICON.check, n.checked !== undefined)
		case 'link':
			return btn('data-act="link"', 'Link', ICON.link, !!stripLink(n.text))
		case 'edit':
			return btn('data-act="edit"', 'Edit the text', ICON.edit)
		case 'add':
			return btn('data-act="add"', isFlow ? 'Next step (Tab)' : 'Child node (Tab)', ICON.add)
		case 'dup':
			// The duplicate got onto the panel only for a sheet, and the mark for it was
			// drawn long ago — it lived in the "…" menu. A slot without a `case` of its
			// own is drawn as an empty space: the panel silently loses a button, and that
			// is visible only on the canvas, not in a test of the composition.
			return btn('data-act="dup"', 'Duplicate (⌘D)', ICON.dup)
		case 'size-':
			return btn('data-act="size-"', 'Smaller size', 'A−', false, 'wide')
		case 'size':
			// The button shows the current size, while a press returns the picking:
			// "Auto" is both a state and an action, as on their panel.
			return b.size
				? btn('data-act="size"', `Size ${b.size} — return to picking`, String(b.size), false, 'wide')
				: btn('data-act="size"', 'The size is picked automatically', 'Auto', false, 'wide')
		case 'size+':
			return btn('data-act="size+"', 'Larger size', 'A+', false, 'wide')
		case 'narrower':
			return btn('data-act="narrower"', 'Narrower', '◂▸', false, 'wide')
		case 'wider':
			return btn('data-act="wider"', 'Wider', '◂  ▸', false, 'wide')
		case 'del':
			return btn('data-act="del"', 'Delete (⌫)', ICON.del, false, 'danger')
	}
	return ''
}

/** What unfolds from the panel's fold. */
function openFold(kind: string, anchor: Element, n: Node, b: Block) {
	const items: MenuItem[] = []
	if (kind === 'text') {
		// For a finger the whole styling goes here, for a mouse — only the rare part.
		if (coarse()) {
			items.push({ kind: 'cmd', id: 'mark:**', title: 'Bold', hint: '**' })
			items.push({ kind: 'cmd', id: 'mark:*', title: 'Italic', hint: '*' })
		}
		items.push({ kind: 'cmd', id: 'mark:`', title: 'Code', hint: '`' })
		items.push({ kind: 'cmd', id: 'mark:~~', title: 'Strikethrough', hint: '~~' })
	} else if (kind === 'shape') {
		items.push({
			kind: 'grid',
			id: 'shape',
			cols: 7,
			options: SHAPES.map((sh, i) => ({
				value: sh.id,
				title: `${sh.title} (${i + 1})`,
				icon: svg(sh.svg),
				on: n.shape === sh.id,
			})),
		})
	} else if (kind === 'color' && b.kind === 'sticky') {
		items.push({
			kind: 'grid',
			id: 'sticky-color',
			cols: 5,
			options: PALETTE_NAMES.map((c) => {
				const st = stickySwatch(c)
				return {
					value: c,
					title: c,
					cls: 'sw',
					style: `--sw-fill:${st.fill};--sw-stroke:${st.stroke}`,
					on: (b.color || STICKY_DEFAULT) === c,
				}
			}),
		})
	} else if (kind === 'color') {
		items.push({
			kind: 'grid',
			id: 'color',
			cols: 6,
			options: [
				{ value: '', title: 'No colour', cls: 'sw none', on: !n.color },
				...PALETTE_NAMES.map((c) => ({
					value: c,
					title: c,
					cls: 'sw',
					style: `--sw-fill:${PALETTE[c]!.fill};--sw-stroke:${PALETTE[c]!.stroke}`,
					on: n.color === c,
				})),
			],
		})
		// In a map the colour is the BRANCH's colour: it is inherited by the subtree,
		// and beside it is the place for the branch's second property — the stroke of
		// the line to the parent. A diagram needs no such row: an edge has its own panel.
		if (b.kind === 'mindmap' && n.parent) {
			items.push({
				kind: 'pick',
				id: 'wire',
				title: 'Line',
				value: b.edges.find((e) => e.to === n)?.style ?? 'solid',
				options: [
					{ value: 'solid', title: 'solid' },
					{ value: 'dashed', title: 'dashed' },
					{ value: 'thick', title: 'thick' },
				],
			})
		}
	} else if (kind === 'arrange') {
		const group = selection.filter((m) => blockOf(m) === b && !m.dummy)
		items.push({
			kind: 'grid',
			id: 'arrange',
			cols: 6,
			options: ARRANGE.map(([v, title, body]) => ({ value: v, title, icon: svg(body) })),
		})
		// Laying out with equal gaps needs three: two have nothing to push apart.
		if (group.length >= 3) {
			items.push({ kind: 'head', title: 'Equal gaps' })
			items.push({
				kind: 'grid',
				id: 'arrange',
				cols: 2,
				options: SPREAD.map(([v, title, body]) => ({ value: v, title, icon: svg(body) })),
			})
		}
	} else if (kind === 'doc') {
		// What is in it depends on whether this is a window already or still a sheet:
		// one and the same menu, where "put in" and "unlink" never stand side by
		// side — otherwise half the rows would have to be greyed out.
		const link = b.embed ? stripLink(n.text) : null
		const others = store.lib.docs.filter((d) => d.id !== store.lib.current)
		if (link) {
			items.push({ kind: 'cmd', id: 'doc:open', title: 'Open the document', hint: link.text })
			if (others.length) items.push({ kind: 'cmd', id: 'doc:lib', title: 'Another document…' })
			items.push({ kind: 'rule' })
			items.push({ kind: 'cmd', id: 'doc:off', title: 'Unlink', hint: 'keep the text' })
		} else {
			// Two ways to bring something in stand together, and the one that carries
			// out stands after them: it is about this sheet's own text rather than
			// about somebody else's document. A file can always be brought in, so the
			// menu is never empty — even at an empty sheet with an empty library.
			if (others.length) items.push({ kind: 'cmd', id: 'doc:lib', title: 'From the library…' })
			items.push({ kind: 'cmd', id: 'doc:file', title: 'A file off the disk…', hint: '.md, .opml, .mm' })
			if (n.text.trim()) {
				items.push({ kind: 'cmd', id: 'doc:new', title: 'Carry the text out into a document' })
			}
		}
	} else {
		items.push(...nodeMenu(false, n, b))
	}
	openMenu(anchor, items, (p) => onFoldPick(p, n, b, anchor))
}

function onFoldPick(p: MenuPick, n: Node, b: Block, anchor: Element | Rect) {
	if (p.id.startsWith('mark:')) toggleMark(p.id.slice(5))
	else if (p.id === 'shape') setShape(p.value as NodeShape)
	else if (p.id === 'color') setColor(p.value || null)
	else if (p.id === 'sticky-color') mutate(() => (b.color = p.value))
	else if (p.id === 'arrange') arrangeSelection(p.value as AlignEdge | 'dx' | 'dy')
	else if (p.id === 'dir') setDirection(b, p.value as FlowDirection)
	else if (p.id === 'wire') setBranchWire(b, n, p.value as EdgeStyle)
	else if (p.id === 'edit') startEdit(n, true)
	else if (p.id === 'fold') toggleCollapse(n)
	else if (p.id === 'doc:lib') pickDocFor(b, n, anchor)
	else if (p.id === 'doc:new') promoteSticky(b, n)
	else if (p.id === 'doc:file') void importFileFor(b, n)
	else if (p.id === 'doc:off') unlinkSticky(b, n)
	else if (p.id === 'doc:open') openDocNamed(stripLink(n.text)?.href ?? '')
	else if (p.id === 'dup') duplicate(n)
	else if (p.id === 'copy') copySelection()
	else if (p.id === 'del') deleteSelection()
}

function refreshCtx() {
	paintRail()
	// A link's panel is the edge's panel plus one button: the swap. A link has two
	// ends written as text, so which of them the arrow points at is a thing one can
	// change — on an edge of a diagram that would mean rewriting the row of the
	// source, and the diagram has its own ways of doing that.
	if (selectedLink) {
		const g = view.edgeMidScreen(selectedLink.uid)
		if (!g) {
			ctx.classList.remove('on')
			return
		}
		const st = selectedLink.style
		ctx.innerHTML = `
			<button data-act="label" class="wide">Label</button>
			<span class="sep"></span>
			<button data-act="dash" class="wide ${st === 'dashed' ? 'on' : ''}" title="Dashed">- -</button>
			<button data-act="thick" class="wide ${st === 'thick' ? 'on' : ''}" title="Thick">━</button>
			<button data-act="arrow" class="wide ${selectedLink.arrow ? 'on' : ''}" title="With an arrow">→</button>
			<span class="sep"></span>
			<button data-act="swap" class="wide" title="Swap the ends">⇄</button>
			<span class="sep"></span>
			<button data-act="del" class="danger" title="Delete the link">
				<svg viewBox="0 0 20 20"><path d="M4 6h12M8 6V4h4v2M7 6l1 10h4l1-10"/></svg>
			</button>`
		place(g.x, g.y, [view.labelOf(selectedLink.uid)?.getBoundingClientRect()])
		return
	}
	if (selectedEdge) {
		const g = view.edgeMidScreen(selectedEdge.uid)
		if (!g) {
			ctx.classList.remove('on')
			return
		}
		const seq = blockOfEdge(selectedEdge)?.kind === 'sequence'
		const st = selectedEdge.style
		ctx.innerHTML = `
			<button data-act="label" class="wide">Label</button>
			<span class="sep"></span>
			<button data-act="dash" class="wide ${st === 'dashed' ? 'on' : ''}" title="${seq ? 'Dashed reply' : 'Dashed'}">- -</button>
			${seq ? '' : `<button data-act="thick" class="wide ${st === 'thick' ? 'on' : ''}" title="Thick">━</button>`}
			${seq ? '' : `<button data-act="arrow" class="wide ${selectedEdge.arrow ? 'on' : ''}" title="With an arrow">→</button>`}
			<span class="sep"></span>
			<button data-act="del" class="danger" title="Delete the edge">
				<svg viewBox="0 0 20 20"><path d="M4 6h12M8 6V4h4v2M7 6l1 10h4l1-10"/></svg>
			</button>`
		place(g.x, g.y, [view.labelOf(selectedEdge.uid)?.getBoundingClientRect()])
		return
	}

	const b = selected ? blockOf(selected) : null
	if (!selected || !b) {
		ctx.classList.remove('on')
		return
	}
	// A links block has no nodes, so nothing of it can be selected and there is no
	// panel to draw for it. The check is the type's, not a doubt about the model.
	if (b.kind === 'links') {
		ctx.classList.remove('on')
		return
	}
	const n = selected
	const isFlow = b.kind === 'flow'
	const group = selection.filter((m) => blockOf(m) === b && !m.dummy)
	const sel: Sel = {
		kind: b.kind === 'mindmap' ? 'mindmap' : b.kind,
		board: b.board,
		count: group.length,
		manual: !!b.manual,
		coarse: coarse(),
		picture: b.picture,
	}

	ctx.innerHTML = panelSlots(sel)
		.map((id) => slotHtml(id, n, b, isFlow))
		.join('')

	// With a group the panel stands over the whole selection rather than over the
	// last node: otherwise it jumps aside from what the person sees as chosen.
	let left = Infinity
	let right = -Infinity
	let top = Infinity
	for (const m of selection) {
		left = Math.min(left, m.ax)
		right = Math.max(right, m.ax + m.aw)
		top = Math.min(top, m.ay)
	}
	const p = view.worldToScreen((left + right) / 2, top)
	place(p.x, p.y, [
		view.titleOf(doc.blocks.indexOf(b))?.getBoundingClientRect(),
		view.handleRect('t'),
	])
}

/**
 * The address is asked right in the panel rather than through a prompt: the
 * browser's window intercepts the focus and tears the selection, after which the
 * node has to be looked for again.
 */
function askLink(n: Node) {
	const cur = stripLink(n.text)
	if (cur) {
		// A second press removes the link, leaving the text.
		mutate(() => {
			n.text = cur.text
		})
		select(n)
		return
	}
	const p = view.nodeTopScreen(n)
	// The list of neighbouring documents is needed before the markup: a button that
	// can only answer "there is nothing to choose" is the same grey button that is
	// not in the rail. Nothing to choose — no button either, the field remains.
	const others = store.lib.docs.filter((d) => d.id !== store.lib.current)
	// The field is text rather than `url`: the address here is sometimes a
	// neighbouring document (`Parsing.md`), and that matches no url at all.
	//
	// The button is named by the place it takes from: "Document ▾" beside the field
	// read as a switch of the link's kind — as if one chose between an address and a
	// document, and what was typed in the field would be lost. "From the library"
	// promises exactly what it does: shows a list and inserts a name from it.
	ctx.innerHTML =
		'<input class="ctx-input" type="text" placeholder="https://… or Document.md" spellcheck="false">' +
		(others.length
			? '<button data-act="link-doc" class="wide" title="The name of a neighbouring document — from the list">From the library ▾</button>'
			: '') +
		'<button data-act="link-ok" class="wide">OK</button>'
	if (p) place(p.x, p.y)
	const input = ctx.querySelector('input')!
	input.focus()
	const commit = () => {
		// Spaces — into `%20`: with them inside round brackets a link stops being a
		// link both here and in any reader, while document names with a space are an
		// ordinary thing. The field meanwhile shows the name as it is, a person has no
		// need to read `%20`.
		const href = input.value.trim().replace(/ /g, '%20')
		if (href) {
			mutate(() => {
				n.text = `[${n.text}](${href})`
			})
		}
		select(n)
	}
	input.addEventListener('keydown', (e) => {
		e.stopPropagation()
		if (e.key === 'Enter') commit()
		else if (e.key === 'Escape') select(n)
	})
	ctx.querySelector('[data-act="link-ok"]')!.addEventListener('click', commit)
	// There is no need to type a neighbouring document's name by hand: the library
	// knows them all. In a row's hint is what will go into the file: by it one sees
	// at once that the choice gives a file's name, not some internal "document".
	const pickDoc = ctx.querySelector('[data-act="link-doc"]') as HTMLElement | null
	pickDoc?.addEventListener('click', () => {
		openMenu(
			pickDoc,
			others.map((d) => ({ kind: 'cmd' as const, id: d.id, title: d.title, hint: `${d.title}.md` })),
			(hit) => {
				const d = store.lib.docs.find((x) => x.id === hit.id)
				if (!d) return
				// The name goes into the file rather than the identifier: by the name the link
				// will be opened by another reader too, which has no library of ours.
				input.value = `${d.title}.md`
				commit()
			}
		)
	})
}

// ───────────────────────────── the diagram's menu ────────────────────────────

/*
 * A diagram's properties as a whole — the flow's direction, the layout, the name,
 * deletion — live by its heading. Before they hung in the node's panel only
 * because there was nowhere else: that panel is about a node, this is about a block.
 */
/*
 * A diagram is moved by its heading, and every kind of block by the same gesture.
 * There is nothing else to take hold of: a node of a diagram travels alone, a row
 * of a table or a message of a sequence is not dragged anywhere at all, and the
 * place of a block was until now a thing only a map and a sheet had.
 *
 * The pointer is deliberately NOT captured here. A capture makes the browser fire
 * the click on the element that holds it — the canvas — and the heading's own click
 * is what opens the menu below. It is taken at the moment the press becomes a drag.
 */
view.onBlockPress = (i, e) => {
	const b = doc.blocks[i]
	if (!b || b.kind === 'links') return
	drag = { kind: 'maybeBlock', id: e.pointerId, block: b, sx: e.clientX, sy: e.clientY }
}

view.onBlockMenu = (i, el) => {
	const b = doc.blocks[i]
	if (!b) return
	const items: MenuItem[] = [{ kind: 'cmd', id: 'rename', title: 'Rename' }]
	if (b.kind === 'flow') {
		items.push({
			kind: 'pick',
			id: 'layout',
			title: 'Layout',
			value: b.manual ? 'manual' : 'auto',
			options: [
				{ value: 'auto', title: 'auto' },
				{ value: 'manual', title: 'by hand' },
			],
		})
		items.push({
			kind: 'pick',
			id: 'dir',
			title: 'Direction',
			value: b.dir,
			options: DIRS.map((d) => ({ value: d, title: d })),
		})
	}
	if (b.kind === 'flow' && b.manual) {
		items.push({ kind: 'cmd', id: 'compact', title: 'Remove the emptiness' })
	}
	if (b.kind === 'mindmap') {
		items.push({ kind: 'cmd', id: 'fold-all', title: 'Fold all branches' })
		items.push({ kind: 'cmd', id: 'unfold-all', title: 'Unfold all branches' })
	}
	items.push({ kind: 'rule' })
	items.push({
		kind: 'cmd',
		id: 'del',
		title: 'Delete the diagram',
		danger: true,
		confirm: 'Delete for good',
	})
	openMenu(el, items, (p) => {
		if (p.id === 'rename') renameBlockAt(el, b)
		else if (p.id === 'dir') setDirection(b, p.value as FlowDirection)
		else if (p.id === 'layout') {
			if (p.value === 'auto') relayoutBlock(b)
			else if (!b.manual) mutate(() => toManual(b))
		} else if (p.id === 'compact') compactBlock(b)
		else if (p.id === 'fold-all' || p.id === 'unfold-all') {
			// The command takes the block from the selection — we select its first live node.
			const first = b.nodes.find((n) => !n.dummy)
			if (first) select(first)
			foldAll(p.id === 'fold-all')
		} else if (p.id === 'del') dropBlocks([b])
	})
}

// ───────────────────────────── a block's note ────────────────────────────────

/*
 * A document's text that became neither a diagram nor a node used not to reach the
 * canvas at all: it was saved in the file, but could not be seen from there. Now it
 * hangs as a dot by the heading of the block it is written beside, and opens on a
 * click. The format is not touched by a single character — the lines lie where they
 * lay, the parse has only remembered whose they are.
 *
 * The idea is from markmap, but the binding is different: there the map is one and
 * a note sits on the nearest node, while for us a document is blocks, and "the
 * paragraph after the list" belongs to the whole diagram, not to its last item.
 */

const noteBox = document.createElement('div')
noteBox.className = 'mm-note'
host.appendChild(noteBox)

/** Which block is open now; needed so that a second click damps the window. */
let noteAt: number | null = null

/**
 * The same window shows the hints, and they belong to no block. A number out of
 * the document's range rather than a second flag: everything that closes the
 * window — Esc, a press outside — already looks at `noteAt` alone, and a second
 * flag would have to be remembered in all those places.
 */
const HELP_NOTE = -1

/**
 * A note is a piece of markdown rather than a line. There is no full parse here and
 * no need for one: paragraphs and code blocks cover almost everything that ends up
 * in notes, while a table or a quote stays as lines with inline markup — readable.
 */
function noteHtml(src: string): string {
	const lines = src.split('\n')
	const out: string[] = []
	let i = 0
	while (i < lines.length) {
		if (/^```/.test(lines[i]!.trim())) {
			i++
			const body: string[] = []
			while (i < lines.length && !/^```/.test(lines[i]!.trim())) body.push(lines[i++]!)
			if (i < lines.length) i++
			out.push(`<pre>${escapeHtml(body.join('\n'))}</pre>`)
			continue
		}
		const para: string[] = []
		while (i < lines.length && lines[i]!.trim() && !/^```/.test(lines[i]!.trim())) para.push(lines[i++]!)
		while (i < lines.length && !lines[i]!.trim()) i++
		if (para.length) out.push(`<p>${para.map((l) => renderInline(l)).join('<br>')}</p>`)
	}
	return out.join('')
}

function hideNote() {
	noteAt = null
	noteBox.classList.remove('on')
	noteBox.textContent = ''
}

function showNote(i: number, anchor: HTMLElement) {
	if (noteAt === i) {
		hideNote()
		return
	}
	const note = doc.blocks[i]?.note
	if (!note) return
	noteAt = i
	showPopover(noteHtml(note), anchor)
}

/**
 * A window by a button. A block's note and a sticky's cropped body are shown by one
 * and the same window: the person's question is one — "show what did not fit".
 */
function showPopover(html: string, anchor: HTMLElement) {
	noteBox.innerHTML = html
	noteBox.classList.add('on')
	// The place is computed by the same `place` as the menu's: a window by a lower
	// button must not go off the screen, and there is no reason to decide that twice.
	const r = anchor.getBoundingClientRect()
	const m = noteBox.getBoundingClientRect()
	const p = placeBox(
		{ x: r.x, y: r.y, w: r.width, h: r.height },
		{ w: m.width, h: m.height },
		{ w: window.innerWidth, h: window.innerHeight }
	)
	noteBox.style.left = `${p.x}px`
	noteBox.style.top = `${p.y}px`
}

view.onBlockNote = (i, el) => showNote(i, el)

// A press outside closes the window. We listen on capture: the headings' layer
// damps the bubbling, or a click on a neighbouring heading would not close it.
document.addEventListener(
	'pointerdown',
	(e) => {
		const t = e.target as HTMLElement
		if (noteAt === null || noteBox.contains(t) || t.classList.contains('mm-note-dot')) return
		// The button that opened the window must not close it from outside: the press
		// would land here first, and the command's own toggle would open it again.
		if (t.closest('[data-cmd="help"]')) return
		hideNote()
	},
	true
)

/**
 * A diagram's name is edited in place, like a document's name in the library: the
 * browser's window intercepts the focus and tears the selection, and `prompt` on
 * top of that cannot be cancelled on a phone.
 */
function renameBlockAt(el: HTMLElement, b: Block) {
	const input = document.createElement('input')
	input.value = b.title
	input.spellcheck = false
	el.replaceChildren(input)
	input.focus()
	input.select()
	let closed = false
	const finish = (save: boolean) => {
		if (closed) return
		closed = true
		const next = input.value.trim()
		if (save && next && next !== b.title) mutate(() => setBlockTitle(doc, b, next))
		// Otherwise the caption is simply drawn again — the field was its stand-in.
		else view.relayout(false, false)
	}
	input.addEventListener('keydown', (e) => {
		e.stopPropagation()
		if (e.key === 'Enter') finish(true)
		else if (e.key === 'Escape') finish(false)
	})
	input.addEventListener('blur', () => finish(true))
}

/**
 * What can be done with the selected nodes. One list for two surfaces: the "…" in
 * the panel and the right click are one and the same question asked in two ways.
 * A diagram's own properties do not come here: they are by its heading.
 */
function nodeMenu(withDelete: boolean, n: Node, b: Block): MenuItem[] {
	const items: MenuItem[] = []
	// Folding a branch lives here rather than as a button on the panel: why — in
	// `panel.ts`. By a word it also names itself, while a button was named by a mark
	// that when folded was the same plus as "add".
	if (b.kind === 'mindmap' && n.children.length) {
		items.push({
			kind: 'cmd',
			id: 'fold',
			title: n.collapsed ? 'Unfold the branch' : 'Fold the branch',
			hint: 'Space',
		})
		items.push({ kind: 'rule' })
	}
	items.push(
		{ kind: 'cmd', id: 'edit', title: 'Edit', hint: 'F2' },
		{ kind: 'cmd', id: 'copy', title: 'Copy', hint: '⌘C' },
		{ kind: 'cmd', id: 'dup', title: 'Duplicate', hint: '⌘D' }
	)
	if (withDelete) {
		items.push({ kind: 'rule' })
		items.push({ kind: 'cmd', id: 'del', title: 'Delete', hint: '⌫', danger: true })
	}
	return items
}

/*
 * The right click is not a separate surface but a short path to those already
 * assembled: on a node the same opens as in "…", on empty canvas the same as in
 * "Add". That is why there is almost no code here.
 */
canvas.addEventListener('contextmenu', (e) => {
	// While text is being edited the browser's menu is more useful: it has the dictionary.
	if (busyTyping()) return
	e.preventDefault()
	const at = { x: e.clientX, y: e.clientY, w: 0, h: 0 }
	const id = view.nodeAt(e.clientX, e.clientY)
	const n = id ? nodeById(id) : null
	if (!n) {
		// The right click has named the place already, and a sheet stands right in
		// it: asking for a second press after it would mean forgetting where the
		// click was. A second press is needed only by the rail's button — it has no
		// place of its own (see `aimSticky`).
		const spot = { x: e.clientX, y: e.clientY }
		openMenu(
			at,
			[...TEMPLATES.map(([tid]) => itemOf(`new:${tid}`)), itemOf('new:image')],
			(p) => {
				if (p.id === 'new:sticky') putSticky(spot)
				else if (p.id === 'new:image') void pickPicture(spot)
				else onPick(p)
			}
		)
		return
	}
	// A click on a node outside the selection selects it: otherwise it is unclear
	// what the menu is about.
	if (!selection.includes(n)) select(n)
	const b = blockOf(n)
	if (b) openMenu(at, nodeMenu(true, n, b), (p) => onFoldPick(p, n, b, at))
})

/**
 * The panel over the selection. `clear` are the rectangles it must not cover — the
 * caption of the block the selection lies in, the "plus" above a node, the name of
 * a line.
 *
 * The panel stands above the topmost chosen node, and a block's caption stands
 * above its topmost node too: on the first node of any diagram the two want one and
 * the same strip of screen. A covered caption is a block whose menu cannot be
 * opened at all — neither renaming it nor deleting it. Measured on a map's root:
 * the caption at y 237…258 under the panel at y 218…252, and `elementFromPoint` in
 * the middle of the caption answered with the panel.
 */
function place(cxPx: number, cyPx: number, clear: (DOMRect | null | undefined)[] = []) {
	ctx.classList.add('on')
	const r = ctx.getBoundingClientRect()
	// The panel keeps within the canvas rather than the window: the open markdown
	// editor takes part of the window, and the panel has no business there.
	const area = canvas.getBoundingClientRect()
	const x = Math.max(area.left + 8, Math.min(area.right - r.width - 8, cxPx - r.width / 2))
	let y = Math.max(8, cyPx - r.height - 14)
	// Whatever the panel would cover, it steps over — and after each step it looks
	// again, because the step may have put it over the next thing. Measured on a
	// sheet: the panel stood at y 192…226 while the upper "plus" was 209…223, and
	// `elementFromPoint` at its middle returned a button of the panel. A point one
	// cannot press is worse than one that is not drawn.
	for (let step = 0; step < clear.length; step++) {
		const hit = clear.find(
			(c) => c && y < c.bottom && y + r.height > c.top && x < c.right && x + r.width > c.left
		)
		if (!hit) break
		y = Math.max(8, hit.top - r.height - 6)
	}
	ctx.style.left = `${x}px`
	ctx.style.top = `${y}px`
}

// The panel hangs in screen coordinates, so it follows the camera.
view.onCamera = () => {
	refreshCtx()
	syncZoom()
	syncBack()
}

// ───────────────────────────── the file ──────────────────────────────────────

function load(md: string) {
	history.clear()
	const next = parseDoc(md)
	applyDoc(next, { fit: true })
	applyDocView(next)
}

/**
 * The view set by the document itself overrides what the browser remembers.
 *
 * Only when a document is opened, not on every parse: otherwise a person could not
 * switch the theme on a document that set it — the very next edit of the text would
 * bring everything back. The document says how it was conceived; after that one
 * looks as one likes.
 *
 * This is not written to `localStorage`: the person's choice stays there, and they
 * will come back to it on a document without settings of its own.
 */
function applyDocView(d: Doc) {
	if (d.view.skin) view.setSkin(d.view.skin)
	if (d.view.theme) view.setTheme(d.view.theme)
	if (d.view.grow) {
		view.opts.vertical = d.view.grow === 'v'
		view.relayout(true)
	}
	if (d.view.lines) {
		view.opts.lines = d.view.lines
		view.relayout(true)
	}
}

/**
 * An opened file is in markdown. A foreign outline (OPML, FreeMind) turns into a
 * list, and from there the ordinary parse works with it: this is the import, and it
 * needs no path of its own.
 *
 * The tie to the file breaks, though: we cannot re-read and save back into a
 * foreign format, and will not promise to. The document becomes ours.
 */
function textToMarkdown(name: string, text: string): { md: string; own: boolean } {
	if (!/\.(opml|mm)$/i.test(name)) return { md: text, own: true }
	const roots = parseOutline(text)
	if (!roots.length) return { md: text, own: true }
	// An outline usually has one root that serves as a heading — then we take its
	// name for the document and its children as the list: or the map would be one branch.
	const single = roots.length === 1 && roots[0]!.kids.length > 0
	const title = single ? roots[0]!.text : name.replace(/\.[^.]+$/, '')
	return { md: outlineToMarkdown(single ? roots[0]!.kids : roots, title), own: false }
}

/** What we can read off the disk: the dialog, the drop and the sheet take the same. */
const FILE_KINDS = /\.(md|markdown|opml|mm)$/i

/**
 * What becomes a picture on the canvas. The list is the one `safeSrc` lets into
 * the markup: taking a file we would afterwards refuse to show makes no sense.
 *
 * The type is asked of the file, not of its name: a drop and the clipboard both
 * carry it, and a picture pasted out of a page has no name at all.
 */
const IMAGE_KINDS = /^image\/(png|jpe?g|gif|webp)$/i

/**
 * Choose a file on the disk and read it. One path for everyone who asks for a
 * file: the whole canvas ("Open"), and a single sheet (the fold "Document").
 *
 * Where there is a picker, a handle comes with the file — the live tie to the
 * file on the disk is built on it. Where there is none, an ordinary
 * `<input type=file>` is left, and with it there is only the text: the tie
 * cannot be held, and nobody promises it.
 */
async function pickTextFile(): Promise<{
	name: string
	text: string
	handle: FileSystemFileHandle | null
	seen: number
} | null> {
	const picker = (window as unknown as { showOpenFilePicker?: Function }).showOpenFilePicker
	if (picker) {
		try {
			const [handle] = await picker({
				types: [
					{
						description: 'A map or an outline',
						accept: { 'text/markdown': ['.md', '.markdown'], 'text/xml': ['.opml', '.mm'] },
					},
				],
			})
			const f = await handle.getFile()
			return { name: handle.name, text: await f.text(), handle, seen: f.lastModified }
		} catch {
			return null /* the dialog was closed */
		}
	}
	return new Promise((done) => {
		const input = document.createElement('input')
		input.type = 'file'
		input.accept = '.md,.markdown,.opml,.mm,text/markdown'
		input.onchange = async () => {
			const f = input.files?.[0]
			done(f ? { name: f.name, text: await f.text(), handle: null, seen: f.lastModified } : null)
		}
		// A closed dialog gives no event anywhere except `cancel`, and where there is
		// no `cancel` the promise simply never settles — nobody is waiting on it.
		input.oncancel = () => done(null)
		input.click()
	})
}

async function open() {
	const got = await pickTextFile()
	if (!got) return
	const { md, own } = textToMarkdown(got.name, got.text)
	// With no handle the tie is not held: a save will ask where to put the file.
	// Keeping the former handle would be worse — a save would go into the file
	// opened before this one.
	fileHandle = own ? got.handle : null
	fileName = own ? got.name : `${got.name.replace(/\.[^.]+$/, '')}.md`
	fileSeen = got.seen
	load(md)
	if (!own) flash('The outline has been read; it will be saved as .md')
}

/* ───────────────────────────── a picture as an object ──────────────────────── */

/*
 * A picture on the canvas is a sticky without the paper. The sheet already has a
 * place (`at=`), a size (`w=`/`h=`), the corner grips, the copying and the
 * deleting; a picture needs all of it and none of what makes a sheet a sheet — the
 * paper, the inset, the colour. So in the file it is one value of a key that is
 * already there, `kind=image` beside `kind=sticky`, and in the code it is this
 * section and a handful of styles.
 */

/**
 * The long side of a picture as it goes into the file.
 *
 * A dropped picture is scaled down before it is written, and that is the price of
 * the rule the whole project stands on: the file alone shows the canvas. A
 * four-megabyte photograph becomes about a hundred kilobytes of base64 — such a
 * document still travels whole, the export needs nothing fetched, and tomorrow it
 * asks nothing of the network to be seen again.
 *
 * Sixteen hundred is where the loss stops showing: a picture stands 360 wide on
 * the canvas (`PICTURE_BOX`), and 1600 is four and a half of that — the zoom goes
 * in and finds detail rather than squares.
 */
const PICTURE_SIDE = 1600

/**
 * The long side of a picture's box on the canvas. One and a half stickies: a
 * picture is put down to be looked at, so the default has to be larger than a
 * sheet of text and smaller than a wall. A picture smaller than this keeps its own
 * pixels — enlarging it on the person's behalf would mean inventing detail.
 */
const PICTURE_BOX = 360

/** A file as it is, in one row: for a gif, which a canvas would flatten. */
const asDataUrl = (file: File) =>
	new Promise<string>((done, fail) => {
		const r = new FileReader()
		r.onload = () => done(String(r.result))
		r.onerror = () => fail(new Error('the picture cannot be read'))
		r.readAsDataURL(file)
	})

/**
 * The picture itself: scaled down and re-encoded, as one `data:` row.
 *
 * The scaling goes through a canvas, and the canvas is also what re-encodes — the
 * format costs more room than the pixel count does, so even a small picture is
 * taken through it. Except a gif: a canvas keeps one frame of it, and a still gif
 * is not what was dropped.
 *
 * Where webp cannot be encoded — an older Safari — `toDataURL` quietly gives back
 * a png. That is bigger, and it is right: `safeSrc` lets a png through, while
 * refusing the drop would leave the person with nothing.
 */
async function pictureRow(file: File): Promise<{ src: string; w: number; h: number }> {
	const url = URL.createObjectURL(file)
	try {
		const img = await new Promise<HTMLImageElement>((done, fail) => {
			const el = new Image()
			el.onload = () => done(el)
			el.onerror = () => fail(new Error('the picture cannot be read'))
			el.src = url
		})
		const nw = img.naturalWidth || 1
		const nh = img.naturalHeight || 1
		if (/gif/i.test(file.type)) return { src: await asDataUrl(file), w: nw, h: nh }
		const k = Math.min(1, PICTURE_SIDE / Math.max(nw, nh))
		const w = Math.max(1, Math.round(nw * k))
		const h = Math.max(1, Math.round(nh * k))
		const c = document.createElement('canvas')
		c.width = w
		c.height = h
		const g = c.getContext('2d')
		if (!g) throw new Error('the picture cannot be read')
		g.drawImage(img, 0, 0, w, h)
		return { src: c.toDataURL('image/webp', 0.85), w, h }
	} finally {
		URL.revokeObjectURL(url)
	}
}

/**
 * The file's name as the alt. The brackets and the breaks are taken out: the body
 * is one markdown row, and either of them would end it early.
 */
const pictureAlt = (name: string) =>
	name
		.replace(/\.[^.]+$/, '')
		.replace(/[[\]()\n\r]+/g, ' ')
		.trim()
		.slice(0, 60) || 'A picture'

/**
 * How many pictures the document holds and what it weighs.
 *
 * Said aloud rather than kept quiet about, and said before anything breaks:
 * `mm-doc-<id>` is one value in localStorage, the whole origin gets some five
 * megabytes, and ten scaled pictures are a megabyte and a bit. Ten are fine, a
 * hundred are not — and a person has to learn which of the two this document is
 * while there is still room to decide.
 */
function pictureTally(): string {
	const pics = doc.blocks.filter((b) => b.picture).length
	const kb = Math.max(1, Math.round(serializeDoc(doc).length / 1024))
	return `${pics} ${plural(pics, 'picture', 'pictures')} · ${kb} KB`
}

/**
 * A picture onto this place. One path for the drop and for `⌘V`: the drop knows
 * the place by itself, the clipboard takes the cursor's — and that is the whole
 * difference between them.
 */
async function putPicture(file: File, spot: { x: number; y: number }) {
	let got: { src: string; w: number; h: number }
	try {
		got = await pictureRow(file)
	} catch {
		flash('This picture cannot be read')
		return
	}
	const k = Math.min(1, PICTURE_BOX / Math.max(got.w, got.h))
	const box = { w: Math.max(1, Math.round(got.w * k)), h: Math.max(1, Math.round(got.h * k)) }
	const at = stickySpotAt(spot, box)
	// The size goes into the marker from the file itself, and it has to: the box is
	// then right on the very first frame. Without it the object would stand a line
	// high until the picture decodes, and nothing here listens for that.
	appendBlock(
		`> <!-- mm: kind=image at=${at.x},${at.y} w=${at.w} h=${at.h} -->\n> ![${pictureAlt(file.name)}](${got.src})\n`
	)
	flash(`A picture on the canvas · ${pictureTally()}`)
}

/** The picture out of a drop or out of the clipboard, if there is one there. */
const pictureIn = (files: FileList | undefined | null) =>
	[...(files ?? [])].find((f) => IMAGE_KINDS.test(f.type)) ?? null

/**
 * Choose a picture on the disk.
 *
 * An ordinary `<input type=file>`, and no `showOpenFilePicker` the way the text
 * one has: that picker is taken there for the handle, the live tie to the file,
 * and a picture has nothing to tie. It goes into the document whole, as a `data:`
 * row, and the file it came from is of no further interest to anybody.
 */
function pickImageFile(): Promise<File | null> {
	return new Promise((done) => {
		const input = document.createElement('input')
		input.type = 'file'
		input.accept = 'image/png,image/jpeg,image/gif,image/webp'
		input.onchange = () => done(input.files?.[0] ?? null)
		// A closed dialog gives no event anywhere except `cancel`; the same as in
		// `pickTextFile`, and for the same reason.
		input.oncancel = () => done(null)
		input.click()
	})
}

/**
 * A picture from the disk onto the canvas.
 *
 * The drop and `⌘V` each bring a place of their own; the rail's button has none —
 * the press was on the rail, not on the canvas. So it takes the place `⌘V` takes:
 * where the cursor stands, and the middle of the canvas when the cursor has not
 * been over it. A press on the rail must not send the camera travelling, and this
 * is the whole reason a picture cannot simply be appended the way a block is.
 *
 * The right click knows the place already and passes it: there the rule is the
 * one `aimSticky` is written by — what knows the place does not ask for it.
 */
async function pickPicture(spot?: { x: number; y: number }) {
	const file = await pickImageFile()
	if (!file) return
	const r = canvas.getBoundingClientRect()
	await putPicture(file, spot ?? cursor ?? { x: r.left + r.width / 2, y: r.top + r.height / 2 })
}

/**
 * A file dropped onto the canvas becomes a window sheet in the very place it was
 * dropped. The place has been named by the drop itself, so nothing is asked — the
 * same rule as at the right click: what already knows the place does not ask for
 * it (see `aimSticky`).
 *
 * A dropped picture becomes a picture in that same place, by the section above: a
 * drop names a place, and a place is what a sheet and a picture both have while
 * the rest of the document does not.
 *
 * The whole canvas is not replaced by a drop, and that is a choice: "Open" in the
 * panel is for that, and it says what it does. A drop points at a place, and a
 * place is what only a sheet has.
 *
 * Any file is intercepted, not only one we can read: the browser's own answer to
 * a dropped file is to open it in place of the page, and the canvas would be gone
 * along with the unsaved. Without the same interception on `dragover` the drop
 * does not come at all.
 */
const draggingFile = (e: DragEvent) => [...(e.dataTransfer?.items ?? [])].some((i) => i.kind === 'file')

canvas.addEventListener('dragover', (e) => {
	if (!draggingFile(e)) return
	e.preventDefault()
	if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
})

canvas.addEventListener('drop', (e) => {
	const files = [...(e.dataTransfer?.files ?? [])]
	if (!files.length) return
	e.preventDefault()
	const spot = { x: e.clientX, y: e.clientY }
	// A picture is looked for first: it is the commoner drop, and a `.webp` named
	// like a document would otherwise be read as text.
	const pic = pictureIn(e.dataTransfer?.files)
	if (pic) {
		void putPicture(pic, spot)
		return
	}
	const f = files.find((x) => FILE_KINDS.test(x.name))
	if (!f) {
		flash('A sheet is made out of a .md, an .opml or a .mm; an object, out of a picture')
		return
	}
	void f.text().then((text) => {
		const { md } = textToMarkdown(f.name, text)
		const title = importDoc(md)
		const at = stickySpotAt(spot)
		appendBlock(
			`> <!-- mm: kind=sticky color=${STICKY_DEFAULT} at=${at.x},${at.y} w=${at.w} h=${at.h} embed=yes -->\n> ${docBody(title)}\n`
		)
		flash(`The document "${title}" is in the library; the tie to the file is broken`)
	})
})

/** Give the file to the person. The only way that works everywhere. */
function download(blob: Blob, name: string) {
	const a = document.createElement('a')
	a.href = URL.createObjectURL(blob)
	a.download = name
	a.click()
	URL.revokeObjectURL(a.href)
}

/** The file's name from the document's title: it is looked for by that afterwards. */
function docName() {
	const title = store.lib.docs.find((d) => d.id === store.lib.current)?.title ?? 'diagram'
	return title.replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80)
}

/**
 * Which skin to export in. "As on the screen" by default; the light one is needed
 * more often than it seems: a dark picture in a light document looks like a hole.
 */
const exportSkin = () => prefs.get('exportSkin')

/**
 * Assemble the SVG, temporarily switching the skin if need be.
 *
 * The colours are taken from the computed styles of the live canvas — there is no
 * other source of truth for them and a second one must not be made, it would
 * diverge. So "export in the light one" is literally "switch, take it, put it
 * back"; the person sees a flicker for one frame, but the colours are exactly those
 * on the screen in that skin.
 */
function withSkin<T>(fn: () => T): T {
	const want = exportSkin()
	const was = view.skin
	if (want === 'as-is' || want === was) return fn()
	view.setSkin(want as 'dark' | 'light')
	// Reading the computed style makes the browser apply the class at once.
	void getComputedStyle(canvas).getPropertyValue('--paper')
	try {
		return fn()
	} finally {
		view.setSkin(was)
	}
}

function buildExportSvg(): string {
	return withSkin(() => {
		const paper = getComputedStyle(canvas).getPropertyValue('--paper').trim() || '#ffffff'
		return buildSvg(canvas, view.cam, paper)
	})
}

async function exportImage(kind: 'svg' | 'png') {
	const svg = buildExportSvg()
	if (kind === 'svg') {
		download(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), `${docName()}.svg`)
		flash('SVG exported')
		return
	}
	try {
		const { blob, scale } = await toPng(await inlineImages(svg))
		download(blob, `${docName()}.png`)
		// The scale is named only when it is not the one asked for: a PNG at 0.6×
		// is not the same as at 2×, and a person has the right to know why.
		flash(scale < PNG_SCALE ? `PNG exported at ${times(scale)}× — the browser gives no larger canvas` : 'PNG exported')
	} catch {
		flash('The PNG did not come together — export SVG')
	}
}

/** The scale in a person's words: 0.61 instead of 0.6060865. */
const times = (s: number) => s.toFixed(2).replace(/\.?0+$/, '').replace('.', ',')

/**
 * A PNG into the clipboard. A picture is more often pasted into a chat or a
 * document than put on disk as a file, and through a file this path takes three moves.
 */
async function copyImage() {
	try {
		const { blob, scale } = await toPng(await inlineImages(buildExportSvg()))
		await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
		flash(scale < PNG_SCALE ? `PNG copied at ${times(scale)}× — the browser gives no larger canvas` : 'PNG copied')
	} catch {
		// The browser gives the clipboard only on a person's action and only over https;
		// to keep silent here would mean leaving the person to guess.
		flash('The clipboard is unavailable — export as a file')
	}
}

async function save() {
	const md = serializeDoc(doc)
	if (fileHandle) {
		const w = await fileHandle.createWritable()
		await w.write(md)
		await w.close()
		// Our own write changes the timestamp too; we remember it at once,
		// otherwise the watcher would take it for a foreign edit and re-read the file.
		fileSeen = (await fileHandle.getFile()).lastModified
		flash(`Saved to ${fileName}`)
		return
	}
	download(new Blob([md], { type: 'text/markdown' }), fileName)
	flash('The file has been exported')
}

// ───────────────────────────── the library ───────────────────────────────────

let saveTimer = 0

/**
 * An edit defers the write: while one draws, there is no reason to write to
 * storage on every movement, and losing the work to a reload would be a shame.
 * Half a second of quiet — and the document is in the library.
 */
function touch() {
	clearTimeout(saveTimer)
	saveTimer = window.setTimeout(() => library.save(), 500)
}

const library = new Library(host, store, {
	read: () => serializeDoc(doc),
	open: (md) => load(md),
	resize: (dx) => glidePanel(dx),
	remember: (open) => prefs.setOn('libOpen', open),
	changed: () => syncCrumb(),
})
// Without the glide: at startup the panel is there from the first frame, and the
// fit at the end of the startup already counts the room it has taken.
if (prefs.on('libOpen')) library.toggle(true, false)

/**
 * An open file changes from the outside too: it is edited by the editor a person
 * keeps beside this, or by an agent the .md was given to. Once a second and a half
 * we compare the timestamp and re-read.
 *
 * The camera is not touched meanwhile, and that is the whole point: one sees a
 * foreign edit land in the same place, not the diagram re-fitted to the screen.
 */
let fileSeen = 0
async function watchFile() {
	if (!fileHandle || editing) return
	try {
		const f = await fileHandle.getFile()
		if (!fileSeen || f.lastModified === fileSeen) {
			fileSeen = f.lastModified
			return
		}
		fileSeen = f.lastModified
		const md = await f.text()
		// Our own write comes back as the same text — there is nothing to re-read.
		if (md === serializeDoc(doc)) return
		history.push(doc, 'file')
		applyDoc(parseDoc(md))
		flash(`${fileName} re-read`)
	} catch {
		/* the file was taken away or access withdrawn — we will try on the next round */
	}
}
setInterval(watchFile, 1500)

// ───────────────────────────── ⌘K ────────────────────────────────────────────

/*
 * One field for everything: commands, documents and nodes in one list with groups.
 *
 * It has no logic of its own — and that is the point. The commands are taken from
 * the registry, the documents from the library, the nodes from the open document;
 * ⌘K only shows and calls. So it cannot diverge from the panels: there is nothing to.
 */

interface Entry extends Rankable {
	group: string
	keys?: string
	run: () => void
}

/** How many rows to show in each group: longer, and it is a dump, not a list. */
const CMDK_PER_GROUP = 8
const GROUPS = ['Commands', 'Documents', 'Nodes']

const cmdk = document.createElement('div')
cmdk.className = 'cmdk'
cmdk.innerHTML =
	'<input type="search" placeholder="A command, a document or a node" spellcheck="false">' +
	'<div class="cmdk-list"></div>'
host.appendChild(cmdk)
const cmdkInput = cmdk.querySelector('input')!
const cmdkList = cmdk.querySelector('.cmdk-list')!

let cmdkOpen = false
let cmdkHits: Entry[] = []
let cmdkAt = 0

/** The last five — they are exactly what makes the field fast. */
const recent = (): string[] => prefs.recent()

function remember(id: string) {
	const list = [id, ...recent().filter((x) => x !== id)].slice(0, 5)
	prefs.setRecent(list)
}

function cmdkEntries(): Entry[] {
	const out: Entry[] = []
	for (const c of cmds.all()) {
		// The folds do not go into the list: their contents are in it anyway, row by row.
		if (c.fold || !cmds.usable(c)) continue
		out.push({
			id: `cmd:${c.id}`,
			title: c.title,
			alt: c.alt,
			group: 'Commands',
			keys: c.keys,
			run: () => cmds.run(c.id),
		})
	}
	for (const d of store.lib.docs) {
		if (d.id === store.lib.current) continue
		out.push({ id: `doc:${d.id}`, title: d.title, group: 'Documents', run: () => library.openDoc(d.id) })
	}
	for (const b of doc.blocks) {
		for (const n of b.nodes) {
			if (n.dummy || !n.text.trim()) continue
			out.push({
				id: `node:${n.uid}`,
				title: n.text.split('\n')[0]!.trim(),
				group: 'Nodes',
				keys: b.title,
				run: () => {
					select(n)
					view.reveal({ x: n.x, y: n.y, w: n.w, h: n.h })
				},
			})
		}
	}
	return out
}

function paintCmdk() {
	const q = cmdkInput.value.trim()
	const all = rank(cmdkEntries(), cmdkInput.value, recent())
	const groups: [string, Entry[]][] = []
	const shown = new Set<string>()

	// The recent goes as its own group at the top and only on an empty field: as
	// soon as one starts typing, the order is decided by the match, not by memory.
	if (!q) {
		const last = recent()
			.map((id) => all.find((x) => x.id === id))
			.filter((x): x is Entry => x !== undefined)
		if (last.length) {
			groups.push(['Recent', last])
			for (const e of last) shown.add(e.id)
		}
	}
	for (const g of GROUPS) {
		const part = all.filter((x) => x.group === g && !shown.has(x.id)).slice(0, CMDK_PER_GROUP)
		if (part.length) groups.push([g, part])
	}

	cmdkHits = []
	let html = ''
	for (const [name, part] of groups) {
		html += `<div class="cmdk-head">${name}</div>`
		for (const e of part) {
			const i = cmdkHits.push(e) - 1
			html +=
				`<button data-i="${i}">${escapeHtml(e.title)}` +
				(e.keys ? `<span class="cmdk-keys">${escapeHtml(e.keys)}</span>` : '') +
				'</button>'
		}
	}
	cmdkList.innerHTML = html || '<div class="cmdk-head">Nothing found</div>'
	cmdkAt = 0
	markCmdk()
}

function markCmdk() {
	const btns = [...cmdkList.querySelectorAll('button')]
	btns.forEach((b, i) => b.classList.toggle('at', i === cmdkAt))
	btns[cmdkAt]?.scrollIntoView({ block: 'nearest' })
}

function openCmdk() {
	cmdkOpen = true
	cmdk.classList.add('on')
	cmdkInput.value = ''
	paintCmdk()
	cmdkInput.focus()
}

function closeCmdk() {
	cmdkOpen = false
	cmdk.classList.remove('on')
	cmdkInput.blur()
}

function runCmdk(i: number) {
	const e = cmdkHits[i]
	if (!e) return
	remember(e.id)
	closeCmdk()
	e.run()
}

cmdkInput.addEventListener('input', paintCmdk)
cmdkInput.addEventListener('keydown', (e) => {
	// While the field is open the keys belong to it: otherwise a letter would go off
	// into the canvas as a shortcut — we have been burnt by that with search already.
	e.stopPropagation()
	if (e.key === 'Escape') closeCmdk()
	else if (e.key === 'Enter') runCmdk(cmdkAt)
	else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
		e.preventDefault()
		const n = cmdkHits.length
		if (!n) return
		cmdkAt = (cmdkAt + (e.key === 'ArrowDown' ? 1 : n - 1)) % n
		markCmdk()
	}
})
cmdkList.addEventListener('click', (e) => {
	const b = (e.target as HTMLElement).closest('button')
	if (b) runCmdk(Number(b.dataset.i))
})
document.addEventListener('pointerdown', (e) => {
	if (cmdkOpen && !cmdk.contains(e.target as HTMLElement)) closeCmdk()
})

// ───────────────────────────── the top panel ─────────────────────────────────

/*
 * The top panel is assembled from the registry: a button is a reference to a
 * command rather than a branch in a handler. So the same action will later be shown
 * by the menu, the right click and ⌘K without being written again.
 */

/** What "Skin", "Styling" and the other toggles do — as separate functions. */
/*
 * The top panel is about the document rather than about everything at once. The
 * canvas's view went off into the "View" menu, the file things into "File", the
 * creating of blocks into "+". Each menu row is the same command as a button.
 */

function setSkin(v: 'dark' | 'light') {
	view.setSkin(v)
	prefs.set('skin', v)
}

function setTheme(v: 'card' | 'branch' | 'classic') {
	view.setTheme(v)
	prefs.set('theme', v)
}

/**
 * The tree's direction of growth and the edges' shape are a state of the view
 * rather than a node's property: in markdown they have nowhere to live, and they
 * are remembered beside the theme and the skin. So they live in the "View" menu
 * rather than in the panel over a node, where they caught the eye on every click.
 */
function setGrow(v: 'h' | 'v') {
	view.setTreeShape({ vertical: v === 'v' })
	prefs.set('grow', v)
	refreshCtx()
}

function setLines(v: 'curvy' | 'angular') {
	view.setTreeShape({ lines: v })
	prefs.set('lines', v)
	refreshCtx()
}

function toggleSides() {
	view.opts.twoSided = !view.opts.twoSided
	view.relayout(true)
}

function toggleMinimap() {
	// Two states instead of three: "auto" hides the window anyway when all is seen,
	// and "always" would differ from it only on a small document.
	view.setMinimap(view.miniMode === 'off' ? 'auto' : 'off')
	prefs.set('minimap', view.miniMode)
}

function toggleGrid() {
	snapGrid = !snapGrid
	prefs.setOn('grid', snapGrid)
}

/**
 * A new block is added as text rather than by assembling the model by hand.
 *
 * That way it is by construction expressible in markdown — and that is the only
 * requirement we have of the contents. At the same time the sample shows how a
 * type looks in the source: one edits it rather than guessing.
 */
function appendBlock(md: string): Node | null {
	history.push(doc)
	const next = parseDoc(serializeDoc(doc).replace(/\s+$/, '') + '\n\n' + md)
	applyDoc(next)
	const fresh = next.blocks[next.blocks.length - 1]?.nodes.find((n) => !n.dummy) ?? null
	if (fresh) select(fresh)
	return fresh
}

/**
 * The same, but with "fit everything": the rail's button does not know where the
 * block will stand, and showing it with the camera is the only way not to lose what
 * was created. A sheet under the cursor needs none: it is before the eyes anyway.
 */
function addBlock(md: string) {
	appendBlock(md)
	view.zoomToFit()
}

/** The block samples for "+": a minimal working example of each type. */
const today = new Date().toISOString().slice(0, 10)
const TEMPLATES: [string, string, string][] = [
	['map', 'Map', '## New map\n\n- An idea\n  - The first branch\n  - The second branch\n'],
	[
		'flow',
		'Diagram',
		'## New diagram\n\n```mermaid\nflowchart TD\n  a([Start]) --> b[Step]\n  b --> c{Fork}\n```\n',
	],
	[
		'lanes',
		'Lanes',
		'## Lanes\n\n```mermaid\nflowchart LR\n  subgraph First\n    l1[Step]\n  end\n  subgraph Second\n    l2[Step]\n  end\n  l1 --> l2\n```\n',
	],
	[
		'kanban',
		'Board',
		'## Task board\n\n```mermaid\nkanban\n  Backlog\n    k1[A task]\n  In progress\n  Done\n```\n',
	],
	[
		'sequence',
		'Message exchange',
		'## Message exchange\n\n```mermaid\nsequenceDiagram\n  participant A as Client\n  participant B as Service\n  A ->> B: Request\n  B -->> A: Reply\n```\n',
	],
	[
		'gantt',
		'Work plan',
		`## Work plan\n\n\`\`\`mermaid\ngantt\n  title Plan\n  dateFormat YYYY-MM-DD\n  section Stage\n  The first task :a1, ${today}, 14d\n  The second task :a2, after a1, 10d\n\`\`\`\n`,
	],
	[
		'code',
		'Code block',
		'## Code block\n\n```sh\nnpm run check\n```\n',
	],
	[
		'table',
		'Table',
		'## Table\n\n| What | Why |\n| --- | --- |\n| one | two |\n| three | four |\n',
	],
	[
		'sticky',
		'Sticky',
		// Without a `## heading` of its own: a sticky's name is given by the first line
		// of the body, and a heading above it would be an echo of the same line.
		//
		// The 240 × 240 square is written to the file as numbers rather than left as a
		// default of the code: this is a size the person sees and drags by a corner, and
		// the format is obliged to know about it. The height is a lower bound — more
		// text, and the sheet grows downwards.
		'> <!-- mm: kind=sticky color=mustard w=240 h=240 -->\n> New sticky\n',
	],
	[
		'journey',
		'User journey',
		'## User journey\n\n```mermaid\njourney\n  title The journey\n  section First encounter\n    Arrived: 3: Newcomer\n    Got the hang of it: 5: Newcomer\n```\n',
	],
]

/** The words of a new sheet: in editing and selected at once — replaced at once. */
const STICKY_NEW = 'New sticky'

/**
 * The place of a new sheet by a point on the screen.
 *
 * By its middle under the cursor rather than by a corner: the sheet is 240 × 240,
 * and by a corner it would go off down and right past the place being looked at.
 *
 * Onto the grid when it is on: a drag puts a sheet on the grid, and there is no
 * reason for it to be born off it. Otherwise — whole pixels: the format allows a
 * fraction, but in the file a person has to read it.
 *
 * One rule for everyone who lays a sheet down: the key, a press from the rail and
 * the preview under the cursor. Two rules would have drifted apart on the first
 * day here — and drifted apart in plain sight, because the preview stands next to
 * what will appear.
 */
function stickySpotAt(p: { x: number; y: number }, size?: { w: number; h: number }): Rect {
	const w = view.screenToWorld(p.x, p.y)
	const put = (v: number) => (snapGrid ? Math.round(v / GRID) * GRID : Math.round(v))
	// A sheet is square by default; a picture brings its own box, and it is the box
	// that is centred on the point — otherwise a wide picture would appear to the
	// side of the very place it was dropped onto.
	const box = size ?? { w: STICKY_W.def, h: STICKY_W.def }
	return { x: put(w.x - box.w / 2), y: put(w.y - box.h / 2), w: box.w, h: box.h }
}

/** A sheet onto this place — and straight into editing. */
function putSticky(p: { x: number; y: number }) {
	const at = stickySpotAt(p)
	const made = appendBlock(
		`> <!-- mm: kind=sticky color=${STICKY_DEFAULT} at=${at.x},${at.y} w=${at.w} h=${at.h} -->\n> ${STICKY_NEW}\n`
	)
	if (made) startEdit(made, true)
}

/**
 * A new sheet under the cursor, straight into editing.
 *
 * A key needs no picking of a place: the cursor is over the canvas already, and a
 * sheet is born by one press where it stands. There may be no cursor at all — from
 * a key in a window the mouse has not touched — and then the place is given by the
 * middle of the canvas: it is the one point known to be looked at.
 */
function newSticky() {
	const r = canvas.getBoundingClientRect()
	putSticky(cursor ?? { x: r.left + r.width / 2, y: r.top + r.height / 2 })
}

/**
 * The sheet picked on the rail: it rides along with the cursor until it is put down.
 *
 * We have no "pick a tool and poke" mode and will not have one — why, is written in
 * `rail.ts`'s header — and this is not it. A tool stays switched on and makes a
 * second object, a third, until it is switched off; what is picked here is not a
 * tool but one particular sheet, and the pick lives until the first press.
 *
 * Without this the rail's button lays a sheet into the document's flow, that is at
 * the end of the map, and the camera travels off to show it: a press on the rail is
 * not a place on the canvas, and the button has nowhere else to take a place from.
 * And a sheet always has one: it is not part of the structure, it lies where it was
 * put.
 */
let aiming = false

function aimSticky() {
	aiming = true
	canvas.classList.add('aiming')
	// The cursor may not have been over the canvas yet: then the sheet has nowhere
	// to show itself, and it will show from the very first move.
	if (cursor) view.setSheet(STICKY_DEFAULT, stickySpotAt(cursor), STICKY_NEW)
}

/** Cancelling the pick; `true` — there was a pick, and it has been taken off. */
function stopAiming(): boolean {
	if (!aiming) return false
	aiming = false
	canvas.classList.remove('aiming')
	view.setSheet(null, null)
	return true
}

/**
 * A sheet like it alongside — by the "plus" on the selected one's edge (section 9).
 *
 * "Like it" is the colour, the width and the size of the original, while the height
 * is the one that is seen: the same size was promised, and the sheet could have been
 * stretched by the text. The height goes into the file as a number, and that is not
 * a conclusion from the contents but a choice of size: exactly as the `N` key makes it.
 *
 * Only the body is not carried over: neither the words nor the `embed` marker — a
 * new sheet has in its body not a link to a document but words edited right away.
 *
 * The place is not put on the grid, even when it is on: it is measured from the
 * original's edge by an even gap, and rounding what was measured would mean
 * promising a gap of 24 and giving "wherever it lands". For a sheet with defaults
 * rounding would shift nothing — both 240 and 24 are multiples of the grid's step
 * (a step of 8) — but for a sheet whose width was set by hand (`w=250`) the
 * neighbour must stand the same 24 away, not whatever is left to the nearest point.
 */
function nextSheet(b: Block, side: string) {
	const s: StickySide = side === 't' || side === 'b' || side === 'l' ? side : 'r'
	const w = b.width ?? STICKY_W.def
	const h = clampH(b.bounds.h)
	// The original's edge in whole numbers: the file holds whole ones, the gap is even.
	const from = { x: Math.round(b.bounds.x), y: Math.round(b.bounds.y), w, h: Math.round(b.bounds.h) }
	const taken = drawnBlocks().filter((o) => o !== b).map((o) => o.bounds)
	const at = stickySpot(from, { w, h }, s, taken)
	return { ...at, w, h }
}

/**
 * A preview of the future neighbour — while the cursor is on the "plus" (section 9).
 *
 * For them it is neither a ghost nor a translucent hint: a sheet appears on the
 * canvas at full strength, of the same fill and the same size, in its future place —
 * and at first you take it for one already created. The point is that the
 * neighbour's place is not computed in a straight line from the edge: it steps
 * around what is occupied, and without the preview a press puts the sheet elsewhere.
 *
 * The place is taken by the same `nextSheet` that the creation itself takes it by:
 * there cannot be two rules here.
 */
function showNextSheet(side: string) {
	const b = selected ? blockOf(selected) : null
	if (!b || b.kind !== 'sticky' || !selected) return
	view.setSheet(selected, nextSheet(b, side), STICKY_NEW)
}

function hideNextSheet() {
	view.setSheet(null, null)
}

function newStickyBeside(b: Block, side: string) {
	const n = b.nodes[0]
	if (!n) return
	const { w, h, ...at } = nextSheet(b, side)
	const copy: Block = { ...b, at, width: w, height: h, embed: false, nodes: [{ ...n, text: STICKY_NEW }] }
	const made = appendBlock(`${serializeBlock(copy).join('\n')}\n`)
	if (made) startEdit(made, true)
}

/**
 * A panel button under which its menu unfolds. The search goes over both panels:
 * since the zoom and the steps back moved to the lower one, a menu's anchor is no
 * longer necessarily in the upper.
 */
const anchorOf = (id: string) => host.querySelector(`.bar [data-cmd="${id}"]`)!

/** A menu row from a registry command: the label, the hint and the state come thence. */
function itemOf(id: string): MenuItem {
	const c = cmds.get(id)!
	return { kind: 'cmd', id, title: c.title, hint: c.keys ?? c.hint, on: c.on?.() }
}

/** A choice of one out of several: the value is appended to the command's name. */
function pickOf(id: string, title: string, value: string, options: [string, string][]): MenuItem {
	return { kind: 'pick', id, title, value, options: options.map(([v, t]) => ({ value: v, title: t })) }
}

const onPick = (p: MenuPick) => {
	cmds.run(p.value === undefined ? p.id : `${p.id}:${p.value}`)
	syncBar()
}

/**
 * The document's maps — into OPML, a format understood by XMind, FreeMind,
 * MindManager and Workflowy. Diagrams, boards and the Gantt do not go there: no
 * outline comes of them, and inventing a nesting for them would mean lying.
 */
function exportOpml() {
	const toOutline = (n: Node): Outline => ({ text: n.text, kids: n.children.map(toOutline) })
	const roots: Outline[] = []
	for (const b of doc.blocks) {
		if (b.kind !== 'mindmap' || !b.root) continue
		// A block's heading is the root of its branch: in an outline with several maps
		// there is otherwise no telling where one ends and another begins.
		roots.push({ text: b.title, kids: b.root.children.map(toOutline) })
	}
	if (!roots.length) {
		flash('There are no maps in the document — nothing to build OPML from')
		return
	}
	download(
		new Blob([toOpml(doc.title, roots)], { type: 'text/xml;charset=utf-8' }),
		`${docName()}.opml`
	)
	flash('OPML exported')
}

function setExportSkin(v: Choice<'exportSkin'>) {
	prefs.set('exportSkin', v)
}

// ───────────────────────────── the zoom, the steps, the help ─────────────────

/**
 * The scale is changed about the middle of the canvas rather than about the
 * cursor: a button is pressed with the eyes on the canvas, not on the pointer,
 * and the point the wheel zooms about is the cursor only because the cursor is
 * where one is looking then.
 *
 * The canvas's middle, not the window's: with an open panel they differ by half
 * its width, and the diagram would creep aside on every press.
 */
function zoomBy(factor: number) {
	const r = canvas.getBoundingClientRect()
	view.zoomAt(r.x + r.width / 2, r.y + r.height / 2, factor)
}

/** The scale set outright: a step of the menu, or "to 100%". */
function setZoom(z: number) {
	zoomBy(z / view.cam.z)
}

/** The steps of the zoom menu, in per cent. The row is taken from Whimsical. */
const ZOOM_STEPS = [50, 70, 100, 150, 200]

/** How much the keys and the buttons change the scale in one press. */
const ZOOM_STEP = 1.25

/**
 * The readout in the lower panel. It is written from the camera's own signal and
 * only when the whole per cent has changed: `onCamera` fires on every frame of a
 * pinch and of an inertial pan, and writing into the DOM sixty times a second for
 * the sake of the same "100%" is work for nothing.
 */
let zoomShown = -1

function syncZoom() {
	const el = host.querySelector('[data-cmd="zoom"]')
	if (!el) return
	const pct = Math.round(view.cam.z * 100)
	if (pct === zoomShown) return
	zoomShown = pct
	el.textContent = `${pct}%`
}

function zoomMenu() {
	openMenu(
		anchorOf('zoom'),
		[
			itemOf('fit'),
			itemOf('fitsel'),
			{ kind: 'rule' },
			{
				kind: 'grid',
				id: 'zoom',
				cols: ZOOM_STEPS.length,
				options: ZOOM_STEPS.map((p) => ({
					value: String(p),
					title: `${p}%`,
					// The step that is on now is marked: otherwise the row of per cents
					// says nothing about where one stands.
					on: Math.round(view.cam.z * 100) === p,
				})),
			},
			{ kind: 'rule' },
			itemOf('mini'),
		],
		onPick
	)
}

/**
 * The steps back. Not a "version history": the steps live in memory and die with
 * the tab, and the row of the menu says so by its own wording — it names what the
 * step changed, not when it was.
 *
 * A chosen row is as many undos as it promised. Going back through `undo` rather
 * than by putting the snapshot on at once is deliberate: the redo stack then
 * stays right, and the library documents the steps carry are put back by the same
 * road as always.
 */
function stepsMenu() {
	const steps = history.steps(doc)
	const items: MenuItem[] = steps.length
		? steps.map((s) => ({ kind: 'cmd' as const, id: `back:${s.back}`, title: s.line, hint: s.back === 1 ? 'the last' : `${s.back} back` }))
		: [{ kind: 'head' as const, title: 'There is nothing to go back to yet' }]
	openMenu(anchorOf('steps'), items, (p) => {
		if (!p.id.startsWith('back:')) return onPick(p)
		for (let i = Number(p.id.slice(5)); i > 0; i--) undo()
	})
}

/**
 * The hints. They used to lie in the corner of the canvas for ever — 290 × 349 of
 * a window of 768, that is nearly half its height, and read once. Under a button
 * they are the same text, asked for rather than given; the corner went back to
 * the canvas and the minimap rose into it.
 *
 * On a touch screen the button is not there: there the hints are about gestures,
 * they are shown by themselves and a tap removes them for good.
 */
const HINT_HTML = `
  <b>Map:</b> <kbd>Tab</kbd> child · <kbd>Enter</kbd> sibling · <kbd>Space</kbd> fold ·
  in the “View” menu — the tree’s direction and the edges’ shape<br>
  <b>Diagram:</b> <kbd>Tab</kbd> step · <kbd>1</kbd>–<kbd>7</kbd> shape · drag the circle — an edge ·
  <kbd>⌥</kbd> — distances, <kbd>⌥</kbd>+arrows — a shift, <kbd>⌥⇧</kbd> — by a grid step<br>
  <b>Board:</b> drag a card between the columns<br>
  <b>Gantt:</b> drag a bar — the dates, the right edge — the duration<br>
  <b>Sequence:</b> drag a message up and down — the order<br>
  <b>Selection:</b> <kbd>⇧</kbd>+click — add · <kbd>⇧</kbd>+drag the background — a frame ·
  <kbd>⌘A</kbd> — everything<br>
  <b>Common:</b> right click — the menu · a click on a diagram’s heading — its menu ·
  double click — editing ·
  <kbd>⇧Enter</kbd> a line break, in a sheet and in code an ordinary <kbd>Enter</kbd>
  and <kbd>⌘Enter</kbd> ends the edit ·
  <kbd>Tab</kbd> add · <kbd>⌫</kbd> delete ·
  <kbd>N</kbd> a sheet under the cursor ·
  <kbd>F</kbd> fit · <kbd>⌘</kbd>+wheel — zoom ·
  <kbd>=</kbd> <kbd>-</kbd> <kbd>0</kbd> the scale`

function toggleHelp() {
	if (noteAt === HELP_NOTE) {
		hideNote()
		return
	}
	noteAt = HELP_NOTE
	showPopover(`<div class="hintblk">${HINT_HTML}</div>`, anchorOf('help') as HTMLElement)
}

function fileMenu() {
	openMenu(
		anchorOf('file'),
		[
			itemOf('open'),
			itemOf('save'),
			{ kind: 'rule' },
			itemOf('png'),
			itemOf('svg'),
			itemOf('copy-png'),
			itemOf('opml'),
			pickOf('skin-export', 'Skin', exportSkin(), [
				['as-is', 'as is'],
				['light', 'light'],
				['dark', 'dark'],
			]),
		],
		onPick
	)
}

function viewMenu() {
	openMenu(
		anchorOf('view'),
		[
			pickOf('skin', 'Skin', view.skin, [
				['dark', 'dark'],
				['light', 'light'],
			]),
			pickOf('theme', 'Styling', view.theme, [
				['card', 'cards'],
				['branch', 'branches'],
				['classic', 'classic'],
			]),
			pickOf('grow', 'Tree', view.opts.vertical ? 'v' : 'h', [
				['h', 'sideways'],
				['v', 'downwards'],
			]),
			pickOf('lines', 'Edges', view.opts.lines, [
				['curvy', 'curved'],
				['angular', 'angular'],
			]),
			pickOf('pane', 'Source', paneSide(), [
				['right', 'on the right'],
				['left', 'on the left'],
			]),
			{ kind: 'rule' },
			itemOf('sides'),
			itemOf('mini'),
			itemOf('grid'),
			// The response exists only where there is a vibration motor: on a mouse the row
			// would promise what will not come.
			...(coarse() ? [itemOf('haptics')] : []),
			{ kind: 'rule' },
			itemOf('fit'),
			itemOf('fitsel'),
			itemOf('present'),
		],
		onPick
	)
}

/**
 * The path and the name of the open document, in the upper panel.
 *
 * The hamburger used to open a menu of the recent ones, and that menu was the
 * whole answer to "where am I": the name of the document was nowhere on screen
 * at all — it was on the canvas, as the first heading, and scrolled away with
 * it. Now the hamburger opens the store itself, and the name stands beside it
 * with the project it lies in, as in Whimsical, as in any editor.
 *
 * The project is a button: it opens the panel, where that project is. The name is
 * a button too, and under it is everything one can do to a document — the very
 * rows of the panel's own row menu, asked of the library so that two lists of
 * them do not diverge. The star is the third button and the shortest road back
 * to a document: in a library laid out by projects the two or three one returns
 * to daily are scattered, and walking to them past everything else is work.
 */
function syncCrumb() {
	const el = host.querySelector('.crumb')
	if (!el) return
	const id = store.lib.current
	const m = store.lib.docs.find((d) => d.id === id)
	const project = store.lib.projects.find((p) => p.id === m?.project)
	el.innerHTML = `${
		project ? `<button class="crumb-proj" data-a="crumb-proj" title="In the documents panel">${escapeHtml(project.name)}</button><span class="crumb-sep">/</span>` : ''
	}<button class="crumb-name" data-a="crumb-menu" title="The document’s actions · double click renames">${escapeHtml(
		m?.title ?? 'Untitled'
	)} <span class="caret">▾</span></button><button class="crumb-star${m?.fav ? ' on' : ''}" data-a="crumb-fav" title="${
		m?.fav ? 'Remove the star' : 'Star'
	}">${m?.fav ? '★' : '☆'}</button>`
}

function crumbMenu() {
	const id = store.lib.current
	if (!id) return
	library.menuFor(host.querySelector('.crumb-name')!, id, renameCrumb)
}

/**
 * The name is edited in its own place in the panel, not in a browser window and
 * not in the row of the library: the row may not exist at all — the panel is
 * shut — and `prompt` tears the selection on the canvas and cannot be cancelled
 * on a phone. The same decision as for a diagram's heading and a document's row.
 */
function renameCrumb() {
	const id = store.lib.current
	const btn = host.querySelector('.crumb-name') as HTMLElement | null
	if (!id || !btn) return
	const input = document.createElement('input')
	input.className = 'crumb-edit'
	input.value = store.lib.docs.find((d) => d.id === id)?.title ?? ''
	input.spellcheck = false
	btn.replaceWith(input)
	input.focus()
	input.select()
	let closed = false
	const done = (commit: boolean) => {
		if (closed) return
		closed = true
		const value = input.value.trim()
		if (commit && value) {
			// Renaming rewrites the heading in the text itself, so the open document
			// has to be read again — exactly as the library's own row does it.
			load(store.rename(id, value))
		}
		library.refresh()
		syncCrumb()
	}
	input.addEventListener('keydown', (e) => {
		e.stopPropagation()
		if (e.key === 'Enter') done(true)
		else if (e.key === 'Escape') done(false)
	})
	input.addEventListener('blur', () => done(true))
}

cmds.add(
	// The hamburger is the panel itself and nothing else. It used to open a menu
	// about the panel — a list of the recent ones with a row "the panel" at the
	// bottom — and a button that looks like a store should open the store.
	{
		id: 'lib',
		title: 'Documents',
		keys: '⌘B',
		alt: 'library projects files hamburger',
		on: () => library.shown,
		run: () => library.toggle(),
	},
	{ id: 'new-doc', title: 'New document', alt: 'create file', run: () => library.newDoc() },
	{ id: 'file', title: 'File', fold: true, run: fileMenu },
	{ id: 'open', title: 'Open a file', alt: 'md opml freemind outline import', run: () => void open() },
	{ id: 'save', title: 'Save', keys: '⌘S', run: () => void save() },
	{ id: 'png', title: 'Export PNG', run: () => void exportImage('png') },
	{ id: 'svg', title: 'Export SVG', run: () => void exportImage('svg') },
	{ id: 'copy-png', title: 'Copy PNG', alt: 'clipboard picture', run: () => void copyImage() },
	{ id: 'opml', title: 'Export OPML', alt: 'xmind freemind outline', run: exportOpml },
	{ id: 'skin-export:as-is', title: 'Export as on the screen', run: () => setExportSkin('as-is') },
	{ id: 'skin-export:light', title: 'Export in the light skin', run: () => setExportSkin('light') },
	{ id: 'skin-export:dark', title: 'Export in the dark skin', run: () => setExportSkin('dark') },
	{ id: 'undo', title: 'Undo', keys: '⌘Z', run: () => undo() },
	{ id: 'redo', title: 'Redo', keys: '⌘⇧Z', run: () => redo() },
	{ id: 'view', title: 'View', fold: true, run: viewMenu },
	{ id: 'md', title: '.md code', keys: '⌘\\', alt: 'markdown source', on: () => paneOpen, run: () => setPane(!paneOpen) },
	{
		id: 'cmdk',
		title: 'Commands',
		keys: '⌘K',
		alt: 'search palette',
		run: () => (cmdkOpen ? closeCmdk() : openCmdk()),
	},
	{ id: 'find', title: 'Find in the diagram', keys: '⌘F', alt: 'search find', run: () => openFind(true) },
	{ id: 'skin:dark', title: 'Skin: dark', run: () => setSkin('dark') },
	{ id: 'skin:light', title: 'Skin: light', run: () => setSkin('light') },
	{ id: 'theme:card', title: 'Styling: cards', run: () => setTheme('card') },
	{ id: 'theme:branch', title: 'Styling: branches', run: () => setTheme('branch') },
	{ id: 'theme:classic', title: 'Styling: classic', run: () => setTheme('classic') },
	{ id: 'grow:h', title: 'Tree sideways', run: () => setGrow('h') },
	{ id: 'grow:v', title: 'Tree downwards', run: () => setGrow('v') },
	{ id: 'lines:curvy', title: 'Edges curved', run: () => setLines('curvy') },
	{ id: 'lines:angular', title: 'Edges angular', run: () => setLines('angular') },
	{ id: 'pane:right', title: 'Source on the right', alt: 'markdown side', run: () => setPaneSide('right') },
	{ id: 'pane:left', title: 'Source on the left', alt: 'markdown side', run: () => setPaneSide('left') },
	{ id: 'sides', title: 'Two sides', on: () => view.opts.twoSided, run: toggleSides },
	{ id: 'mini', title: 'Minimap', on: () => view.miniMode !== 'off', run: toggleMinimap },
	{
		id: 'grid',
		title: 'Grid',
		hint: '⌥ — place freely',
		alt: 'snapping',
		on: () => snapGrid,
		run: toggleGrid,
	},
	{ id: 'fit', title: 'Fit everything', keys: 'F', run: () => view.zoomToFit() },
	// The scale. Until now there was not a button of it in the whole interface: the
	// wheel with ⌘ and `F` were all there was, and both have to be known in advance.
	// The keys are Whimsical's own, because they are the ones the fingers already
	// know elsewhere — except their `1` for "fit the content": a digit here belongs
	// to a node's shape, and `F` has done that job since the first day.
	{ id: 'zoom-in', title: 'Zoom in', keys: '= / +', run: () => zoomBy(ZOOM_STEP) },
	{ id: 'zoom-out', title: 'Zoom out', keys: '-', run: () => zoomBy(1 / ZOOM_STEP) },
	{ id: 'zoom-100', title: 'Zoom to 100%', keys: '0', alt: 'reset scale', run: () => setZoom(1) },
	{ id: 'zoom', title: 'The scale', fold: true, alt: 'zoom per cent', run: zoomMenu },
	...ZOOM_STEPS.map((p) => ({ id: `zoom:${p}`, title: `Zoom ${p}%`, run: () => setZoom(p / 100) })),
	{
		id: 'steps',
		title: 'The steps back',
		fold: true,
		hint: 'What the last edits changed; a row goes back to it',
		alt: 'history undo list time machine',
		run: stepsMenu,
	},
	{ id: 'help', title: 'Hints', keys: '⇧?', alt: 'keys shortcuts help', run: toggleHelp },
	{
		id: 'present',
		title: 'Presentation',
		keys: 'P',
		hint: 'Blocks of the document as slides; the arrows page, Esc leaves',
		alt: 'slides presentation talk',
		when: () => drawnBlocks().length > 0,
		run: startPresent,
	},
	{
		id: 'haptics',
		title: 'Response on snapping',
		on: hapticsOn,
		run: () => prefs.setOn('haptics', !hapticsOn()),
	},
	{
		id: 'link-block',
		title: 'Copy a link to the diagram',
		keys: '⌘L',
		alt: 'anchor link',
		when: () => !!selected,
		run: copyBlockLink,
	},
	// The first real `when`s: in a diagram there is nothing to fold, no tree there.
	{
		id: 'fold',
		title: 'Fold the branch',
		keys: 'Space',
		alt: 'unfold expand hide children',
		on: () => !!selected?.collapsed,
		when: () => !!selected?.children.length && blockOf(selected)?.kind === 'mindmap',
		run: () => selected && toggleCollapse(selected),
	},
	{
		id: 'fold-all',
		title: 'Fold all branches',
		when: () => !!selected && blockOf(selected)?.kind === 'mindmap',
		run: () => foldAll(true),
	},
	{
		id: 'unfold-all',
		title: 'Unfold all branches',
		when: () => !!selected && blockOf(selected)?.kind === 'mindmap',
		run: () => foldAll(false),
	},
	{
		id: 'fold-level',
		title: 'Fold deeper than the selected',
		when: () => !!selected && blockOf(selected)?.kind === 'mindmap',
		run: foldToLevel,
	},
	{
		id: 'focus',
		title: 'Focus on the branch',
		keys: '.',
		hint: 'Fold everything aside on the way to the root and fit the branch',
		alt: 'concentrate single branch',
		when: () => !!selected && blockOf(selected)?.kind === 'mindmap',
		run: focusBranch,
	},
	{
		id: 'fold-siblings',
		title: 'Fold the sister branches',
		keys: '⇧Space',
		when: () => !!selected?.parent && blockOf(selected)!.kind === 'mindmap',
		run: foldSiblings,
	},
	{
		id: 'edit-text',
		title: 'Edit the text',
		keys: 'F2',
		alt: 'rename change',
		when: () => !!selected,
		run: () => selected && startEdit(selected, true),
	},
	{
		id: 'duplicate',
		title: 'Duplicate',
		keys: '⌘D',
		alt: 'copy repeat',
		when: () => !!selected,
		run: () => selected && duplicate(selected),
	},
	// It deletes both nodes and an edge: what is selected is what will go. So `when`
	// asks about both selections — an edge has no command of its own.
	{
		id: 'delete',
		title: 'Delete',
		keys: '⌫',
		alt: 'erase remove delete',
		when: () => !!selected || !!selectedEdge || !!selectedLink,
		run: deleteSelection,
	},
	{
		id: 'delete-keep',
		title: 'Delete without breaking the chain',
		keys: '⌘⌫',
		hint: 'The neighbours of the selected will join up',
		alt: 'cut splice',
		when: () => !!selected,
		run: () => selected && deleteKeepingLinks(selected),
	},
	{
		id: 'select-all',
		title: 'Select the whole diagram',
		keys: '⌘A',
		alt: 'all nodes whole',
		run: () => {
			const b = selected ? blockOf(selected) : drawnBlocks()[0]
			if (b) selectMany(b.nodes.filter((n) => !n.dummy))
		},
	},
	// The rail's elements. The action of the first five is one and the same — "the
	// next of the same kind"; only their name and the block they exist in differ. The
	// name here is the content: "add a card" is how it is searched for in ⌘K.
	{
		id: 'add-child',
		title: 'Add a child',
		keys: 'Tab',
		when: () => addRole() === 'child',
		run: () => selected && addElement(selected),
	},
	{
		id: 'flow-next',
		title: 'Add a step',
		keys: 'Tab',
		when: () => addRole() === 'step',
		run: () => selected && addElement(selected),
	},
	{
		id: 'board-card',
		title: 'Add a card',
		keys: 'Tab / Enter',
		when: () => addRole() === 'card',
		run: () => selected && addElement(selected),
	},
	{
		id: 'gantt-task',
		title: 'Add a task',
		keys: 'Tab / Enter',
		when: () => addRole() === 'task',
		run: () => selected && addElement(selected),
	},
	{
		id: 'table-row',
		title: 'Add a row',
		keys: 'Tab / Enter',
		when: () => addRole() === 'row',
		run: () => selected && addElement(selected),
	},
	{
		id: 'seq-actor',
		title: 'Add a participant',
		keys: 'Tab / Enter',
		when: () => addRole() === 'actor',
		run: () => selected && addElement(selected),
	},
	{
		id: 'add-sibling',
		title: 'Add a sibling',
		keys: 'Enter',
		when: () => addRole() === 'child' && !!selected?.parent,
		run: () => selected && addTreeNode(selected, 'sibling'),
	},
	{
		id: 'root-child',
		title: 'Add a branch from the root',
		keys: 'Enter',
		hint: 'A root cannot have a sibling, and Enter adds it a child',
		when: () => addRole() === 'child' && !selected?.parent,
		run: () => selected && addTreeNode(selected, 'child'),
	},
	{
		id: 'flow-branch',
		title: 'Add a branch',
		keys: 'Enter',
		hint: 'From the same predecessors as the selected',
		when: () => addRole() === 'step',
		run: () => selected && addFlowNext(selected, 'parallel'),
	},
	{
		id: 'add-parent',
		title: 'Insert a node above this one',
		keys: '⌥Enter',
		when: () => !!selected?.parent && blockOf(selected)!.kind === 'mindmap',
		run: () => selected && addParent(selected),
	},
	{
		id: 'add-more',
		title: 'Where else to add',
		fold: true,
		when: () => addRole() === 'child' && !!selected?.parent,
		run: () => {
			const at = rail.querySelector('[data-cmd="add-more"]')
			if (at) openMenu(at, [itemOf('add-sibling'), itemOf('add-parent')], onPick)
		},
	},
	// A node's shape by a digit: faster than aiming at the grid of shapes. The digit
	// is the same as the order in the grid — or two records of one thing diverge again.
	...SHAPES.map((sh, i) => ({
		id: `shape:${sh.id}`,
		title: `Shape: ${sh.title.toLowerCase()}`,
		keys: String(i + 1),
		when: () => !!selected && blockOf(selected)?.kind === 'flow',
		run: () => setShape(sh.id),
	})),
	{ id: 'fitsel', title: 'Fit the selected', keys: '⇧F', run: () => fitSelection() },
	{
		id: 'new-sticky',
		title: 'A sheet under the cursor',
		keys: 'N',
		hint: 'Appears where the cursor is, straight into editing',
		alt: 'sticky note new',
		run: newSticky,
	},
	{
		id: 'new:image',
		title: 'Picture',
		hint: 'From the disk; a drop and ⌘V bring one too',
		alt: 'image photo upload insert',
		run: () => void pickPicture(),
	},
	{
		id: 'link-tool',
		title: 'Link two objects',
		hint: 'Press the first object, then the second; from the handle, a drag does the same',
		alt: 'connector arrow join connect relation',
		run: armLink,
	},
	// A sheet is the one template that does not stand in the document's flow: it has
	// a place of its own on the canvas, and the person picks it with a press.
	...TEMPLATES.map(([id, title, md]) => ({
		id: `new:${id}`,
		title,
		hint: id === 'sticky' ? 'Put it down with a press on the canvas' : undefined,
		run: () => (id === 'sticky' ? aimSticky() : addBlock(md)),
	}))
)

/** The order of the panel's buttons; "|" is a group separator. */
const BAR = ['lib', '~crumb', '|', 'file', '|', 'undo', 'redo', '|', 'view', '|', 'cmdk']

/**
 * The lower panel: what the hand reaches for dozens of times an hour.
 *
 * Why a second panel at all, when the upper one scrolls and could hold these too:
 * because the upper one is read, and this one is aimed at. The scale and the undo
 * are not looked for by name, they are pressed — and for that they must be in one
 * place that does not move when a document with a longer name is opened.
 *
 * The row is Whimsical's, minus one button. Theirs has a lightning beside the
 * question mark — their AI and their news; ours would have nothing behind it, and
 * a button that does nothing is worse than an empty place. Their clock is a
 * version history on a server; ours is the steps back in memory, and it is called
 * that.
 */
const BAR_LOW = ['undo', 'redo', '|', 'steps', '|', 'zoom-out', 'zoom', 'zoom-in', '|', 'fit', '|', 'help']

/** The panel's buttons with a mark instead of a label: the label goes into the hint. */
const BAR_ICON: Record<string, string> = {
	lib: '<svg viewBox="0 0 20 20"><path d="M3 5.5h14M3 10h14M3 14.5h14"/></svg>',
	undo: '<svg viewBox="0 0 20 20"><path d="M7.5 6.5h4.5a4 4 0 0 1 0 8H8M7.5 6.5l3-3M7.5 6.5l3 3"/></svg>',
	redo: '<svg viewBox="0 0 20 20"><path d="M12.5 6.5H8a4 4 0 0 0 0 8h4M12.5 6.5l-3-3M12.5 6.5l-3 3"/></svg>',
	steps: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="6.8"/><path d="M10 5.8V10l3 1.8"/></svg>',
	'zoom-out': '<svg viewBox="0 0 20 20"><path d="M4.5 10h11"/></svg>',
	'zoom-in': '<svg viewBox="0 0 20 20"><path d="M10 4.5v11M4.5 10h11"/></svg>',
	fit: '<svg viewBox="0 0 20 20"><path d="M3.5 7.5v-4h4M16.5 7.5v-4h-4M3.5 12.5v4h4M16.5 12.5v4h-4"/></svg>',
	help: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="6.8"/><path d="M8 8.2a2 2 0 1 1 2.6 1.9c-.4.15-.6.45-.6.95v.35M10 14.2v.01"/></svg>',
}

/**
 * One builder for both panels: the difference between them is the row of
 * identifiers, not the way a button is made. A `fold` command gets a caret, an
 * iconless one its label, and the readout of the scale gets neither — its text is
 * the state and is written by `syncZoom`.
 */
function barHtml(ids: string[]): string {
	return ids
		.map((id) => {
			if (id === '|') return '<span class="sep"></span>'
			// The path and the name of the document: not a command and never was one —
			// it is the state of the library rather than a deed it can do.
			if (id === '~crumb') return '<span class="crumb"></span>'
			const c = cmds.get(id)!
			const icon = BAR_ICON[c.id]
			// For a mark the hint is obliged to name the button: it has no label.
			const tip = icon ? [c.title, c.keys].filter(Boolean).join(' ') : (c.hint ?? c.keys)
			const label = escapeHtml(c.title) + (c.fold ? ' <span class="caret">▾</span>' : '')
			const cls = icon ? ' class="icon"' : c.id === 'zoom' ? ' class="num"' : ''
			const body = icon ?? (c.id === 'zoom' ? '100%' : label)
			return `<button data-cmd="${c.id}"${cls}${tip ? ` title="${escapeHtml(tip)}"` : ''}>${body}</button>`
		})
		.join('')
}

const bar = document.createElement('div')
bar.className = 'bar top'
bar.innerHTML = `${barHtml(BAR)}<span class="sep"></span><span class="stat" id="stat"></span>`
host.appendChild(bar)
syncCrumb()

/*
 * The source editor's button stands apart from the panel, at the right end of the
 * screen: that is the edge the editor comes out from, and the button is the handle
 * of the window rather than one more item in a row of commands. It keeps to the
 * canvas's right edge rather than the window's, so an open editor stands beside
 * the button instead of over it. Moved to the other side, the editor leaves the
 * button where it is — by then the hand knows the corner, and a button that
 * travels is a button to look for.
 *
 * The upper panel must not run under it. The panel's width is cut by `--mdw` —
 * the button's own width, measured rather than guessed: ".md code" is as wide as
 * the font makes it, and a number written here would be right for one skin only.
 */
const barMd = document.createElement('div')
barMd.className = 'bar md'
barMd.innerHTML = barHtml(['md'])
host.appendChild(barMd)

const syncMdWidth = () => host.style.setProperty('--mdw', `${Math.ceil(barMd.getBoundingClientRect().width)}px`)
syncMdWidth()
addEventListener('resize', syncMdWidth)

bar.addEventListener('click', (e) => {
	const a = (e.target as HTMLElement).closest('[data-a]') as HTMLElement | null
	if (a?.dataset.a === 'crumb-menu') crumbMenu()
	else if (a?.dataset.a === 'crumb-proj') library.toggle(true)
	else if (a?.dataset.a === 'crumb-fav') {
		const id = store.lib.current
		if (!id) return
		store.setFav(id, !store.lib.docs.find((d) => d.id === id)?.fav)
		library.refresh()
		syncCrumb()
	}
})

// A double click on the name renames it, as in the library's row and as in
// Whimsical, whose menu says so in the row itself. The menu the first click
// opened is shut: a window hanging over the field being edited helps nobody.
bar.addEventListener('dblclick', (e) => {
	if (!(e.target as HTMLElement).closest('[data-a="crumb-menu"]')) return
	closeMenu()
	renameCrumb()
})

/*
 * The lower panel does not stand alone: the way back joins it from the right, and
 * a row holds the two. Standing side by side is a thing of the layout rather than
 * of arithmetic — the panel's width changes with the per cent inside it ("8%" and
 * "100%" are not the same width), and a button placed by a number would drift.
 */
const lowRow = document.createElement('div')
lowRow.className = 'lowrow'
host.appendChild(lowRow)

const barLow = document.createElement('div')
barLow.className = 'bar low'
barLow.innerHTML = barHtml(BAR_LOW)
lowRow.appendChild(barLow)

/**
 * The pressed state of the toggles is visible to the eye: a button that switches
 * something on and says nothing about it makes one check the guess by deed.
 */
function syncBar() {
	for (const el of host.querySelectorAll<HTMLButtonElement>('.bar [data-cmd]')) {
		const c = cmds.get(el.dataset.cmd!)
		el.classList.toggle('on', c?.on?.() === true)
	}
}

/*
 * The rail calls commands by name, and those names lie in two files. A typo must
 * fall at startup rather than at the moment a Gantt task is selected for the first
 * time and emptiness turns out to be in the button's place.
 */
for (const s of [
	{ kind: 'mindmap', hasParent: true },
	{ kind: 'flow', hasParent: false },
	{ kind: 'flow', board: 'swimlane', hasParent: false },
	{ kind: 'board', hasParent: false },
	{ kind: 'gantt', hasParent: false },
	{ kind: 'sequence', hasParent: false },
] satisfies RailSel[]) {
	for (const id of railSlots(s)) {
		if (id !== '|' && !cmds.get(id)) throw new Error(`the rail calls an unknown command ${id}`)
	}
}
paintRail(true)

for (const el of [bar, barLow, barMd]) {
	el.addEventListener('click', (e) => {
		const id = (e.target as HTMLElement).closest('button')?.dataset.cmd
		if (!id) return
		cmds.run(id)
		syncBar()
	})
}

// A press on the summary unfolds the warnings: otherwise their number says
// nothing, and looking for the misunderstood line in the file by eye is work.
bar.addEventListener('click', (e) => {
	const stat = (e.target as HTMLElement).closest('#stat')
	if (!stat || !doc.warnings.length) return
	openMenu(stat, [{ kind: 'head', title: 'The parse did not understand' }, ...doc.warnings.map((w, i) => ({ kind: 'cmd' as const, id: `w${i}`, title: w }))], () => {})
})

// For a finger the keys' hints are useless: it has no keys. The hints about the
// gestures are shown by themselves and a tap removes them for good; the ones
// about the keys live under the question mark of the lower panel (`HINT_HTML`).
const touchHint = document.createElement('div')
touchHint.className = 'hint touch'
touchHint.innerHTML = `
  <b>Canvas:</b> a finger — the pan · two fingers — the scale<br>
  <b>Node:</b> a tap — select · a double tap — editing ·
  a long press — add to the selection<br>
  <b>Background:</b> a long press and a drag — the selection frame<br>
  <b>Edge:</b> drag the circle of the selected node · a double tap on it — the label<br>
  <b>The rest:</b> in the panel over the selected node · a tap on the hint — hide`
host.appendChild(touchHint)

// On a phone the hint takes a sixth of the screen, and reading it once is enough.
// A tap removes it for good — the decision survives a reload.
if (!prefs.on('hint')) touchHint.remove()
touchHint.addEventListener('click', () => {
	touchHint.remove()
	prefs.setOn('hint', false)
})

/*
 * The way back. The canvas has no edges, and a pan can carry the whole document
 * off the screen: what is left is a grid, and nothing on it says which way the
 * work went. The button appears exactly then and does what `F` does — or, when
 * something is chosen, goes to the chosen: the same pair as in tldraw's "back to
 * content" and in FigJam's "recenter". Its place is beside the lower panel, in
 * the row with it: the panel is where the camera is already steered from — the
 * per cent, the scale, "fit everything" — and the way back belongs with them.
 */
const back = document.createElement('button')
back.className = 'back'
back.innerHTML = `${BAR_ICON.fit}<span>Zoom to content</span>`
lowRow.appendChild(back)
back.addEventListener('click', () => cmds.run(selection.length ? 'fitsel' : 'fit'))

/** Shown and hidden by the view's own answer, never by a guess from here. */
function syncBack() {
	back.classList.toggle('on', view.nothingInSight())
}

let flashTimer = 0

function flash(text: string) {
	const stat = document.getElementById('stat')
	// The summary appears together with the top panel, while something can be
	// reported earlier: the library writes the example into storage before there is
	// anywhere to show it. Then the message is lost — but does not drop the startup.
	if (!stat) return
	stat.textContent = text
	// The previous timer is cleared: otherwise a second message in a row would be
	// damped by the remainder of the first, that is flash and vanish.
	clearTimeout(flashTimer)
	flashTimer = window.setTimeout(updateStats, 1600)
}

/*
 * A full quota the storage survives silently — but the person has to be told:
 * otherwise they edit a document that is no longer being saved. First we ask how
 * the startup went (on the first launch the example is written into storage, and
 * there is no summary yet), then we subscribe to further failures.
 */
const NO_ROOM = 'Not saving: there is no room in the browser'

/**
 * What takes the room is almost always the pictures, and the count says that
 * better than advice would: a jam with nine pictures in the document is a
 * different conversation from a jam with none.
 */
const noRoom = () =>
	doc.blocks.some((b) => b.picture) ? `${NO_ROOM} · ${pictureTally()}` : NO_ROOM
if (!store.live) flash(noRoom())
store.onStuck = () => flash(noRoom())

function updateStats() {
	const blocks = drawnBlocks().length
	const nodes = doc.blocks.reduce((a, b) => a + b.nodes.filter((n) => !n.dummy).length, 0)
	const edges = doc.blocks.reduce((a, b) => a + b.edges.length, 0)
	const links = doc.blocks.reduce((a, b) => a + (b.links?.length ?? 0), 0)
	const stat = document.getElementById('stat')
	if (!stat) return
	stat.textContent = `${blocks} ${plural(blocks, 'diagram', 'diagrams')} · ${nodes} ${plural(nodes, 'node', 'nodes')} · ${edges} ${plural(edges, 'edge', 'edges')}`
	// The links are named only when there are any: in a document without them the
	// summary is to stay exactly as it was.
	if (links) stat.textContent += ` · ${links} ${plural(links, 'link', 'links')}`
	// The parse's warnings live where the counters do: this is the same summary about
	// the document. Louder is not allowed — they are not errors, and quieter is
	// impossible: as it is, a misunderstood marker vanishes completely.
	const n = doc.warnings.length
	stat.classList.toggle('warn', n > 0)
	if (n) stat.textContent += ` · ${n} ${plural(n, 'warning', 'warnings')}`
}

/** English count: 1 warning, 2 warnings. */
function plural(n: number, one: string, many: string): string {
	return Math.abs(n) === 1 ? one : many
}

// ───────────────────────────── the markdown panel ────────────────────────────

/**
 * The source editor beside the canvas. The tie is two-way: editing the text
 * redraws the diagram, editing the diagram rewrites the text.
 *
 * Without a loop this works thanks to two things: the text from the document is
 * not written while the field has focus (otherwise the caret would jump on every
 * deferred — it goes not on every letter but when typing has stopped.
 */
const pane = document.createElement('aside')
pane.className = 'mdpane'
pane.innerHTML = `
  <div class="mdpane-grip"></div>
  <div class="mdpane-head"><span>markdown</span><span class="mdpane-acts"><button data-a="side" title="To the other side">⇄</button><button data-a="close" title="Hide">✕</button></span></div>
  <div class="mdpane-mark"></div>
  <textarea spellcheck="false"></textarea>`
host.appendChild(pane)

const ta = pane.querySelector('textarea')!
const paneMark = pane.querySelector('.mdpane-mark') as HTMLElement
let paneWidth = 420
let paneOpen = false
let applyTimer = 0

/**
 * The editor's width. On a phone it takes the whole screen: a strip a third of
 * the width is useless both for the text and for the canvas that is left.
 */
const paneW = () => Math.min(paneWidth, window.innerWidth)

/*
 * The window has a width of its own at all times, open or not: closed, it stands
 * beyond the edge of the screen by exactly this much, and from there it comes
 * out. `--pane`, the other one, is what the canvas and the panels subtract, and
 * it is zero while the window is away — nothing of the canvas is taken by a
 * window that is not there.
 *
 * Away, the window is also out of the keyboard's reach: without `inert` the Tab
 * walks into a field standing off the screen.
 */
host.style.setProperty('--panew', `${paneW()}px`)
pane.toggleAttribute('inert', true)

function setPane(open: boolean) {
	paneOpen = open
	host.style.setProperty('--panew', `${paneW()}px`)
	// Before the width changes, while the canvas still stands as it was: that is
	// where the journey is measured from.
	glidePanel(open ? paneW() : -paneW())
	host.style.setProperty('--pane', open ? `${paneW()}px` : '0px')
	pane.classList.toggle('on', open)
	pane.toggleAttribute('inert', !open)
	// The button at the right edge is the handle of this window: it is lit while the
	// window is out. The panel refreshes itself after a press of its own, and this
	// one is pressed by ⌘\ and by the editor's own cross as well.
	syncBar()
	if (open) syncTextFromDoc(true)
	revealInText()
}

/**
 * A panel — the editor's window, the library — comes out and takes `dx` pixels of
 * the canvas with it; going away it gives them back, and the number is negative.
 * Called before the width itself changes: the canvas is measured as it stands,
 * and the other end of the journey is that measurement less `dx`.
 *
 * The canvas gives up its place by gliding rather than by jumping, and only while
 * a panel is on its way — hence a class, which carries the travelling panel as
 * well, rather than a rule of its own: the width of the canvas also changes when
 * the window is resized and when the phone is turned, and there a glide would be
 * a lag.
 *
 * The camera goes with the canvas — except where one end of the journey leaves
 * the canvas nothing, as a panel covering it whole does on a phone. A width that
 * goes to zero takes the camera with it and does not give it back: the last frame
 * on the way out and the first on the way back are not the same width, and the
 * scale returns off by their ratio. Measured on 375 × 812: the scale 0.35
 * before the window, 0.88 after it had come and gone. So there the camera is not
 * touched at all — there is nothing to keep in sight behind a panel that covers
 * everything.
 */
function glidePanel(dx: number) {
	host.classList.add('pane-glide')
	const wide = canvas.getBoundingClientRect().width
	followCanvas(Math.min(wide, wide - dx) >= 40)
}

/*
 * The canvas changes width — a panel comes out, goes away, or is dragged wider —
 * and what is drawn on it must stay drawn: `keepSeen` recounts the camera, and
 * this loop calls it on every frame of the change rather than once at its end. So
 * the diagram shrinks together with the canvas instead of jumping when the panel
 * has arrived.
 *
 * The loop stops once the width has stood still for a few frames — a glide cut
 * short by a second press ends by itself — and takes the `pane-glide` class off
 * there: the canvas glides for a panel's journey and for nothing else. Watching
 * the width is therefore its duty even when the camera is not to be touched
 * (`refit`), which is why the two are not one thing.
 */
let follow = 0
function followCanvas(refit = true) {
	cancelAnimationFrame(follow)
	const size = () => {
		const r = canvas.getBoundingClientRect()
		return { w: r.width, h: r.height }
	}
	let from = size()
	let still = 0
	const step = () => {
		const to = size()
		if (to.w === from.w && to.h === from.h) {
			if (++still > 3) {
				host.classList.remove('pane-glide')
				return
			}
		} else {
			if (refit) view.refit(from, to)
			from = to
			still = 0
		}
		follow = requestAnimationFrame(step)
	}
	follow = requestAnimationFrame(step)
}

/**
 * Which side of the canvas the editor stands on. The whole move is one class: the
 * styles keep two numbers, `--pane-l` and `--pane-r`, and everything pinned to an
 * edge of the canvas — the panel, the rail, the search, the hint — counts from
 * them. Nothing here has to know about any of it.
 */
function setPaneSide(side: 'left' | 'right') {
	host.classList.toggle('pane-left', side === 'left')
	prefs.set('pane', side)
	// The strip is placed from the field's box, and the field has just moved.
	requestAnimationFrame(() => revealInText())
}

const paneSide = () => (host.classList.contains('pane-left') ? 'left' : 'right')

function syncTextFromDoc(force = false) {
	if (!paneOpen) return
	if (!force && document.activeElement === ta) return
	const md = serializeDoc(doc)
	if (ta.value !== md) ta.value = md
	revealInText()
}

/*
 * The text being typed on the canvas, shown in the window before it is committed.
 *
 * A node under the cursor is not in the document yet: the letters live in the
 * element being edited until the edit ends, and the window would go on showing
 * the text as it was until Enter. So the document is written out WITH the edit in
 * place — the node's own text is swapped for the one on the screen, `serializeDoc`
 * does what it always does, and the swap is undone. The document itself does not
 * change, and nothing here patches a line by hand: what the window shows is
 * exactly what the commit will write, the markers and the indentation included.
 */
function syncTextFromEdit() {
	if (!paneOpen || !editing) return
	const { node, edge, el, lib } = editing
	// A window sheet is edited in place, but the text belongs to another file: this
	// document holds the link to it and not a line of what is being typed.
	if (lib) return
	const text = tidyEdit(editedText(el))
	const was = node ? node.text : edge?.label
	if (node) node.text = text
	else if (edge) edge.label = text
	const md = serializeDoc(doc)
	if (node) node.text = was ?? ''
	else if (edge) edge.label = was ?? ''
	if (ta.value === md) return
	// Writing into the field puts it back to the top, while the eye is standing
	// where it was.
	const top = ta.scrollTop
	ta.value = md
	ta.scrollTop = top
	revealInText()
}

/*
 * The tie to the canvas the other way round: a press on an object takes the
 * source to its line.
 *
 * Where the object lies is counted off the FIELD'S OWN TEXT rather than off
 * `doc.lines`. The document on the canvas is edited in place — a sheet dragged,
 * a word retyped — while its line numbers stay as the last parse left them, and
 * by the second drag they would point at a neighbour. The text in the field, on
 * the other hand, is rewritten whole on every change. So it is parsed anew, the
 * objects are found in it by `uid` — which survives a re-parse, that is what it
 * exists for — and the answer is exact for the very text the strip will lie on.
 *
 * Counted once per text and kept until the text changes: a press must not cost a
 * parse of the whole document.
 */
let lineOf: Map<string, number> | null = null
let lineOfText: string | null = null
/** The row of the text the canvas is standing on; null — none is marked. */
let markLine: number | null = null

function srcLineMap(): Map<string, number> {
	if (lineOf && lineOfText === ta.value) return lineOf
	const map = new Map<string, number>()
	for (const b of parseDoc(ta.value).blocks) {
		// Not every parser gives a node a line of its own — in a table or a Gantt a
		// cell really has none. Then the block answers for it: its heading if it has
		// one, else its first line. Landing on the block is not landing on the node,
		// but it is the right page of the file, and that is the whole promise here.
		const fallback = b.srcTitle >= 0 ? b.srcTitle : b.srcStart
		for (const n of b.nodes) map.set(n.uid, n.srcLine ?? fallback)
	}
	lineOf = map
	lineOfText = ta.value
	return map
}

/**
 * The strip onto the line of what is selected, and the line into view.
 *
 * The focus stays on the canvas, deliberately. Moving it into the field would
 * mean the next ⌫ or Tab lands in the text instead of on the diagram — and a
 * press on an object is not a request to start typing. A field without focus does
 * not paint its selection anywhere, so the row is painted by a strip of our own;
 * the selection is set all the same, so that clicking into the text afterwards
 * continues from the very line one was standing on.
 */
function revealInText() {
	if (!paneOpen) {
		markLine = null
		paneMark.classList.remove('on')
		return
	}
	// Not while the person is typing: that typing is what re-selects the node on
	// the canvas, and the caret would jump out from under their hands.
	if (document.activeElement === ta) return
	const line = selected ? srcLineMap().get(selected.uid) : undefined
	if (line === undefined) {
		markLine = null
		placeMark()
		return
	}
	const rows = ta.value.split('\n')
	const from = rows.slice(0, line).reduce((a, l) => a + l.length + 1, 0)
	ta.setSelectionRange(from, from + (rows[line]?.length ?? 0))
	markLine = line
	// The field does not scroll itself without focus, so the row is brought into
	// view by hand — to the middle, not to an edge: an edge says nothing about what
	// is around the line. A row already in sight is left alone: a press on a
	// neighbour must not shuffle the text under the eye.
	const m = markMetrics()
	const top = m.pad + line * m.lh
	if (top < ta.scrollTop + m.lh || top > ta.scrollTop + ta.clientHeight - m.lh * 2) {
		ta.scrollTop = Math.max(0, top - ta.clientHeight / 2)
	}
	placeMark()
}

const markMetrics = () => {
	const cs = getComputedStyle(ta)
	return { lh: parseFloat(cs.lineHeight) || 20, pad: parseFloat(cs.paddingTop) || 0 }
}

/**
 * The strip's place: the field's own box, minus how far the text has scrolled.
 *
 * Which row is marked is held apart from whether the strip is visible — the row
 * scrolled out of sight is still the row one is standing on, and scrolling back
 * must bring the strip back rather than leave the field blank for good.
 */
function placeMark() {
	if (markLine === null) {
		paneMark.classList.remove('on')
		return
	}
	const { lh, pad } = markMetrics()
	const y = ta.offsetTop + pad + markLine * lh - ta.scrollTop
	paneMark.classList.toggle('on', y > ta.offsetTop - lh && y < ta.offsetTop + ta.clientHeight)
	paneMark.style.top = `${y}px`
	paneMark.style.height = `${lh}px`
}

ta.addEventListener('scroll', placeMark)

/*
 * The tie the other way round: what the caret stands on in the text is picked out
 * on the canvas.
 *
 * This is the pair of the strip above — there a press on the canvas takes the
 * text to its line, here a caret in the text takes the canvas to its node. The
 * focus stays in the field, deliberately: a click in the text is not a request to
 * leave it. That is also what keeps the two from chasing each other —
 * `revealInText` does nothing while the field has the focus, so the caret is
 * never moved by the selection it has just made itself.
 *
 * A row the document has no node on — an empty line, a fence, a line of its own
 * for a marker — leaves the canvas as it is rather than emptying the selection:
 * the caret walks over such rows on its way, and a selection blinking on and off
 * under the arrow keys helps nobody. A row several nodes answer for — the heading
 * of a table, of a Gantt, of a sequence, where the cells have no line each —
 * picks out all of them, because standing on that row is standing on the block.
 */
let pickTimer = 0
function selectFromText(settled = false) {
	if (!paneOpen || document.activeElement !== ta) return
	// The map of the rows costs a parse of the whole text, and while the text is
	// being typed it is a new text on every letter. A caret that has only moved
	// finds the map ready and is answered at once; after a letter the answer waits
	// for the typing to stop — the same wait the canvas itself keeps.
	if (!settled && lineOfText !== ta.value) {
		clearTimeout(pickTimer)
		pickTimer = window.setTimeout(() => selectFromText(true), 220)
		return
	}
	const rowAt = (at: number) => ta.value.slice(0, at).split('\n').length - 1
	const from = rowAt(ta.selectionStart)
	const to = rowAt(ta.selectionEnd)
	const found: Node[] = []
	for (const [uid, line] of srcLineMap()) {
		if (line < from || line > to) continue
		const n = index().node.get(uid)
		if (n) found.push(n)
	}
	if (!found.length) return
	if (found.length === selection.length && found.every((n, i) => n === selection[i])) return
	selectMany(found)
	// The canvas is not dragged about for a node that is on it already — only one
	// past the edge is brought in, and by as little as it takes. The same `reveal`
	// the search uses, and the same promise the strip keeps in the text: a row
	// already in sight is left where it is.
	const box = union(found.map((n) => ({ x: n.x, y: n.y, w: n.w, h: n.h })))
	if (box) view.reveal(box)
}

/*
 * `selectionchange` is the one event that covers every way a caret moves: a
 * click, an arrow, a drag over the words, ⌘A. It is sent for the whole document,
 * so the first question is whose caret has moved.
 */
document.addEventListener('selectionchange', () => selectFromText())

// While typing in the field the strip says nothing true: the lines move under it,
// and the canvas's selection is being rebuilt by that very typing. On leaving the
// field the row is found anew — by then the text has stopped moving.
ta.addEventListener('focus', () => {
	markLine = null
	placeMark()
})
ta.addEventListener('blur', () => revealInText())

function applyFromText() {
	// We do not touch the camera and do not wipe the canvas: a person types and
	// looks at the same place, the nodes must travel rather than blink.
	const keepUid = selected?.uid ?? null
	applyDoc(parseDoc(ta.value), { animate: true, keepUid })
}

ta.addEventListener('input', () => {
	clearTimeout(applyTimer)
	applyTimer = window.setTimeout(() => {
		history.push(doc, 'md-edit')
		applyFromText()
	}, 220)
})

ta.addEventListener('keydown', (e) => {
	// Tab inside the editor is an indent rather than a move of the focus.
	if (e.key !== 'Tab') return
	e.preventDefault()
	const { selectionStart: a, selectionEnd: b } = ta
	ta.setRangeText('  ', a, b, 'end')
	ta.dispatchEvent(new Event('input'))
})

onSelect = revealInText

pane.querySelector('[data-a="close"]')!.addEventListener('click', () => setPane(false))
pane
	.querySelector('[data-a="side"]')!
	.addEventListener('click', () => setPaneSide(paneSide() === 'left' ? 'right' : 'left'))

// the width handle
const grip = pane.querySelector('.mdpane-grip') as HTMLElement
grip.addEventListener('pointerdown', (e) => {
	grip.setPointerCapture(e.pointerId)
	const move = (ev: PointerEvent) => {
		// The handle lies on the side that faces the canvas, so the width grows the
		// other way on each side: from the window's right edge, or from the editor's
		// own left one, which the library has already pushed aside.
		const raw =
			paneSide() === 'left'
				? ev.clientX - pane.getBoundingClientRect().left
				: window.innerWidth - ev.clientX
		paneWidth = Math.max(260, Math.min(900, raw))
		host.style.setProperty('--panew', `${paneWidth}px`)
		host.style.setProperty('--pane', `${paneWidth}px`)
		// The canvas has just been given a different width, as on opening — and what
		// is on it stays on it the same way.
		followCanvas()
	}
	const up = (ev: PointerEvent) => {
		try {
			grip.releasePointerCapture(ev.pointerId)
		} catch {
			/* there was no capture */
		}
		grip.removeEventListener('pointermove', move)
		grip.removeEventListener('pointerup', up)
	}
	grip.addEventListener('pointermove', move)
	grip.addEventListener('pointerup', up)
})

// ───────────────────────────── startup ───────────────────────────────────────

view.opts.vertical = prefs.get('grow') === 'v'
view.opts.lines = prefs.get('lines')
// The side of the editor is a class and nothing more, so it is put on before the
// first paint: the canvas's edges are computed from it.
host.classList.toggle('pane-left', prefs.get('pane') === 'left')
view.setSkin(prefs.get('skin'))
view.setTheme(prefs.get('theme'))
view.setMinimap(prefs.get('minimap'))
// The first document stands on the canvas bypassing `applyDoc`: at startup the
// camera fits differently than on opening a file, and there is no reason to write
// into storage what has just been read from it. The embeds are resolved here too —
// without this a sticky with a link to another document would show "no such
// document in the library" until the first edit.
resolveEmbeds(doc)
view.setDoc(doc)
// On a phone "fit everything" squeezes nine diagrams to an unreadable size.
// There we open on the first — the rest are two movements of a finger away.
view.zoomToFit(window.innerWidth <= 760 ? 20 : 64, window.innerWidth <= 760 ? drawnBlocks()[0]?.bounds : null)
updateStats()
// The pressed states are painted here rather than where `syncBar` is written: a
// toggle answers out of its own state, and the editor's lives further down the
// file than the panels do. Called there, the editor's button read `paneOpen`
// before the line that creates it and the whole startup fell with it.
syncBar()
// The readout of the scale would otherwise show the "100%" of the markup until the
// first move of the camera, while the fit has already set another scale.
syncZoom()
syncBack()
window.addEventListener('resize', () => {
	// The on-screen keyboard on a phone comes as the same resize. To fit the whole
	// diagram by it means carrying the camera away from the text being edited at
	// that very moment — exactly when it is being looked at.
	if (!editing) view.zoomToFit()
})

/**
 * The keyboard takes the lower half of the screen and covers what is being edited.
 * The visible part of the window the browser gives in visualViewport — by it we
 * shift the camera so the node stays above the keyboard.
 */
window.visualViewport?.addEventListener('resize', () => {
	const vv = window.visualViewport!
	if (!editing) return
	const r = editing.el.getBoundingClientRect()
	const limit = vv.offsetTop + vv.height - 24
	if (r.bottom > limit) view.panBy(0, limit - r.bottom)
})
;(window as unknown as { mm: unknown }).mm = {
	view,
	history,
	get doc() {
		return doc
	},
	load,
}
