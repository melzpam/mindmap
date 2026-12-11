/**
 * A shared model for both kinds of diagram.
 *
 * A mindmap is a graph whose edges form a tree. An algorithmic diagram is an
 * arbitrary digraph: with merges, cycles and edges across levels. So the model is
 * one, a graph one, and only the layout and the node shapes differ.
 */

export type NodeShape =
	| 'round' // a rectangle with rounding — an ordinary block, a mindmap node
	| 'rect' // a process
	| 'stadium' // start / end
	| 'diamond' // a fork
	| 'parallelogram' // input / output
	| 'circle' // a junction point
	| 'hexagon' // preparation

export type EdgeStyle = 'solid' | 'dashed' | 'thick'

export interface Node {
	id: string
	/**
	 * A stable identifier: it survives a re-parse of the file. For a map it is the
	 * path by child indexes (`b0/1/0`), for a diagram the node's name
	 * (`b1:check`). It is needed so that editing the markdown does not recreate
	 * nodes but drives them to a new place: DOM elements are reused by it and
	 * animation state is carried over.
	 */
	uid: string
	/**
	 * The node's name in the source file (`A`, `check`). The generated `id` is
	 * globally unique and fine for the DOM, but it must not be written back to .md:
	 * the file would change every name on each save, and diffs would be unreadable.
	 */
	key: string
	text: string
	shape: NodeShape
	/** A palette colour name or an arbitrary #rrggbb. Empty — colour by shape. */
	color?: string
	/**
	 * A checkbox node: in the file this is `- [ ]` or `- [x]`, the standard task
	 * list syntax. undefined — an ordinary node, no checkbox at all.
	 */
	checked?: boolean

	/** For trees only: the parent and the children. For diagrams they stay empty. */
	parent: Node | null
	children: Node[]
	collapsed: boolean

	/** The depth (tree) or the layer number (diagram). */
	depth: number
	/** The side relative to the root — for a two-sided mindmap layout. */
	side: -1 | 1
	/** The first-level branch number: the whole subtree's colour comes from it. */
	branch: number
	/** A placeholder node: put on a long edge so it can skirt the layers. */
	dummy: boolean
	/**
	 * The line of the file the node was declared on, counted from zero.
	 *
	 * It is not written anywhere and is not meant to be: it lives exactly as long
	 * as the parse that produced it, like `embedText`. The source editor uses it to
	 * put the caret where the person pressed on the canvas — and since the document
	 * on the canvas is edited in place while its line numbers are not, the editor
	 * parses the text in its own field anew rather than trusting these.
	 *
	 * Not every parser sets it: where a node has no line of its own the editor falls
	 * back to the block's heading or its first line, and that is honest — in a table
	 * or a Gantt a cell really does not have a line to itself.
	 */
	srcLine?: number

	// --- the goal: where the layout put it, in world coordinates ---
	x: number
	y: number
	w: number
	h: number
	/** The subtree's vertical size together with the gaps (tree only). */
	extent: number
	/** The position within a layer — a working field of the layered layout. */
	order: number
	/** A position set by hand. If present — the layout does not touch the node. */
	mx?: number
	my?: number
	/** gantt: the task's bounds in time and its section. */
	ganttStart?: number
	ganttEnd?: number
	ganttSection?: string
	/** gantt: the task's marks — done, active, crit, milestone. */
	ganttTags?: string[]
	/** A board: the row (lane) and column numbers. */
	lane?: number
	col?: number
	/**
	 * A card: the number in the circle. It comes from an ordered list and is not
	 * stored as text — the list itself numbers the items, and a number written into
	 * the text would have to be renumbered by hand after every insertion.
	 */
	badge?: number
	/**
	 * A card: the outline is dashed — the card stands apart from the rest of the row
	 * (something optional, something somebody else's). For an edge the same thing is
	 * `EdgeStyle`; a card has no edge, so this is the only line it has.
	 */
	dash?: boolean
	/** journey: a mood rating of 1–5, the curve is built from it. */
	score?: number

	// --- what is on screen right now; the render and the edge building read this ---
	ax: number
	ay: number
	aw: number
	ah: number
	/** 0 — the node is not there yet or any more, 1 — it is fully shown. */
	alive: number

	// --- where we moved from: a snapshot at the start of the current animation ---
	sx: number
	sy: number
	sw: number
	sh: number
	sAlive: number
}

