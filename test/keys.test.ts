import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { comboName, matchKeys, parseCombo, parseKeys } from '../src/keys.ts'

test('сочетание разбирается на клавишу и модификаторы', () => {
	assert.deepEqual(parseCombo('⌘⇧Z'), { key: 'z', mod: true, shift: true, alt: false })
	assert.deepEqual(parseCombo('⌥Enter'), { key: 'enter', mod: false, shift: false, alt: true })
	assert.deepEqual(parseCombo('F2'), { key: 'f2', mod: false, shift: false, alt: false })
})

test('пробел пишется словом, а зовётся пробелом', () => {
	assert.equal(parseCombo('Space')?.key, ' ')
	assert.equal(parseCombo('⇧Space')?.key, ' ')
	assert.deepEqual(parseCombo('⇧Space'), { key: ' ', mod: false, shift: true, alt: false })
	// Сверять надо и в обратную сторону: в событии имя этой клавиши — сам
	// пробел, и первая `normKey` обрезала его в пустую строку. Пробел работал
	// в одну сторону — запись разбиралась, нажатие не находилось.
	assert.equal(matchKeys('Space', { key: ' ' }), true)
	assert.equal(matchKeys('⇧Space', { key: ' ', shiftKey: true }), true)
	assert.equal(matchKeys('Space', { key: ' ', shiftKey: true }), false)
})

test('Delete и Backspace — одна клавиша: на ноутбуке она одна', () => {
	assert.equal(parseCombo('⌫')?.key, 'backspace')
	assert.equal(parseCombo('Delete')?.key, 'backspace')
	assert.equal(matchKeys('⌫', { key: 'Delete' }), true)
	assert.equal(matchKeys('⌫', { key: 'Backspace' }), true)
})

test('строка без клавиши — не привязка: её показывают, но не слушают', () => {
	// Так подпись вроде «⌘» или пустая строка не начнёт ловить все нажатия
	// с ⌘ подряд.
	assert.equal(parseCombo('⌘'), null)
	assert.equal(parseCombo(''), null)
	assert.deepEqual(parseKeys('⌘'), [])
	assert.equal(matchKeys('⌘', { key: 'd', metaKey: true }), false)
})

test('две клавиши через « / » дают две привязки', () => {
	assert.deepEqual(
		parseKeys('Tab / Enter').map((c) => c.key),
		['tab', 'enter']
	)
	assert.equal(matchKeys('Tab / Enter', { key: 'Tab' }), true)
	assert.equal(matchKeys('Tab / Enter', { key: 'Enter' }), true)
	assert.equal(matchKeys('Tab / Enter', { key: 'Escape' }), false)
})

test('модификаторы сверяются точно, а ⌘ и Ctrl — одна роль', () => {
	assert.equal(matchKeys('⌘Z', { key: 'z', metaKey: true }), true)
	assert.equal(matchKeys('⌘Z', { key: 'z', ctrlKey: true }), true)
	// ⌘⇧Z — это «вернуть», и «отменить» на него отзываться не должна.
	assert.equal(matchKeys('⌘Z', { key: 'z', metaKey: true, shiftKey: true }), false)
	assert.equal(matchKeys('⌘⇧Z', { key: 'z', metaKey: true, shiftKey: true }), true)
	assert.equal(matchKeys('⌘Z', { key: 'z' }), false)
	assert.equal(matchKeys('F', { key: 'F', shiftKey: true }), false)
	assert.equal(matchKeys('⇧F', { key: 'F', shiftKey: true }), true)
})

test('имя сочетания не зависит от того, как его записали', () => {
	assert.equal(comboName(parseCombo('⌘⇧Z')!), comboName(parseCombo('⇧⌘z')!))
	assert.equal(comboName(parseCombo('⌫')!), comboName(parseCombo('Delete')!))
	assert.notEqual(comboName(parseCombo('⌘Z')!), comboName(parseCombo('⌘⇧Z')!))
})

/*
 * Клавиши с именем длиннее одной буквы наперечёт, и в этом вся проверка:
 * `keys: 'Cmd+D'` или `'Ctrl-D'` разберётся в клавишу с несуществующим
 * именем — подпись в ⌘K появится, а нажатие её не найдёт никогда.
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

test('каждая подпись шортката в приложении — живая привязка', () => {
	const src = readFileSync(new URL('../src/app.ts', import.meta.url), 'utf8')
	const found = [...src.matchAll(/\bkeys: '([^']*)'/g)].map((m) => JSON.parse(`"${m[1]}"`) as string)
	assert.ok(found.length > 20, `подписей нашлось ${found.length} — проверять нечего`)
	for (const keys of found) {
		const combos = parseKeys(keys)
		assert.ok(combos.length > 0, `«${keys}» не разбирается в привязку`)
		for (const c of combos) {
			assert.ok(c.key.length === 1 || NAMED.has(c.key), `клавиши «${c.key}» (из «${keys}») не бывает`)
		}
	}
})
