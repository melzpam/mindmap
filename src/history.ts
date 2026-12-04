import { parseDoc, serializeDoc } from './md.ts'
import type { Doc } from './types.ts'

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
	private past: string[] = []
	private future: string[] = []
	private lastKey: string | null = null
	private lastAt = 0
	private limit = 120

	/** Remember the state BEFORE the change. */
	push(doc: Doc, mergeKey?: string) {
		const snap = serializeDoc(doc)
		const now = performance.now()

		if (
			mergeKey &&
			mergeKey === this.lastKey &&
			now - this.lastAt < 1200 &&
			this.past.length > 0
		) {
			this.lastAt = now
			return // a continuation of the same edit — no separate step needed
		}
		if (this.past[this.past.length - 1] === snap) return

		this.past.push(snap)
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

	undo(current: Doc): Doc | null {
		const snap = this.past.pop()
		if (snap === undefined) return null
		this.future.push(serializeDoc(current))
		this.lastKey = null
		return parseDoc(snap)
	}

	redo(current: Doc): Doc | null {
		const snap = this.future.pop()
		if (snap === undefined) return null
		this.past.push(serializeDoc(current))
		this.lastKey = null
		return parseDoc(snap)
	}

	clear() {
		this.past.length = 0
		this.future.length = 0
		this.lastKey = null
	}
}