export interface Edge {
	id: string
	uid: string
	from: Node
	to: Node
	label: string
	style: EdgeStyle
	arrow: boolean
	/** sequence: the message's row number — it sets its height. */
	row?: number
	/** sequence: a message to itself is drawn as a loop. */
	selfLoop?: boolean
	/** The intermediate points the layout placed (placeholder nodes). */
	bend: { x: number; y: number }[]
	/**
	 * A route set by hand. Its own field rather than `bend`, for two reasons: it is
	 * visible which of the two routes is in force, and the layout is free to
	 * overwrite `bend` on every pass — while a hand-made route lives in the file and
	 * survives a reload. The coordinates are in the same system as nodes' `mx`/`my`.
	 */
	hand?: { x: number; y: number }[]
}

export type BlockKind =
	| 'mindmap'
	| 'cards'
	| 'flow'
	| 'sequence'
	| 'gantt'
	| 'board'
	| 'table'
	| 'code'
	| 'sticky'
	| 'links'

/**
 * A kind of block that has nodes on the canvas. A links block has none: it is a
 * set of rows about other blocks, and the panels that ask "what is selected"
 * never see it.
 */
export type DrawnKind = Exclude<BlockKind, 'links'>

/**
 * A link between any two objects of the canvas — two nodes of different
 * diagrams, a sheet and a branch of a map, a whole diagram and a sheet.
 *
 * The ends are kept as the anchor TEXT, not as references to nodes, and that is
 * deliberate. A reference would have to be rebuilt after every parse anyway,
 * while text survives: a block renamed and renamed back finds its link again,
 * and a link whose end has gone for the moment is not a crash but a remark.
 *
 * The address is `findAnchor`'s own — `#block` for a whole block,
 * `#block--node` for a node inside it — so the row is working markdown: on
 * GitHub and in Obsidian it renders as two links one can click.
 */
export interface Link {
	/** Stable across a re-parse: the pair of ends plus the ordinal of a repeat. */
	uid: string
	/** The ends as the file writes them, with the leading `#`. */
	from: string
	to: string
	/** The link text of each end — the row keeps the words a person wrote. */
	fromText: string
	toText: string
	label: string
	style: EdgeStyle
	arrow: boolean
	/**
	 * A head at the near end as well: `<-->` — an exchange rather than a direction.
	 * Mermaid's own token for the same thing, so a reader of the markdown sees what
	 * we see.
	 */
	back?: boolean
	/** A route set by hand, out of the row's trailing marker. */
	hand?: { x: number; y: number }[]
	/**
	 * Where this link stands among those joining the same two boxes: the i-th of n.
	 *
	 * Transient, like `a` and `b`: counted at every resolve, written nowhere. Two
	 * links between one pair — "the request" down and "the answer" up — leave the
	 * same side at the same point, and without this they would lie on top of each
	 * other, one line with two names on it.
	 */
	fan?: { i: number; n: number }
	/** Where the ends resolved to just now; null — the address leads nowhere. */
	a?: { block: Block; node: Node | null } | null
	b?: { block: Block; node: Node | null } | null
}

/**
 * A block's decorations: what is drawn besides nodes and edges — the lifelines of
 * a sequence, the section bands and the time scale of a gantt. The primitives are
 * deliberately simple: the layout fills them, the view simply draws them, knowing
 * nothing about the particular diagram type.
 */
export type Deco =
	| { kind: 'vline'; x: number; y1: number; y2: number; dashed?: boolean; tint?: string }
	| { kind: 'hline'; y: number; x1: number; x2: number; dashed?: boolean; tint?: string }
	| { kind: 'band'; x: number; y: number; w: number; h: number; tone?: 'odd' | 'even'; tint?: string }
	| { kind: 'frame'; x: number; y: number; w: number; h: number; label: string; tint?: string }
	| {
			kind: 'text'
			x: number
			y: number
			text: string
			anchor?: 'start' | 'middle' | 'end'
			/** The technical register: the axes, the row labels, the margins. */
			dim?: boolean
			/** A panel's sub-title: a caption rather than a label of an axis. */
			caption?: boolean
	  }
	/* Points rather than a ready `d` string: otherwise a decoration could not be
	   moved together with its block, the way all the others are moved — and it would
	   travel by a mechanism of its own. What to turn them into is decided by the view. */
	| { kind: 'path'; pts: { x: number; y: number }[]; accent?: boolean }
	| { kind: 'dot'; x: number; y: number; r: number }
