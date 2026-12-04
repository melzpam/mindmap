import assert from 'node:assert/strict'
import { test } from 'node:test'
import { keyOf, Prefs } from '../src/prefs.ts'
import type { StorageLike } from '../src/store.ts'

/** Storage in memory; `fail` is for checking a private window and the quota. */
function fake(start: Record<string, string> = {}, fail = false) {
	const data = new Map(Object.entries(start))
	const io: StorageLike & { data: Map<string, string> } = {
		data,
		getItem: (k) => data.get(k) ?? null,
		setItem: (k, v) => {
			if (fail) throw new Error('nowhere to write')
			data.set(k, v)
		},
		removeItem: (k) => void data.delete(k),
	}
	return io
}

test('the keys in storage are the same as before prefs appeared', () => {
	// This is not cosmetics: another key — and on the next launch a person gets
	// someone else's defaults instead of their own.
	assert.equal(keyOf('skin'), 'mm-skin')
	assert.equal(keyOf('theme'), 'mm-theme')
	assert.equal(keyOf('grow'), 'mm-grow')
	assert.equal(keyOf('lines'), 'mm-lines')
	assert.equal(keyOf('minimap'), 'mm-minimap')
	assert.equal(keyOf('exportSkin'), 'mm-export-skin')
	assert.equal(keyOf('grid'), 'mm-grid')
	assert.equal(keyOf('haptics'), 'mm-haptics')
	assert.equal(keyOf('libOpen'), 'mm-lib-open')
	assert.equal(keyOf('hint'), 'mm-hint')
	assert.equal(keyOf('cmdRecent'), 'mm-cmd-recent')
})

test('an empty memory gives the first value of the list', () => {
	const p = new Prefs(fake())
	assert.equal(p.get('skin'), 'dark')
	assert.equal(p.get('theme'), 'card')
	assert.equal(p.get('grow'), 'h')
	assert.equal(p.get('lines'), 'curvy')
	assert.equal(p.get('minimap'), 'auto')
	assert.equal(p.get('exportSkin'), 'as-is')
})

test('what is remembered comes back as it is', () => {
	const io = fake()
	const p = new Prefs(io)
	p.set('skin', 'light')
	p.set('minimap', 'off')
	assert.equal(io.data.get('mm-skin'), 'light')
	assert.equal(p.get('skin'), 'light')
	assert.equal(p.get('minimap'), 'off')
})

test('a foreign value in storage is none of our business: the default wins', () => {
	// The former `getItem(…) as 'curvy' | 'angular'` let such a thing inside,
	// and a string the view does not know went off into it.
	const p = new Prefs(fake({ 'mm-lines': 'zigzag', 'mm-skin': '', 'mm-theme': 'CARD' }))
	assert.equal(p.get('lines'), 'curvy')
	assert.equal(p.get('skin'), 'dark')
	assert.equal(p.get('theme'), 'card')
})

test('a toggle remembers both states, and an empty memory its own default', () => {
	const io = fake()
	const p = new Prefs(io)
	// The response on snapping and the gesture hint are on until switched off;
	// the grid and the documents panel the other way round.
	assert.equal(p.on('haptics'), true)
	assert.equal(p.on('hint'), true)
	assert.equal(p.on('grid'), false)
	assert.equal(p.on('libOpen'), false)
	p.setOn('haptics', false)
	p.setOn('grid', true)
	assert.equal(io.data.get('mm-haptics'), 'off')
	assert.equal(io.data.get('mm-grid'), 'on')
	assert.equal(p.on('haptics'), false)
	assert.equal(p.on('grid'), true)
})

test('recent commands: a list of strings, and nothing else', () => {
	const io = fake()
	const p = new Prefs(io)
	assert.deepEqual(p.recent(), [])
	p.setRecent(['undo', 'new-doc'])
	assert.deepEqual(p.recent(), ['undo', 'new-doc'])
	assert.equal(io.data.get('mm-cmd-recent'), '["undo","new-doc"]')
})

test('a corrupted memory neither drops nor slips in rubbish', () => {
	assert.deepEqual(new Prefs(fake({ 'mm-cmd-recent': '{unfin' })).recent(), [])
	assert.deepEqual(new Prefs(fake({ 'mm-cmd-recent': '"undo"' })).recent(), [])
	assert.deepEqual(new Prefs(fake({ 'mm-cmd-recent': '[1,null,"undo"]' })).recent(), ['undo'])
})

test('nowhere to write — the application lives on', () => {
	// A private window and a full quota: `setItem` throws. The setting then does
	// not survive the session, but the canvas does not fall because of it.
	const p = new Prefs(fake({}, true))
	assert.doesNotThrow(() => p.set('skin', 'light'))
	assert.doesNotThrow(() => p.setOn('grid', true))
	assert.doesNotThrow(() => p.setRecent(['undo']))
	assert.equal(p.get('skin'), 'dark')
})
