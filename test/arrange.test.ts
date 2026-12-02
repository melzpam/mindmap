import assert from 'node:assert/strict'
import { test } from 'node:test'
import { align, compact, distribute, dropTarget, nearest } from '../src/layout/arrange.ts'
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

// ───────────────────────── переход стрелками ─────────────────────────────────

test('стрелка ведёт к ближайшему в свою сторону', () => {
	const from = r(0, 0)
	const right = r(200, 0)
	const left = r(-200, 0)
	const down = r(0, 200)
	assert.equal(nearest(from, [right, left, down], 'r'), 0)
	assert.equal(nearest(from, [right, left, down], 'l'), 1)
	assert.equal(nearest(from, [right, left, down], 'd'), 2)
	assert.equal(nearest(from, [right, left, down], 'u'), -1)
})

test('позади ничего не находится', () => {
	assert.equal(nearest(r(0, 0), [r(-300, 0)], 'r'), -1)
})

test('за конусом не считается своим направлением', () => {
	// Узел правее на 100 и ниже на 300 — это «вниз», а не «вправо».
	assert.equal(nearest(r(0, 0), [r(100, 300)], 'r'), -1)
	assert.equal(nearest(r(0, 0), [r(100, 300)], 'd'), 0)
})

test('прямо впереди выигрывает у ближнего наискось', () => {
	// Отклонение вбок дороже движения вперёд, иначе «направо» уводит
	// по диагонали мимо того, кто прямо справа.
	const прямо = r(260, 0)
	const наискось = r(200, 180)
	assert.equal(nearest(r(0, 0), [прямо, наискось], 'r'), 0)
})

test('без соседей возвращается ничто', () => {
	assert.equal(nearest(r(0, 0), [], 'r'), -1)
})

// ───────────────────────────── убрать пустоты ────────────────────────────────

const packed = (rects: Rect[], axis: 'x' | 'y', gap: number) =>
	moved(rects, compact(rects, axis, gap))

test('пустоты между слоями становятся штатным зазором', () => {
	// Три колонки с дырой посередине: 0…100, 400…500, 900…1000.
	const out = packed([r(0, 0), r(400, 0), r(900, 0)], 'x', 90)
	assert.deepEqual(
		out.map((b) => b.x),
		[0, 190, 380]
	)
})

test('первый слой остаётся на месте', () => {
	const out = packed([r(300, 0), r(900, 0)], 'x', 90)
	assert.equal(out[0]!.x, 300)
})

test('узлы одного слоя едут вместе', () => {
	// Два узла в одной колонке и разных строках — это один слой.
	const out = packed([r(0, 0), r(500, 0), r(500, 200)], 'x', 90)
	assert.equal(out[1]!.x, out[2]!.x)
	assert.deepEqual([out[1]!.y, out[2]!.y], [0, 200])
})

test('поперёк оси ничего не двигается', () => {
	const src = [r(0, 0), r(400, 150)]
	const out = packed(src, 'x', 90)
	assert.deepEqual(
		out.map((b) => b.y),
		[0, 150]
	)
})

test('уже плотная схема не трогается', () => {
	const out = packed([r(0, 0), r(190, 0)], 'x', 90)
	assert.deepEqual(
		out.map((b) => b.x),
		[0, 190]
	)
})

test('по вертикали считается так же', () => {
	const out = packed([r(0, 0), r(0, 400)], 'y', 90)
	assert.deepEqual(
		out.map((b) => b.y),
		[0, 130]
	)
})

test('уборка пустот не создаёт наложений', () => {
	// Слои разъезжаются только вдоль оси, а внутри слоя все едут одинаково —
	// значит, пересечься после уборки может лишь то, что пересекалось и до неё.
	const src = [r(0, 0), r(0, 120), r(500, 40), r(500, 300, 60), r(900, 0, 200, 300)]
	const out = packed(src, 'x', 90)
	for (let i = 0; i < out.length; i++) {
		for (let j = i + 1; j < out.length; j++) {
			const a = out[i]!, b = out[j]!
			const over = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
			assert.equal(over, false, `${i} и ${j} налезли после уборки`)
		}
	}
})

// ───────────────────────── цель переноса ─────────────────────────────────────

const at = (x: number, y: number) => ({ x, y })

test('точка внутри узла — он и есть цель', () => {
	assert.equal(dropTarget(at(50, 20), [r(0, 0), r(300, 0)], 30), 0)
})

test('при перекрытии выигрывает ближний, а не последний', () => {
	// Та самая ошибка: цель искалась перебором с перезаписью, и побеждал
	// последний подошедший. Курсор в зазоре между сёстрами, ближе к верхней.
	const верх = r(0, 0)
	const низ = r(0, 48)
	// Тот же курсор, два порядка списка: верхняя ближе, и выбрана должна
	// быть она — в обоих случаях.
	assert.equal(dropTarget(at(50, 43), [верх, низ], 30), 0)
	assert.equal(dropTarget(at(50, 43), [низ, верх], 30), 1)
})

test('выбор не зависит от порядка списка', () => {
	const a = r(0, 0)
	const b = r(0, 60)
	const c = r(0, 120)
	const p = at(50, 70)
	assert.equal(dropTarget(p, [a, b, c], 40), 1)
	assert.equal(dropTarget(p, [c, b, a], 40), 1)
	assert.equal(dropTarget(p, [b, a, c], 40), 0)
})

test('в промежутке между узлами цель всё равно есть', () => {
	// Раньше курсор между двумя расширенными прямоугольниками не попадал
	// ни в один, и подсветка гасла на ровном месте.
	assert.equal(dropTarget(at(50, 70), [r(0, 0), r(0, 100)], 40), 0)
})

test('за пределом досягаемости цели нет', () => {
	assert.equal(dropTarget(at(50, 500), [r(0, 0)], 40), -1)
	assert.equal(dropTarget(at(50, 20), [], 40), -1)
})

test('на равном расстоянии выигрывает первый', () => {
	// Стабильность важнее справедливости: иначе подсветка мигала бы между
	// двумя соседями, пока курсор стоит ровно посередине.
	const out = dropTarget(at(50, 70), [r(0, 0, 100, 40), r(0, 100, 100, 40)], 40)
	assert.equal(out, 0)
})

test('досягаемость считается от края, а не от середины', () => {
	// Широкий узел ловит курсор у своего края, даже если его середина далеко.
	assert.equal(dropTarget(at(390, 20), [r(0, 0, 400, 40)], 20), 0)
	assert.equal(dropTarget(at(415, 20), [r(0, 0, 400, 40)], 20), 0)
	assert.equal(dropTarget(at(460, 20), [r(0, 0, 400, 40)], 20), -1)
})
