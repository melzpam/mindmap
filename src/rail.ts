/*
 * What the left rail holds: what can be put on the canvas.
 *
 * We once rejected a tool rail — and rightly: in Whimsical an object is created
 * with the mouse, you pick a tool and poke, while for us a node is a line of the
 * file and is born out of structure. But all that followed from this was giving
 * up modes and "put a shape anywhere", not giving up the place itself. Exactly
 * two things can be added to the document — a new block and a new element inside
 * a block — and until now both lived apart: block types in the top panel's
 * dropdown, elements nowhere at all except the Tab and Enter keys.
 *
 * The rail brings them together and answers one question: "what can I add right
 * now". The upper group never changes — a block of any type can always be
 * created, and the type button must stand in one place. The lower one depends on
 * the selection: a child belongs to a map only, a card to a board only. What is
 * not allowed is not there: a grey button takes up the same place and demands an
 * explanation of why it is grey.
 *
 * As with the selection panel, only the rule is here. app.ts draws and executes.
 */

export interface RailSel {
	kind: 'mindmap' | 'flow' | 'board' | 'gantt' | 'sequence' | 'table' | 'code' | 'sticky'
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
	if (s.kind === 'gantt') return 'task'
	if (s.kind === 'sequence') return 'actor'
	if (s.kind === 'flow') return 'step'
	return 'child'
}

/**
 * The rail's button limit. It is vertical, and it runs not into the window width
 * but into the height of a laptop screen: a thirteenth button means the group is
 * due to be folded, not that the rail is due to grow longer.
 */
export const LIMIT = 12

export function railSlots(sel: RailSel | null): string[] {
	const out: string[] = BLOCKS.map((b) => `new:${b}`)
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
