import assert from 'node:assert/strict'
import { test } from 'node:test'
import { snap } from '../src/layout/snap.ts'
import type { Rect } from '../src/types.ts'

const r = (x: number, y: number, w = 100, h = 40): Rect => ({ x, y, w, h })

test('почти ровно по левому краю — дотягивается до него', () => {
	const s = snap(r(103, 300), [r(100, 100)], 8)
	assert.equal(s.dx, -3)
	assert.equal(s.dy, 0)
})

test('далеко — не трогаем', () => {
	// Прилипание должно помогать попасть, а не мешать поставить мимо.
	const s = snap(r(140, 300), [r(100, 100)], 8)
	assert.equal(s.dx, 0)
	assert.deepEqual(s.guides, [])
})

test('центр ловится так же, как край', () => {
	// Сосед шире: совпадают середины, а не левые края.
	const s = snap(r(154, 300, 100, 40), [r(100, 100, 200, 40)], 8)
	assert.equal(s.dx, -4)
	assert.equal(s.guides[0]!.at, 200)
})

test('край может встать по центру соседа', () => {
	const s = snap(r(148, 300), [r(100, 100)], 8)
	assert.equal(s.dx, 2)
	assert.equal(s.guides[0]!.at, 150)
})

test('обе оси ловятся независимо', () => {
	const s = snap(r(102, 258), [r(100, 100), r(400, 260)], 8)
	assert.equal(s.dx, -2)
	assert.equal(s.dy, 2)
	assert.equal(s.guides.length, 2)
	assert.deepEqual(s.guides.map((g) => g.axis), ['x', 'y'])
})

test('из двух близких выигрывает ближайшая линия', () => {
	const s = snap(r(103, 300), [r(100, 100), r(106, 100)], 8)
	assert.equal(s.dx, -3)
})

test('линия протягивается через всех, кто на ней стоит', () => {
	// Иначе непонятно, по чему именно выровнялось: видно только последнего.
	const s = snap(r(103, 300), [r(100, 100, 100, 40), r(100, 600, 100, 40)], 8)
	const g = s.guides[0]!
	assert.equal(g.axis, 'x')
	assert.equal(g.at, 100)
	assert.equal(g.from, 100)
	assert.equal(g.to, 640)
})

test('допуск задаёт вызывающий — он знает масштаб', () => {
	// На общем плане экранные восемь пикселей — это десятки мировых единиц.
	assert.equal(snap(r(120, 300), [r(100, 100)], 8).dx, 0)
	assert.equal(snap(r(120, 300), [r(100, 100)], 40).dx, -20)
})

test('без соседей ничего не происходит', () => {
	const s = snap(r(103, 300), [], 8)
	assert.deepEqual(s, { dx: 0, dy: 0, guides: [] })
})
