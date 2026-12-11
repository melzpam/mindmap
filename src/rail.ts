/*
 * What the left rail holds: what can be put on the canvas.
 *
 * We once rejected a tool rail — and rightly: in Whimsical an object is created
 * with the mouse, you pick a tool and poke, while for us a node is a line of the
 * file and is born out of structure. But all that followed from this was giving
 * up modes and "put a shape anywhere", not giving up the place itself. Three
 * things can be added to the document — a new block, a new element inside a
 * block, and a link between two objects — and they lived apart: block types in
 * the top panel's dropdown, elements nowhere at all except the Tab and Enter
 * keys, a link only in a gesture nobody was told about.
 *
 * The rail brings them together and answers one question: "what can I add right
 * now". The upper group never changes — a block of any type can always be
 * created, and the type button must stand in one place. The lower one depends on
 * the selection: a child belongs to a map only, a card to a board or a panel of
 * cards. What is
 * not allowed is not there: a grey button takes up the same place and demands an
 * explanation of why it is grey.
 *
 * Between them stands the third thing that can be added, and the only one that
 * belongs to no single block: a link between two objects of the canvas. It was
 * laid by a drag from the selected object's handle and by nothing else — a
 * gesture that works, and that a person who has not been told about it never
 * finds. A hidden feature is no feature, so it got a button; what it did not get
 * is a mode, and the difference is in `armLink`.
 *
 * As with the selection panel, only the rule is here. app.ts draws and executes.
 */

import type { DrawnKind } from './types.ts'

export interface RailSel {
	kind: DrawnKind
	/** The flavour of board; set for lanes too, together with kind: 'flow'. */
	board?: 'kanban' | 'swimlane' | 'journey' | 'story'
	/** The selected node has a parent: so it has a sibling, and a place above it. */
	hasParent: boolean
}

/** Block types in rail order; the tail of the `new:*` command identifier. */
export const BLOCKS = [
	'map',
	'flow',
	'lanes',
	'kanban',
	'sequence',
	'gantt',
	'journey',
	'table',
	'code',
	'sticky',
	// A picture is a sticky without the paper (`kind=image`), so it stands beside
	// the sheet. It is the one button here that opens a file dialog rather than
	// writing a template: a picture cannot be made up, it is brought from outside.
	'image',
] as const

/** The kind of element that gets added inside a block. */
export type AddKind = 'child' | 'step' | 'card' | 'task' | 'actor' | 'row' | 'none'

/**
 * What gets added to this block: both the rail button and what Tab does depend on
 * it. One decision, because it is one question.
 */
export function addKind(s: Pick<RailSel, 'kind' | 'board'>): AddKind {
	// Lanes are a flowchart with subgraphs, but they behave like a board: the next
	// element there is a card in the same lane, not the next step of the flow.
	// In a code block and in a sticky there is nothing to add: each is one whole node.
	if (s.kind === 'code' || s.kind === 'sticky') return 'none'
	if (s.kind === 'table') return 'row'
	if (s.board === 'swimlane' || s.kind === 'board') return 'card'
	// A panel of cards adds a card as well, and for the same reason: its elements
	// stand side by side in a row, with no level below them. Without this the
	// fall-through promised a child — the rail's button, the panel's "+" and Tab
	// were all there, and all three did nothing, because a child is the one thing
	// a panel of cards has nowhere to put.
	if (s.kind === 'cards') return 'card'
	if (s.kind === 'gantt') return 'task'
	if (s.kind === 'sequence') return 'actor'
	if (s.kind === 'flow') return 'step'
	return 'child'
}

/**
 * The rail's button limit. It is vertical, and it runs not into the window width
 * but into the height of the screen.
 *
 * The number was raised from twelve to fourteen when the picture and the link
 * came, and it was raised by measurement rather than by need. A button is 28 px
 * with a gap of 1, a separator 9, the padding and the border 12 in all: fourteen
 * buttons in three groups are 437 px, against a rail that may be as tall as the
 * window less 82. So the whole rail fits a window of 519 px — shorter than any
 * laptop, and the old comment's "the height of a laptop screen" was a guess, not
 * a measurement.
 *
 * Where it is really tight is a phone: a finger's button is 36 px, and fourteen
 * of them are 549 — more than a small phone leaves. The rail has scrolled there
 * since it was written, and that is the price, paid knowingly: a fifteenth
 * button means the group is due to be folded, not that the rail is due to grow
 * longer.
 */
export const LIMIT = 14

export function railSlots(sel: RailSel | null): string[] {
	const out: string[] = BLOCKS.map((b) => `new:${b}`)
	// A link belongs to two objects at once, so it is of neither group: not a type
	// of block, and not an element of the selected one. It is always there, because
	// two objects are always enough for it — and the second of them is named by the
	// press that follows, which the rail cannot foresee.
	out.push('|', 'link-tool')
	if (!sel) return out

	const k = addKind(sel)
	if (k === 'none') return out
	out.push('|')
	if (k === 'child') {
		out.push('add-child')
		// A root has no sibling: it is alone in the block, and no level above it either.
		//
		// The sibling and the parent are hidden by a fold, and that is the price of the
		// tenth block type: there are ten types now, a map added three buttons to them —
		// thirteen in all, and the rail has one rule: a thirteenth button means the
		// group is due to be folded. The junior of the two groups folded, and into it
		// went what has a key: Enter and ⇧Tab work without the rail, while Tab stays in
		// sight, because a child is the most frequent action.
		if (sel.hasParent) out.push('add-more')
	} else if (k === 'step') out.push('flow-next', 'flow-branch')
	else if (k === 'card') out.push('board-card')
	else if (k === 'task') out.push('gantt-task')
	else if (k === 'row') out.push('table-row')
	else out.push('seq-actor')
	return out
}
