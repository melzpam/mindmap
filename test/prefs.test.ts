import assert from 'node:assert/strict'
import { test } from 'node:test'
import { keyOf, Prefs } from '../src/prefs.ts'
import type { StorageLike } from '../src/store.ts'

/** Хранилище в памяти; `fail` — чтобы проверить приватное окно и квоту. */
function fake(start: Record<string, string> = {}, fail = false) {
	const data = new Map(Object.entries(start))
	const io: StorageLike & { data: Map<string, string> } = {
		data,
		getItem: (k) => data.get(k) ?? null,
		setItem: (k, v) => {
			if (fail) throw new Error('некуда писать')
			data.set(k, v)
		},
		removeItem: (k) => void data.delete(k),
	}
	return io
}

test('ключи в хранилище те же, что были до появления prefs', () => {
	// Это не косметика: другой ключ — и человек на следующем запуске получает
	// чужие настройки по умолчанию вместо своих.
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

test('пустая память отдаёт первое значение списка', () => {
	const p = new Prefs(fake())
	assert.equal(p.get('skin'), 'dark')
	assert.equal(p.get('theme'), 'card')
	assert.equal(p.get('grow'), 'h')
	assert.equal(p.get('lines'), 'curvy')
	assert.equal(p.get('minimap'), 'auto')
	assert.equal(p.get('exportSkin'), 'as-is')
})

test('запомненное возвращается как есть', () => {
	const io = fake()
	const p = new Prefs(io)
	p.set('skin', 'light')
	p.set('minimap', 'off')
	assert.equal(io.data.get('mm-skin'), 'light')
	assert.equal(p.get('skin'), 'light')
	assert.equal(p.get('minimap'), 'off')
})

test('чужое значение в хранилище — не наше дело: берётся умолчание', () => {
	// Прежние `getItem(…) as 'curvy' | 'angular'` пропускали такое внутрь,
	// и в вид уезжала строка, которой он не знает.
	const p = new Prefs(fake({ 'mm-lines': 'зигзагом', 'mm-skin': '', 'mm-theme': 'CARD' }))
	assert.equal(p.get('lines'), 'curvy')
	assert.equal(p.get('skin'), 'dark')
	assert.equal(p.get('theme'), 'card')
})

test('тумблер помнит оба состояния, а пустая память — своё умолчание', () => {
	const io = fake()
	const p = new Prefs(io)
	// Отклик при прилипании и подсказка жесту включены, пока их не выключили;
	// сетка и панель документов — наоборот.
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

test('недавние команды: список строк, и ничего кроме', () => {
	const io = fake()
	const p = new Prefs(io)
	assert.deepEqual(p.recent(), [])
	p.setRecent(['undo', 'new-doc'])
	assert.deepEqual(p.recent(), ['undo', 'new-doc'])
	assert.equal(io.data.get('mm-cmd-recent'), '["undo","new-doc"]')
})

test('испорченная память не роняет и не подсовывает мусор', () => {
	assert.deepEqual(new Prefs(fake({ 'mm-cmd-recent': '{недо' })).recent(), [])
	assert.deepEqual(new Prefs(fake({ 'mm-cmd-recent': '"undo"' })).recent(), [])
	assert.deepEqual(new Prefs(fake({ 'mm-cmd-recent': '[1,null,"undo"]' })).recent(), ['undo'])
})

test('некуда писать — приложение живёт дальше', () => {
	// Приватное окно и переполненная квота: `setItem` бросает. Настройка тогда
	// не переживёт сеанс, но холст из-за неё не падает.
	const p = new Prefs(fake({}, true))
	assert.doesNotThrow(() => p.set('skin', 'light'))
	assert.doesNotThrow(() => p.setOn('grid', true))
	assert.doesNotThrow(() => p.setRecent(['undo']))
	assert.equal(p.get('skin'), 'dark')
})