export type FlowDirection = 'TD' | 'LR' | 'BT' | 'RL'

/** One block of the document — one diagram on the canvas. */
export interface Block {
	kind: BlockKind
	title: string
	/** The tree's root; for flow — null. */
	root: Node | null
	nodes: Node[]
	edges: Edge[]
	dir: FlowDirection
	/** The block's offset on the canvas: blocks go top to bottom, as in the file. */
	ox: number
	oy: number
	/** The block's bounds after layout, the offset included. */
	bounds: Rect
	/** The map came from a mermaid block, not from a list — so we save it that way. */
	syntax: 'list' | 'mermaid'
	/** The decorations drawn under the nodes. */
	deco: Deco[]
	/**
	 * gantt: the diagram's caption. A panel of cards: its sub-title — the paragraph
	 * written between the marker and the list. It is not written by `serializeBlock`:
	 * the paragraph lies outside the block's lines and the document's own walk
	 * carries it over, the way a note is carried.
	 */
	caption?: string
	/**
	 * A links block: the links themselves. They live on the block rather than on
	 * the document, and for one reason — the file. A block is what `serializeDoc`
	 * walks, what holds its place among the other blocks and what returns its own
	 * lines verbatim when nothing in it changed. A second home on `Doc` would have
	 * had to be kept in step with this one, and a pair like that drifts.
	 */
	links?: Link[]
	/** A code block: the language from the opening fence line, as in the file. */
	lang?: string
	/**
	 * A sticky: a palette colour name. Empty — the default tone. A panel of cards:
	 * the tone of its frame and of the badges on its cards.
	 */
	color?: string
	/**
	 * A sticky: the width in pixels; the height is counted from the text. A panel of
	 * cards: the width of the room its cards share — the cards divide it between
	 * them, so four panels given one `w=` stand as one poster.
	 */
	width?: number
	/**
	 * A sticky: the height in pixels set by hand. This is a lower bound, not an
	 * exact size: text that does not fit pushes the sheet apart. Absent — the height
	 * comes entirely from the text, as it used to.
	 */
	height?: number
	/**
	 * A sticky: the type size from the `STICKY_SIZES` scale, chosen by hand. Absent
	 * — the size is picked by itself. A picked one is not written to the file: it is
	 * computed from the text and the box, and the file holds only what a person chose.
	 */
	size?: number
	/** A sticky: the body is a link to a document, show its contents inside. */
	embed?: boolean
	/**
	 * A sticky that is a picture: in the file `kind=image` instead of
	 * `kind=sticky`, and the body is one markdown picture.
	 *
	 * Not a kind of block of its own, and that is the whole point: a picture on the
	 * canvas is moved, resized by the corners, copied, deleted and carried into the
	 * export — everything a sticky can do already. What it is not is a sheet of
	 * paper, so what the flag takes away is exactly that: the paper, the inset, the
	 * colour and the ceiling on the height. A new kind would have had to earn all
	 * the rest back.
	 */
	picture?: boolean
	/**
	 * The embedded document's text. Not written to the file and not read from it:
	 * the file holds a link, and this is what was found behind that link just now.
	 * So the field lives exactly until the next parse, as befits a hint.
	 */
	embedText?: string
	/**
	 * A place on the canvas set by hand: the block stands where it was put and falls
	 * out of the column of blocks. Absent — it joins the column in its file order.
	 */
	at?: { x: number; y: number }
	/**
	 * The document's text that became neither a node nor a diagram: paragraphs,
	 * quotes, tables, code blocks that are not mermaid. It used to simply not reach
	 * the canvas, although it was kept in the file. Here it is tied to the block it
	 * is written next to, and is shown as a dot by the heading.
	 *
	 * Nothing is written to the file from here: the lines stay where they lay and
	 * get into the write by the document's general walk. So a note costs us not one
	 * new entry in the format.
	 */
	note?: string
	/**
	 * A panel of cards: the label in the left margin and the note in the right one.
	 *
	 * Properties of the panel rather than two sheets placed beside it, and that is
	 * the point: a sheet would have to be moved again after every card added, and
	 * the alignment that carries the meaning would be kept by the eye and lost on
	 * the first edit.
	 */
	rail?: string
	aside?: string
	/** A board: the lane and column headings. An empty array — no such dimension. */
	lanes?: string[]
	columns?: string[]
	/** A board: what kind of board this is — drawing details depend on it. */
	board?: 'swimlane' | 'kanban' | 'journey' | 'story'
	/** A board: the cells' rectangles — a drag target is looked up by them. */
	cells?: Cell[]
	/** gantt: pixels per day and the scale's start — for turning a shift into dates. */
	pxDay?: number
	timeStart?: number
	/** gantt: the block's horizontal offset, taken into account when turning to dates. */
	ganttX0?: number
	/** Laid out by hand: node positions come from the file, not from the algorithm. */
	manual: boolean
	/** The file's source lines — so that only our own piece gets rewritten. */
	srcStart: number
	srcEnd: number
	/**
	 * The `## Heading` line in the source; -1 — the block has no heading of its own
	 * (the name was taken from the document or made up by default).
	 */
	srcTitle: number
	/**
	 * What the block was in the file and what it became after parsing: the lines as
	 * they are and the model's canonical form right after `parseDoc`.
	 *
	 * Writing is poorer than parsing: `serializeBlock` does not know everything
	 * mermaid knows — `after a1` on gantt tasks, column alignment, the shape of an
	 * edge label, `a --> b --> c` chains, the root identifier of a mermaid map. While
	 * the model matches `srcCanon`, nobody has touched the block, and `srcLines` go
	 * into the file verbatim, with all that writing cannot do. Once they diverge the
	 * block was edited, and a new write is produced: that is the price of an edit.
	 *
	 * A block born not from a file (a new diagram from the panel) has no such fields
	 * — there is nothing to write it with but `serializeBlock`. One pasted from the
	 * clipboard does carry them: it was parsed by the same `parseDoc`.
	 */
	srcLines?: string[]
	srcCanon?: string
}

