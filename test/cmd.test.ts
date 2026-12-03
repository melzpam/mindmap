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

// ──────────────────────────── клавиша как данные ─────────────────────────────

test('клавиша ведёт к команде: второго списка привязок нет', () => {
	const c = new Cmds()
	let called = ''
	c.add(
		{ id: 'undo', title: 'Отменить', keys: '⌘Z', run: () => void (called = 'undo') },
		{ id: 'redo', title: 'Вернуть', keys: '⌘⇧Z', run: () => void (called = 'redo') }
	)
	assert.equal(c.byKey({ key: 'z', metaKey: true })?.id, 'undo')
	assert.equal(c.byKey({ key: 'z', metaKey: true, shiftKey: true })?.id, 'redo')
	assert.equal(c.byKey({ key: 'z' }), undefined)
	c.byKey({ key: 'z', metaKey: true })!.run()
	assert.equal(called, 'undo')
})

test('одну клавишу делят по условию: берётся первая применимая', () => {
	// Так шесть разных «Tab» живут в шести разных видах блоков.
	const c = new Cmds()
	let kind = 'board'
	c.add(
		{ id: 'card', title: 'Карточка', keys: 'Tab', when: () => kind === 'board', run: () => {} },
		{ id: 'row', title: 'Строка', keys: 'Tab', when: () => kind === 'table', run: () => {} }
	)
	assert.equal(c.byKey({ key: 'Tab' })?.id, 'card')
	kind = 'table'
	assert.equal(c.byKey({ key: 'Tab' })?.id, 'row')
	kind = 'flow'
	assert.equal(c.byKey({ key: 'Tab' }), undefined)
})

test('неприменимая команда клавишу не отнимает', () => {
	// Обработчик по этому и решает, съесть событие или отдать браузеру:
	// ⌘D без выделения должен достаться браузеру.
	const c = new Cmds()
	c.add({ id: 'dup', title: 'Дублировать', keys: '⌘D', when: () => false, run: () => {} })
	assert.equal(c.byKey({ key: 'd', metaKey: true }), undefined)
})

test('безусловная команда занимает клавишу насовсем', () => {
	// Вторая на ту же клавишу никогда бы не сработала, зато обещала бы
	// в подсказке. Ошибка вылетает при сборке реестра — при первом запуске.
	const c = new Cmds()
	c.add({ id: 'find', title: 'Найти', keys: '⌘F', run: () => {} })
	assert.throws(
		() => c.add({ id: 'filter', title: 'Отфильтровать', keys: '⌘F', run: () => {} }),
		/уже за «find»/
	)
	// А запись о двух клавишах занимает обе.
	c.add({ id: 'next', title: 'Следующий', keys: 'Tab / Enter', run: () => {} })
	assert.throws(() => c.add({ id: 'other', title: 'Другое', keys: 'Enter', run: () => {} }), /уже за «next»/)
})

test('условные соседи по клавише законны в любом числе', () => {
	const c = new Cmds()
	assert.doesNotThrow(() =>
		c.add(
			{ id: 'a', title: 'Первая', keys: '⌫', when: () => true, run: () => {} },
			{ id: 'b', title: 'Вторая', keys: '⌫', when: () => true, run: () => {} }
		)
	)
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
