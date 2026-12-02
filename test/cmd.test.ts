import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Cmds } from '../src/cmd.ts'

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
