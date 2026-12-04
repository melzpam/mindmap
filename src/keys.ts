/*
 * Keys as data.
 *
 * A command in the registry has a shortcut string — `⌘⇧Z`, `⇧Space`, `F2`. While
 * the real binding lived apart, in a long `switch` inside the keydown handler,
 * two records of one thing inevitably drifted: ⌘D, ⌘F, ⌘A and ⌫ worked from the
 * keyboard, but no commands by those names existed in the registry, and ⌘K could
 * not find them.
 *
 * So the `keys` string is the binding. It is parsed here, and the handler in the
 * application stayed single — it asks the registry whose key this is.
 */

/** A press — exactly what is needed from the event. A test needs no browser. */
export interface KeyPress {
	key: string
	metaKey?: boolean
	ctrlKey?: boolean
	shiftKey?: boolean
	altKey?: boolean
}

export interface Combo {
	/** The key in lower case: `d`, `enter`, `f2`, space — ` `. */
	key: string
	/** ⌘ on a Mac, Ctrl elsewhere: no reason to tell them apart, it is one role. */
	mod: boolean
	shift: boolean
	alt: boolean
}

/**
 * A key name brought to one form. Delete and Backspace are the same thing here:
 * on an Apple laptop there is one key, on a full keyboard there are two, and
 * their business is shared — remove what is selected.
 */
function normKey(s: string): string {
	// Space is checked before trimming, otherwise nothing is left of it: the name of
	// this key in the event is a space itself, and `trim` turned it into an empty
	// string. In a shortcut record a space is written as a word, `Space`.
	if (s === ' ') return ' '
	const k = s.trim().toLowerCase()
	if (k === 'space') return ' '
	if (k === '⌫' || k === 'backspace' || k === 'delete') return 'backspace'
	return k
}

/**
 * `⌘⇧Z` → `{ key: 'z', mod: true, shift: true }`. An unparsable string is not a
 * binding: `null` means "show it, but do not listen".
 */
export function parseCombo(keys: string): Combo | null {
	let s = keys.trim()
	let mod = false
	let shift = false
	let alt = false
	for (; s; s = s.slice(1)) {
		if (s[0] === '⌘') mod = true
		else if (s[0] === '⇧') shift = true
		else if (s[0] === '⌥') alt = true
		else break
	}
	return s ? { key: normKey(s), mod, shift, alt } : null
}

/**
 * A shortcut record may name two keys with " / ": on a board and in a Gantt chart
 * "next" is added by both Tab and Enter, and showing both is more honest than
 * keeping quiet about one.
 */
export function parseKeys(keys: string): Combo[] {
	return keys
		.split('/')
		.map(parseCombo)
		.filter((c): c is Combo => c !== null)
}

/** Is this press that very key? Modifiers match exactly: ⌘Z is not ⌘⇧Z. */
export function matchKeys(keys: string, e: KeyPress): boolean {
	return parseKeys(keys).some(
		(c) =>
			normKey(e.key) === c.key &&
			!!(e.metaKey || e.ctrlKey) === c.mod &&
			!!e.shiftKey === c.shift &&
			!!e.altKey === c.alt
	)
}

/**
 * The combination's name — for comparing bindings with each other. `⌘⇧z` and
 * `⇧⌘Z` are one and the same combination written two ways.
 */
export function comboName(c: Combo): string {
	return `${c.mod ? '⌘' : ''}${c.shift ? '⇧' : ''}${c.alt ? '⌥' : ''}${c.key}`
}
