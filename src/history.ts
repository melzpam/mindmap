import { parseDoc, serializeDoc } from './md.ts'
import type { Doc } from './types.ts'

/**
 * An edit of a library document that a step of the history also moves.
 *
 * The edit of a window sheet goes into ANOTHER file, and the canvas's snapshot
 * knows nothing of it: on the canvas lies a link, and the link may not have
 * changed by a letter. So the step carries both texts of the document — `before`
 * for the undo, `after` for the redo — and puts them back through the store.
 *
 * Exactly one step and no further, and that is set down deliberately
 * (docs/plan-sticky-md.md): the history of the canvas does not become the history
 * of the library, and to promise more would not be honest.
 */
export interface LibEdit {
	id: string
	before: string
	after: string
}

interface Step {
	snap: string
	/** The library document this step moves as well; absent — the canvas alone. */
	lib?: LibEdit
}

/**
 * History as markdown snapshots.
 *
 * The source of truth is the file's text, so a document snapshot is its .md.
 * Undo = parse that text again. That costs more than a log of inverse
 * operations (a full rebuild instead of a point edit), but it cannot drift
 * apart from the file and needs no inverse written for every command. On
 * documents a person types by hand, the rebuild takes single milliseconds.
 *
 * Snapshots of identical text do not pile up, and consecutive edits to one
 * node's text collapse by merge key — otherwise undo would step letter by letter.
 */
export class History {
	private past: Step[] = []
	private future: Step[] = []
	private lastKey: string | null = null
	private lastAt = 0
	private limit = 120

	/** Remember the state BEFORE the change; `lib` — a document moved along with it. */
	push(doc: Doc, mergeKey?: string, lib?: LibEdit) {
		const snap = serializeDoc(doc)
		const now = performance.now()

		// A step that moves a library document neither merges with a neighbour nor
		// falls away as a repeat: the canvas's text can be the same to the letter
		// while the document behind the link has become another. Both rules here
		// judge by the canvas alone, and about that text they are right.
		if (
			!lib &&
			mergeKey &&
			mergeKey === this.lastKey &&
			now - this.lastAt < 1200 &&
			this.past.length > 0
		) {
			this.lastAt = now
			return // a continuation of the same edit — no separate step needed
		}
		if (!lib && this.past[this.past.length - 1]?.snap === snap) return

		this.past.push({ snap, lib })
		if (this.past.length > this.limit) this.past.shift()
		this.future.length = 0
		this.lastKey = mergeKey ?? null
		this.lastAt = now
	}

	/** Resets merging: the next edit starts a new step. */
	seal() {
		this.lastKey = null
	}

	get canUndo() {
		return this.past.length > 0
	}
	get canRedo() {
		return this.future.length > 0
	}

	/**
	 * A step back. `lib` is the document the step moves: the undo writes its
	 * `before`, the redo its `after` — the writing itself belongs to the one who
	 * holds the store, the history only remembers.
	 */
	undo(current: Doc): { doc: Doc; lib?: LibEdit } | null {
		const step = this.past.pop()
		if (step === undefined) return null
		this.future.push({ snap: serializeDoc(current), lib: step.lib })
		this.lastKey = null
		return { doc: parseDoc(step.snap), lib: step.lib }
	}

	redo(current: Doc): { doc: Doc; lib?: LibEdit } | null {
		const step = this.future.pop()
		if (step === undefined) return null
		this.past.push({ snap: serializeDoc(current), lib: step.lib })
		this.lastKey = null
		return { doc: parseDoc(step.snap), lib: step.lib }
	}

	clear() {
		this.past.length = 0
		this.future.length = 0
		this.lastKey = null
	}
}
