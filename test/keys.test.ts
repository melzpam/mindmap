import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { comboName, matchKeys, parseCombo, parseKeys } from '../src/keys.ts'

test('a combination is parsed into a key and modifiers', () => {
	assert.deepEqual(parseCombo('⌘⇧Z'), { key: 'z', mod: true, shift: true, alt: false })
	assert.deepEqual(parseCombo('⌥Enter'), { key: 'enter', mod: false, shift: false, alt: true })
	assert.deepEqual(parseCombo('F2'), { key: 'f2', mod: false, shift: false, alt: false })
})

test('the space is written as a word and called a space', () => {
	assert.equal(parseCombo('Space')?.key, ' ')
	assert.equal(parseCombo('⇧Space')?.key, ' ')
	assert.deepEqual(parseCombo('⇧Space'), { key: ' ', mod: false, shift: true, alt: false })
	// It has to be checked the other way round too: in an event this key's name is
	// the space itself, and the first `normKey` trimmed it into an empty string. The
	// space worked one way — the record was parsed, the press was not found.
	assert.equal(matchKeys('Space', { key: ' ' }), true)
	assert.equal(matchKeys('⇧Space', { key: ' ', shiftKey: true }), true)
	assert.equal(matchKeys('Space', { key: ' ', shiftKey: true }), false)
})

test('Delete and Backspace are one key: on a laptop there is one', () => {
	assert.equal(parseCombo('⌫')?.key, 'backspace')
	assert.equal(parseCombo('Delete')?.key, 'backspace')
	assert.equal(matchKeys('⌫', { key: 'Delete' }), true)
	assert.equal(matchKeys('⌫', { key: 'Backspace' }), true)
})

test('a line without a key is not a binding: it is shown but not listened for', () => {
	// That way a label like "⌘" or an empty line will not start catching every
	// press with ⌘ in a row.
	assert.equal(parseCombo('⌘'), null)
	assert.equal(parseCombo(''), null)
	assert.deepEqual(parseKeys('⌘'), [])
	assert.equal(matchKeys('⌘', { key: 'd', metaKey: true }), false)
})

test('two keys through " / " give two bindings', () => {
	assert.deepEqual(
		parseKeys('Tab / Enter').map((c) => c.key),
		['tab', 'enter']
	)
	assert.equal(matchKeys('Tab / Enter', { key: 'Tab' }), true)
	assert.equal(matchKeys('Tab / Enter', { key: 'Enter' }), true)
	assert.equal(matchKeys('Tab / Enter', { key: 'Escape' }), false)
})

test('the modifiers are checked exactly, while ⌘ and Ctrl are one role', () => {
	assert.equal(matchKeys('⌘Z', { key: 'z', metaKey: true }), true)
	assert.equal(matchKeys('⌘Z', { key: 'z', ctrlKey: true }), true)
	// ⌘⇧Z is "redo", and "undo" must not answer to it.
	assert.equal(matchKeys('⌘Z', { key: 'z', metaKey: true, shiftKey: true }), false)
	assert.equal(matchKeys('⌘⇧Z', { key: 'z', metaKey: true, shiftKey: true }), true)
	assert.equal(matchKeys('⌘Z', { key: 'z' }), false)
	assert.equal(matchKeys('F', { key: 'F', shiftKey: true }), false)
	assert.equal(matchKeys('⇧F', { key: 'F', shiftKey: true }), true)
})

test('the name of a combination does not depend on how it was written', () => {
	assert.equal(comboName(parseCombo('⌘⇧Z')!), comboName(parseCombo('⇧⌘z')!))
	assert.equal(comboName(parseCombo('⌫')!), comboName(parseCombo('Delete')!))
	assert.notEqual(comboName(parseCombo('⌘Z')!), comboName(parseCombo('⌘⇧Z')!))
})

/*
 * Keys with a name longer than one letter are few, and that is the whole check:
 * `keys: 'Cmd+D'` or `'Ctrl-D'` will parse into a key with a non-existent name —
 * the label will appear in ⌘K, but a press will never find it.
 */
const NAMED = new Set([
	' ',
	'tab',
	'enter',
	'escape',
	'backspace',
	'arrowleft',
	'arrowright',
	'arrowup',
	'arrowdown',
	'home',
	'end',
	'pageup',
	'pagedown',
	...Array.from({ length: 12 }, (_, i) => `f${i + 1}`),
])

test('every shortcut label in the application is a live binding', () => {
	const src = readFileSync(new URL('../src/app.ts', import.meta.url), 'utf8')
	const found = [...src.matchAll(/\bkeys: '([^']*)'/g)].map((m) => JSON.parse(`"${m[1]}"`) as string)
	assert.ok(found.length > 20, `found ${found.length} labels — nothing to check`)
	for (const keys of found) {
		const combos = parseKeys(keys)
		assert.ok(combos.length > 0, `“${keys}” does not parse into a binding`)
		for (const c of combos) {
			assert.ok(c.key.length === 1 || NAMED.has(c.key), `there is no key “${c.key}” (from “${keys}”)`)
		}
	}
})
