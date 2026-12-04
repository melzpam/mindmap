/*
 * The command registry.
 *
 * One and the same action is called from different places: a top-panel button, a
 * menu line, a right click, ⌘K. While the action is written right inside the
 * press handler, there is nowhere else to call it from — and every new place
 * either copies the code or grows its own, slightly different one. The registry
 * turns this around: the action is described once — name, shortcut, when it
 * applies, what it does — and the surfaces only show it.
 *
 * Hence the rule: a command enters the registry after its logic has become a
 * named function. The registry is a list of references, not a place for code.
 */

import { comboName, matchKeys, parseKeys, type KeyPress } from './keys.ts'

export interface Cmd {
	id: string
	/** What it is called for a person: a button label, a menu line, a ⌘K line. */
	title: string
	/**
	 * The shortcut is both a label and a binding at once: the keydown handler finds
	 * the command by this string. Two keys are written with " / ", as `Tab / Enter`.
	 */
	keys?: string
	/** The tooltip under the cursor — when the name does not explain itself. */
	hint?: string
	/** How else the command gets typed in ⌘K: another word, an abbreviation. */
	alt?: string
	/**
	 * When the command does not apply. One that does not apply is neither shown nor
	 * run: a grey button takes the same place and demands an explanation of why.
	 */
	when?: () => boolean
	/** For a toggle: whether it is on right now. */
	on?: () => boolean
	/** The command opens a menu instead of doing a deed: the button needs a "▾". */
	fold?: boolean
	run: () => void
}

export class Cmds {
	private reg = new Map<string, Cmd>()
	/** Who took the key combination — in registration order. */
	private combos = new Map<string, Cmd[]>()

	/**
	 * A repeated identifier is an error, not an overwrite: otherwise two surfaces
	 * would quietly start calling different things under one name.
	 */
	add(...list: Cmd[]) {
		for (const c of list) {
			if (this.reg.has(c.id)) throw new Error(`command ${c.id} is already registered`)
			this.claim(c)
			this.reg.set(c.id, c)
		}
	}

	/**
	 * The key combination behind a command.
	 *
	 * Sharing a key is legitimate: six different "Tab"s live in six different kinds
	 * of block, and `when` sorts them out without an argument. What is not
	 * legitimate is to take a key unconditionally and then add a second command to
	 * it: the second will never get its turn, yet the hint will promise it. The
	 * error here is thrown while the registry is built, that is, on the very first run.
	 */
	private claim(c: Cmd) {
		if (!c.keys) return
		for (const combo of parseKeys(c.keys)) {
			const name = comboName(combo)
			const taken = this.combos.get(name) ?? []
			const always = taken.find((t) => !t.when)
			if (always) throw new Error(`key ${name} already belongs to "${always.id}" unconditionally, ${c.id} will not get it`)
			this.combos.set(name, [...taken, c])
		}
	}

	/** Whose key this is: the first applicable command with such a binding. */
	byKey(e: KeyPress): Cmd | undefined {
		for (const c of this.reg.values()) {
			if (c.keys && matchKeys(c.keys, e) && this.usable(c)) return c
		}
		return undefined
	}

	get(id: string): Cmd | undefined {
		return this.reg.get(id)
	}

	/** All commands in registration order. */
	all(): Cmd[] {
		return [...this.reg.values()]
	}

	usable(c: Cmd): boolean {
		return c.when?.() !== false
	}

	/** Run by identifier. An unknown or inapplicable one does not run. */
	run(id: string): boolean {
		const c = this.reg.get(id)
		if (!c || !this.usable(c)) return false
		c.run()
		return true
	}
}

/** The application's shared registry. A separate class — so tests make their own. */
export const cmds = new Cmds()

/** Everything that can be searched in ⌘K: a command, a document, a node. */
export interface Rankable {
	id: string
	title: string
	/** How else this gets typed: another word, an abbreviation. */
	alt?: string
}

const fold = (s: string) => s.toLocaleLowerCase('ru')

/**
 * How well a string suits the query: 3 — it starts with it, 2 — a word starts
 * with it, 1 — it occurs inside a word, 0 — it does not occur at all.
 *
 * Subsequences ("nd" → "New diagram") are tempting, but on short words they give
 * rubbish: too much matches them.
 */
function score(title: string, q: string): number {
	const t = fold(title)
	const i = t.indexOf(q)
	if (i < 0) return 0
	if (i === 0) return 3
	return /[\s.,:;—–(-]/.test(t[i - 1]!) ? 2 : 1
}

/**
 * The picking and the order for ⌘K. An empty query shows the recent ones — that
 * is exactly what makes the field quick: half the time what is needed is already
 * at the top and nothing has to be typed.
 */
export function rank<T extends Rankable>(items: T[], query: string, recent: string[] = []): T[] {
	const q = fold(query.trim())
	if (!q) {
		const first = recent
			.map((id) => items.find((x) => x.id === id))
			.filter((x): x is T => x !== undefined)
		return [...first, ...items.filter((x) => !first.includes(x))]
	}
	return items
		.map((x, i) => ({
			x,
			i,
			// A match on a synonym must not outrank a match on the name:
			// a person sees the name, not the synonym.
			s: Math.max(score(x.title, q), x.alt ? Math.min(score(x.alt, q), 2) : 0),
		}))
		.filter((r) => r.s > 0)
		.sort((a, b) => b.s - a.s || a.x.title.length - b.x.title.length || a.i - b.i)
		.map((r) => r.x)
}
