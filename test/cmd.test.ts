import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Cmds, rank } from '../src/cmd.ts'

test('команды хранятся в порядке регистрации и находятся по имени', () => {
	const c = new Cmds()
	c.add({ id: 'a', title: 'Первая', run: () => {} }, { id: 'b', title: 'Вторая', run: () => {} })
	assert.deepEqual(
		c.all().map((x) => x.id),
		['a', 'b']
	)
	assert.equal(c.get('b')?.title, 'Вторая')
	assert.equal(c.get('нет'), undefined)
})

test('выполнение зовёт команду и сообщает, что нашло её', () => {
	const c = new Cmds()
	let called = 0
	c.add({ id: 'a', title: 'Первая', run: () => void called++ })
	assert.equal(c.run('a'), true)
	assert.equal(called, 1)
})

test('неизвестная команда не выполняется и не роняет', () => {
	const c = new Cmds()
	assert.equal(c.run('нет'), false)
})

test('неприменимая команда не выполняется', () => {
	// Это та же проверка, по которой строку не покажут в меню: решение одно
	// и живёт в одном месте.
	const c = new Cmds()
	let called = 0
	c.add({ id: 'a', title: 'Первая', when: () => false, run: () => void called++ })
	assert.equal(c.run('a'), false)
	assert.equal(called, 0)
	assert.equal(c.usable(c.get('a')!), false)
})

test('повторный идентификатор — ошибка, а не тихая перезапись', () => {
	// Иначе две поверхности начнут звать разные вещи под одним именем.
	const c = new Cmds()
	c.add({ id: 'a', title: 'Первая', run: () => {} })
	assert.throws(() => c.add({ id: 'a', title: 'Другая', run: () => {} }), /уже зарегистрирована/)
})

// ───────────────────────────── отбор для ⌘K ──────────────────────────────────

const items = [
	{ id: 'a', title: 'Схема' },
	{ id: 'b', title: 'Новая схема' },
	{ id: 'c', title: 'Код .md', alt: 'markdown исходник' },
	{ id: 'd', title: 'Выгрузить PNG' },
	{ id: 'e', title: 'Шкура: тёмная', alt: 'тема' },
]

test('пустой запрос поднимает недавние, остальное идёт как было', () => {
	assert.deepEqual(
		rank(items, '', ['d', 'a']).map((x) => x.id),
		['d', 'a', 'b', 'c', 'e']
	)
})

test('начало строки весит больше начала слова', () => {
	// «Схема» начинается с запроса, «Новая схема» — только её второе слово.
	assert.deepEqual(
		rank(items, 'схе').map((x) => x.id),
		['a', 'b']
	)
})

test('регистр и ё не мешают', () => {
	assert.deepEqual(
		rank(items, 'ШКУРА').map((x) => x.id),
		['e']
	)
	assert.deepEqual(
		rank(items, 'ТЁМНАЯ').map((x) => x.id),
		['e']
	)
})

test('латиница находит русскую команду через синоним', () => {
	assert.deepEqual(
		rank(items, 'markdown').map((x) => x.id),
		['c']
	)
})

test('совпадение по названию обходит совпадение по синониму', () => {
	const pair = [
		{ id: 'alt', title: 'Что-то другое', alt: 'тема' },
		{ id: 'name', title: 'Тема оформления' },
	]
	assert.deepEqual(
		rank(pair, 'тема').map((x) => x.id),
		['name', 'alt']
	)
})

test('не совпавшее не показывается', () => {
	assert.deepEqual(rank(items, 'ничего такого'), [])
})
