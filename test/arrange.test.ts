import assert from 'node:assert/strict'
import { test } from 'node:test'
import { align, distribute } from '../src/layout/arrange.ts'
import type { Rect } from '../src/types.ts'

const r = (x: number, y: number, w = 100, h = 40): Rect => ({ x, y, w, h })

/** Прямоугольники после применения смещений — на них и проверяем инварианты. */
const moved = (rects: Rect[], shifts: { dx: number; dy: number }[]) =>
	rects.map((q, i) => ({ ...q, x: q.x + shifts[i]!.dx, y: q.y + shifts[i]!.dy }))

test('по левому краю — у всех один левый край, по другой оси никто не поехал', () => {
	const rects = [r(100, 0), r(40, 60), r(180, 120, 60)]
	const out = moved(rects, align(rects, 'l'))
	assert.deepEqual(
		out.map((q) => q.x),
		[40, 40, 40]
	)
	assert.deepEqual(
		out.map((q) => q.y),
		[0, 60, 120]
	)
})

test('по правому краю равняются правые края, а не левые', () => {
	const rects = [r(0, 0, 100), r(0, 60, 40)]
	const out = moved(rects, align(rects, 'r'))
	assert.deepEqual(
		out.map((q) => q.x + q.w),
		[100, 100]
	)
})

test('по центру равняются середины узлов разной ширины', () => {
	const rects = [r(0, 0, 100), r(0, 60, 40)]
	const out = moved(rects, align(rects, 'cx'))
	assert.deepEqual(
		out.map((q) => q.x + q.w / 2),
		[50, 50]
	)
})

test('верх, низ и середина равняют по вертикали, не трогая горизонталь', () => {
	const rects = [r(0, 10, 100, 40), r(200, 100, 100, 80)]
	for (const [edge, got] of [
		['t', (q: Rect) => q.y],
		['b', (q: Rect) => q.y + q.h],
		['cy', (q: Rect) => q.y + q.h / 2],
	] as const) {
		const out = moved(rects, align(rects, edge))
		const [a, b] = out.map(got)
		assert.equal(a, b, `край ${edge}`)
		assert.deepEqual(
			out.map((q) => q.x),
			[0, 200],
			`край ${edge} подвинул по горизонтали`
		)
	}
})

test('выравнивать нечего, пока выделен один', () => {
	assert.deepEqual(align([r(10, 10)], 'l'), [{ dx: 0, dy: 0 }])
	assert.deepEqual(align([], 'l'), [])
})

test('распределение делает зазоры равными, а крайних не трогает', () => {
	const rects = [r(0, 0, 100), r(120, 0, 60), r(500, 0, 40)]
	const out = moved(rects, distribute(rects, 'x'))
	assert.equal(out[0]!.x, 0)
	assert.equal(out[2]!.x, 500)
	const g1 = out[1]!.x - (out[0]!.x + out[0]!.w)
	const g2 = out[2]!.x - (out[1]!.x + out[1]!.w)
	assert.ok(Math.abs(g1 - g2) < 1e-9, `зазоры ${g1} и ${g2}`)
})

test('порядок берётся по координате, а не по порядку выделения', () => {
	// Те же три узла, выделенные вразнобой: результат обязан совпасть.
	const asc = [r(0, 0, 100), r(120, 0, 60), r(500, 0, 40)]
	const mix = [asc[2]!, asc[0]!, asc[1]!]
	const a = moved(asc, distribute(asc, 'x')).map((q) => q.x)
	const b = moved(mix, distribute(mix, 'x')).map((q) => q.x)
	assert.deepEqual(b, [a[2], a[0], a[1]])
})

test('распределение по вертикали считает те же зазоры', () => {
	const rects = [r(0, 0, 100, 40), r(0, 90, 100, 20), r(0, 400, 100, 60)]
	const out = moved(rects, distribute(rects, 'y'))
	const g1 = out[1]!.y - (out[0]!.y + out[0]!.h)
	const g2 = out[2]!.y - (out[1]!.y + out[1]!.h)
	assert.ok(Math.abs(g1 - g2) < 1e-9, `зазоры ${g1} и ${g2}`)
	assert.deepEqual(
		out.map((q) => q.x),
		[0, 0, 0]
	)
})

test('двоим распределяться незачем: между ними один зазор', () => {
	const rects = [r(0, 0), r(300, 0)]
	assert.deepEqual(distribute(rects, 'x'), [
		{ dx: 0, dy: 0 },
		{ dx: 0, dy: 0 },
	])
})

test('распределение не меняет порядок узлов', () => {
	const rects = [r(0, 0, 200), r(210, 0, 20), r(260, 0, 300)]
	const out = moved(rects, distribute(rects, 'x'))
	const xs = out.map((q) => q.x)
	assert.deepEqual([...xs].sort((a, b) => a - b), xs)
})
