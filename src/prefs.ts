/*
 * What the application remembers about the person.
 *
 * Eleven `localStorage` keys sat right in `app.ts` as string literals: the key
 * name was written at the point of reading and once more at the point of
 * writing, the default was repeated next to every read, and the only way to
 * learn what exactly the application remembers about the person was to walk the
 * file searching for the word `localStorage`.
 *
 * Here every setting is declared once: its name, the allowed values and the one
 * the application opens with the first time. A foreign value in storage is not
 * an error — anyone could have put it there — it is simply none of our
 * business: the default takes its place. The old type assertions
 * (`getItem('mm-lines') as 'curvy' | 'angular'`) let such a value through as
 * one of ours.
 *
 * Documents do not belong here, they live in `store.ts`: these are view settings,
 * not content. The line is simple: what is remembered about the canvas, not the
 * diagram.
 */

import type { StorageLike } from './store.ts'

/**
 * Settings chosen from a list. The first value is the one the person sees if they
 * never chose: there is deliberately no separate "default" field — it would have
 * to be kept in step with the list, while the first value cannot drift.
 */
const CHOICE = {
	skin: ['dark', 'light'],
	theme: ['card', 'branch', 'classic'],
	grow: ['h', 'v'],
	lines: ['curvy', 'angular'],
	minimap: ['auto', 'on', 'off'],
	exportSkin: ['as-is', 'light', 'dark'],
	/* Which side of the canvas the source editor stands on. Right by default —
	   that is where it has always stood, and a default that moves under people who
	   never asked is not a default. */
	pane: ['right', 'left'],
} as const

/** Toggles: the value here is the one the application opens with the first time. */
const FLAG = {
	grid: false,
	haptics: true,
	libOpen: false,
	hint: true,
} as const

export type ChoiceKey = keyof typeof CHOICE
export type Choice<K extends ChoiceKey> = (typeof CHOICE)[K][number]
export type FlagKey = keyof typeof FLAG

/**
 * A setting's name and its storage key are one and the same thing written in two
 * conventions: `exportSkin` ↔ `mm-export-skin`. Translated by a rule, not by a
 * table, because a table would drift — exactly the way the keys drifted.
 */
export const keyOf = (name: string) => `mm-${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`

export class Prefs {
	private io: StorageLike

	constructor(io: StorageLike) {
		this.io = io
	}

	get<K extends ChoiceKey>(key: K): Choice<K> {
		const list: readonly string[] = CHOICE[key]
		const v = this.read(key)
		return (v !== null && list.includes(v) ? v : list[0]) as Choice<K>
	}

	set<K extends ChoiceKey>(key: K, value: Choice<K>) {
		this.write(key, value)
	}

	on(key: FlagKey): boolean {
		const v = this.read(key)
		if (v === 'on') return true
		if (v === 'off') return false
		return FLAG[key]
	}

	setOn(key: FlagKey, value: boolean) {
		this.write(key, value ? 'on' : 'off')
	}

	/** Recent commands for ⌘K: identifiers, the freshest first. */
	recent(): string[] {
		try {
			const v = JSON.parse(this.read('cmdRecent') || '[]') as unknown
			return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
		} catch {
			// Corrupted JSON — the same thing as an empty memory.
			return []
		}
	}

	setRecent(ids: string[]) {
		this.write('cmdRecent', JSON.stringify(ids))
	}

	private read(name: string): string | null {
		try {
			return this.io.getItem(keyOf(name))
		} catch {
			return null
		}
	}

	/**
	 * Writing fails in a private window and on a full quota. The setting then lives
	 * until the end of the session, and that is the same decision as in `store.ts`:
	 * remembering nothing is bad, but incomparably better than crashing.
	 */
	private write(name: string, value: string) {
		try {
			this.io.setItem(keyOf(name), value)
		} catch {
			/* nowhere to remember — we will live */
		}
	}
}