export interface Doc {
	title: string
	blocks: Block[]
	/** The source text — what is not a diagram is kept as it is. */
	lines: string[]
	/**
	 * What the parsing did not understand: an unfit value, an unknown key, a line
	 * with our own marker that did not parse. All of this used to vanish silently —
	 * a person edited the file and never learned that their edit was not accepted.
	 */
	warnings: string[]
	/**
 * The view set by the document itself in the opening `---` block. Optional, and
 * it overrides what the browser remembers: a document is free to say "look at me
 * as a tree going down", but is not obliged to.
	 */
	view: DocView
	/**
	 * The words under the document's `#` heading, when the heading is drawn on the
	 * canvas (`title: canvas`). Without that key there is no lead: the prose stays
	 * what it has always been — the note of the block it introduces.
	 */
	lead?: string
}

/** What a document can say about how to look at it. */
export interface DocView {
	skin?: 'dark' | 'light'
	theme?: 'card' | 'branch' | 'classic'
	/** The tree's direction of growth: sideways or down. */
	grow?: 'h' | 'v'
	lines?: 'curvy' | 'angular'
	/**
	 * Where the document's own heading stands. `crumb` — in the strip above the
	 * canvas, as it always has; `canvas` — over the content itself, with the words
	 * under it, because a poster has a heading of its own.
	 */
	title?: 'crumb' | 'canvas'
}

export interface Cell {
	lane: number
	col: number
	x: number
	y: number
	w: number
	h: number
}

export interface Rect {
	x: number
	y: number
	w: number
	h: number
}

/** A rectangle with no place: the minimap's viewport, the screen, a menu's size. */
export interface Size {
	w: number
	h: number
}

export interface Camera {
	x: number
	y: number
	z: number
}

export interface LayoutOptions {
	/** A tree: the gap between levels. */
	gapX: number
	/** A tree: the gap between siblings. */
	gapY: number
	/** A diagram: the distance between layers (along the flow direction). */
	laneGap: number
	/** A diagram: the distance between nodes within a layer. */
	nodeGap: number
	/** A two-sided mindmap, or one side only. */
	twoSided: boolean
	/** The tree grows down rather than sideways. */
	vertical: boolean
	/** The shape of a map's edges: curves or polylines. */
	lines: 'curvy' | 'angular'
}
