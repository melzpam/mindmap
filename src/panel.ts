/*
 * What the panel above the selection holds.
 *
 * The panel was flat: thirty-eight buttons in a row for a diagram with a block
 * selected — a thousand pixels on a thousand-pixel canvas. Not because there are
 * so many capabilities, but because the contents were assembled by gluing strings
 * in place: every new capability appended its own button, with nowhere to stop.
 *
 * Here the contents are data: a list of identifiers where "|" means a separator
 * and `fold:` a fold that opens into a menu. What to draw out of it and what to
 * do on a press is known by `app.ts`; here is only the rule of what to show to
 * whom. The rule is checked with numbers, not with eyes — the main one included:
 * no more than twelve slots.
 */

export interface Sel {
	kind: 'mindmap' | 'flow' | 'board' | 'gantt' | 'sequence' | 'table' | 'code' | 'sticky'
	/** The flavour of board: journey has mood ratings instead of checkmarks. */
	board?: 'kanban' | 'swimlane' | 'journey' | 'story'
	/** How many nodes of the same diagram are selected. */
	count: number
	/** The diagram is on manual layout — "Auto" has something to bring back. */
	manual: boolean
	/** Working with a finger. */
	coarse: boolean
	/** The sticky is a picture: `kind=image`. */
	picture?: boolean
}

/**
 * The limit of visible slots. A thirteenth means it is time to fold a group,
 * not that it is time to widen the panel.
 */
export const LIMIT = 12

export function panelSlots(s: Sel): string[] {
	// Code has almost no panel: a typeface means nothing in it, checkmarks and links
	// even less. What is left is editing and deleting.
	if (s.kind === 'code') return ['edit', '|', 'del']

	// A sticky is a sheet of paper, not a node: in it you edit the text, change the
	// type size, the paper colour and the width. Typeface, checkmarks and shapes have
	// nothing to do with a sheet, and the markup inside is written by hand, as in any markdown.
	//
	// The type size stands as a "− Auto +" step rather than a fold with a scale:
	// theirs is a step too, and what is asked of it is almost always one thing —
	// "a notch bigger", not "exactly 18". Duplicate is in sight rather than in "…",
	// because a sheet has no "…": it never has a branch or children to hide in one.
	// A picture is a sticky without the paper, and the panel loses with the paper
	// everything the paper had: there is no colour to change, no type size to step,
	// and no text to edit — the body is a `data:` row. The box is drawn by the
	// corner grips, the place by a drag; what is left for buttons is the copy and
	// the delete. A short panel here is not a gap but the truth about the object.
	if (s.kind === 'sticky' && s.picture) return ['dup', 'del']

	if (s.kind === 'sticky') {
		// The "Document" fold stands next to editing: both are about what is ON the
		// paper, not about the paper itself. In it a sheet is made a window into a
		// library document, and there it is unlinked again (docs/plan-sticky-md.md).
		return [
			'edit',
			'fold:doc',
			'|',
			'size-',
			'size',
			'size+',
			'|',
			'fold:color',
			'narrower',
			'wider',
			'|',
			'dup',
			'del',
		]
	}

	const flow = s.kind === 'flow'

	// A finger gets bigger buttons on a smaller screen: the typeface moves wholly
	// into the fold, and the freed place is taken by text editing — a double tap
	// works, but it is not visible on the panel, and there is nowhere to learn of it.
	const out = s.coarse ? ['edit', 'fold:text'] : ['bold', 'italic', 'fold:text']
	if (s.kind === 'mindmap') out.push('check', 'fold:color')
	out.push('link')

	if (flow) {
		out.push('|', 'fold:shape', 'fold:color')
		// There is nothing to align while a single node is selected.
		if (s.count >= 2) out.push('fold:arrange')
	}
	if (s.kind === 'gantt') out.push('|', 'tag:done', 'tag:active', 'tag:crit', 'tag:milestone')
	// A mood rating belongs to journey only, and journey is only ever a board:
	// `board` is set for lanes too, and those are a diagram.
	if (s.kind === 'board' && s.board === 'journey') {
		out.push('|', 'score:1', 'score:2', 'score:3', 'score:4', 'score:5')
	}

	out.push('|', 'add')
	// Deleting stays in sight, while duplicating and folding a branch move into "…":
	// both have a key, and both are called for less often. With a finger there would
	// be no other way to delete — there are no keys.
	//
	// The fold was also removed from here by standing next to "+". A minus beside a
	// plus read as the pair "add / remove" and promised to remove what was added,
	// while it removed not a node but the showing of a branch; on a folded node the
	// mark even became a second plus just like it. Folding itself stays: the circle
	// on the node is visible while the node is selected and says more than any
	// button — in numbers, how many nodes are hidden. The panel just keeps clear.
	out.push('del', 'fold:extra')
	return out
}
