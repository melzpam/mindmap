import assert from 'node:assert/strict'
import { test } from 'node:test'
import { measure, snap } from '../src/layout/snap.ts'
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

// ───────────────────────────── равные интервалы ──────────────────────────────

/** Метки интервала отличаются от линий выравнивания подписью с размером. */
const marks = (s: ReturnType<typeof snap>) => s.guides.filter((g) => g.label !== undefined)

test('между двумя соседями узел встаёт так, чтобы зазоры сравнялись', () => {
	// Свободного места 100 на двоих, значит по 50 с каждой стороны: x = 150.
	const s = snap(r(147, 300), [r(0, 300), r(300, 300)], 8)
	assert.equal(s.dx, 3)
	assert.deepEqual(
		marks(s).map((g) => g.label),
		['50', '50']
	)
})

test('метки интервала лежат на одной линии и меряют сами зазоры', () => {
	const s = snap(r(147, 300), [r(0, 300), r(300, 300)], 8)
	const [a, b] = marks(s)
	// Планка тянется поперёк оси, по которой считается зазор.
	assert.equal(a!.axis, 'y')
	// По дальнему краю ведомого узла: по середине метка легла бы на связь.
	assert.equal(a!.at, 340)
	assert.equal(b!.at, 340)
	assert.deepEqual([a!.from, a!.to], [100, 150])
	assert.deepEqual([b!.from, b!.to], [250, 300])
})

test('промах больше допуска — ритм не навязывается', () => {
	const s = snap(r(130, 300), [r(0, 300), r(300, 300)], 8)
	assert.equal(s.dx, 0)
	assert.deepEqual(marks(s), [])
})

test('сосед с одной стороны — узел подхватывает заданный парой шаг', () => {
	// Пара стоит через 50, значит третий встаёт через те же 50: x = 300.
	const s = snap(r(296, 300), [r(0, 300), r(150, 300)], 8)
	assert.equal(s.dx, 4)
	assert.deepEqual(
		marks(s).map((g) => [g.from, g.to, g.label]),
		[
			[100, 150, '50'],
			[250, 300, '50'],
		]
	)
})

test('узлы не из этого ряда в ритме не участвуют', () => {
	const s = snap(r(147, 500), [r(0, 300), r(300, 300)], 8)
	assert.equal(s.dx, 0)
	assert.deepEqual(marks(s), [])
})

test('выравнивание важнее интервала: по своей оси решает оно', () => {
	// По x и линия соседа в 145, и ритм, зовущий в 150. Побеждает линия.
	const s = snap(r(147, 300), [r(0, 300), r(300, 300), r(145, 900)], 8)
	assert.equal(s.dx, -2)
	assert.deepEqual(marks(s), [])
})

test('ритм считается и по вертикали', () => {
	const s = snap(r(300, 147), [r(300, 0), r(300, 300)], 8)
	assert.equal(s.dy, 3)
	const m = marks(s)
	assert.equal(m[0]!.axis, 'x')
	assert.equal(m[0]!.at, 400) // правый край ведомого узла
	assert.deepEqual(
		m.map((g) => g.label),
		['110', '110']
	)
})

test('соседу некуда втиснуться — ритма нет', () => {
	// Между соседями 40 при ширине узла 100: ровнять нечего.
	const s = snap(r(147, 300), [r(0, 300), r(140, 300)], 8)
	assert.deepEqual(marks(s), [])
})

// ───────────────────────────── сетка ─────────────────────────────────────────

const grid = { step: 26, tol: 4 }

test('без соседей узел тянется к сетке', () => {
	const s = snap(r(107, 300), [], 8, grid)
	assert.equal(s.dx, -3)
	assert.equal((107 + s.dx) % 26, 0)
	// По вертикали ближайшая линия сетки дальше допуска — там ничего.
	assert.equal(s.dy, 0)
})

test('до сетки дальше её допуска — не тянет', () => {
	// Допуск сетки меньше объектного: точки стоят часто, и большой допуск
	// сделал бы магнитным вообще всё.
	assert.equal(snap(r(110, 300), [], 8, grid).dx, 0)
})

test('сосед важнее сетки', () => {
	// Главная регрессия: включённая сетка не должна отменять прилипание
	// к соседу — ровно по соседу лучше, чем ровно по сетке.
	const s = snap(r(103, 300), [r(100, 100)], 8, grid)
	assert.equal(s.dx, -3)
	assert.equal(s.guides.length, 1)
})

test('сетка линий не рисует', () => {
	// Точки холста и есть эта линия; рисовать поверх них нечего.
	assert.deepEqual(snap(r(107, 300), [], 8, grid).guides, [])
})

test('без сетки прилипания к ней нет', () => {
	assert.equal(snap(r(107, 300), [], 8).dx, 0)
	assert.equal(snap(r(107, 300), [], 8, null).dx, 0)
})

// ───────────────────────────── замер ─────────────────────────────────────────

test('замер меряет зазоры до соседей по ряду', () => {
	const g = measure(r(200, 300), [r(50, 300), r(350, 300)])
	assert.deepEqual(
		g.map((m) => m.label),
		['50', '50']
	)
	// Обе метки горизонтальные и лежат на нижнем крае узла — как у интервалов.
	assert.deepEqual(
		g.map((m) => [m.axis, m.at]),
		[
			['y', 340],
			['y', 340],
		]
	)
})

test('замер меряет и по вертикали', () => {
	const g = measure(r(200, 300), [r(200, 100)])
	assert.equal(g.length, 1)
	assert.equal(g[0]!.label, '160')
	assert.equal(g[0]!.axis, 'x')
	assert.equal(g[0]!.at, 300)
})

test('узел не из ряда и не из колонки не меряется', () => {
	assert.deepEqual(measure(r(200, 300), [r(500, 700)]), [])
})

test('сосед вплотную метки не даёт', () => {
	// Ноль на экране — это линия нулевой длины и число ни о чём.
	assert.deepEqual(measure(r(200, 300), [r(100, 300)]), [])
})

test('без соседей замер пуст', () => {
	assert.deepEqual(measure(r(0, 0), []), [])
})
