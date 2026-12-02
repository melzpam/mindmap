import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { CLIP, anchor, edgePorts, flowGeom, sideToward } from '../src/layout/edges.ts'
import { makeNode } from '../src/md.ts'
import type { Edge, Node, NodeShape } from '../src/types.ts'

/**
 * Геометрия связей: где линия касается узла и под каким углом.
 *
 * Проверяем не картинку, а два обещания, которые видно глазом:
 * конец линии лежит ровно на контуре фигуры, и линия подходит к грани
 * перпендикулярно — наконечник ставится по той же касательной, которой
 * кривая заканчивается, а не по хорде.
 */

let nth = 0

function box(shape: NodeShape, x: number, y: number, w = 100, h = 40): Node {
	const n = makeNode('n', null, shape)
	n.uid = `u${++nth}`
	n.x = n.ax = x
	n.y = n.ay = y
	n.w = n.aw = w
	n.h = n.ah = h
	return n
}

function link(from: Node, to: Node, bend: { x: number; y: number }[] = []): Edge {
	nth++
	return { id: `e${nth}`, uid: `e${nth}`, from, to, label: '', style: 'solid', arrow: true, bend }
}

const nums = (s: string) => s.trim().split(/[\s,]+/).map(Number)

function head(d: string) {
	const m = /^M(-?[\d.]+),(-?[\d.]+)/.exec(d)
	assert.ok(m, `не разобрать начало пути: ${d}`)
	return { x: +m[1]!, y: +m[2]! }
}

/** Последний кубический кусок: по нему видно настоящую касательную в конце. */
function tail(d: string) {
	const parts = d.split('C')
	const v = nums(parts[parts.length - 1]!)
	return { c2: { x: v[2]!, y: v[3]! }, b: { x: v[4]!, y: v[5]! } }
}

function firstSeg(d: string) {
	const parts = d.split('C')
	const v = nums(parts[1]!)
	return { c1: { x: v[0]!, y: v[1]! } }
}

// ───────────────────────── контуры фигур ─────────────────────────────────────

test('формы: таблица контуров совпадает с clip-path в CSS', () => {
	// Контуры продублированы в двух местах по необходимости: CSS режет фигуру,
	// а геометрия должна знать, где теперь проходит грань. Разойдутся — линии
	// начнут упираться в пустоту рядом с узлом, и заметить это можно только
	// глазом. Поэтому сверяем с самим CSS.
	const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8')
	const found = new Map<string, [number, number][]>()
	for (const m of css.matchAll(/\.mm-node\[data-shape="(\w+)"\]\s*\{([^}]*)\}/g)) {
		const poly = /clip-path:\s*polygon\(([^)]*)\)/.exec(m[2]!)
		if (!poly) continue
		found.set(
			m[1]!,
			poly[1]!.split(',').map((pair) => {
				const [x, y] = pair.trim().split(/\s+/)
				return [parseFloat(x!) / 100, parseFloat(y!) / 100] as [number, number]
			})
		)
	}

	assert.deepEqual(
		[...found.keys()].sort(),
		Object.keys(CLIP).sort(),
		'в CSS и в таблице разный набор срезанных фигур'
	)
	for (const [shape, poly] of found) {
		const mine = CLIP[shape as NodeShape]!
		assert.equal(poly.length, mine.length, `${shape}: разное число вершин`)
		for (let i = 0; i < poly.length; i++) {
			assert.ok(
				Math.abs(poly[i]![0] - mine[i]![0]) < 1e-9 && Math.abs(poly[i]![1] - mine[i]![1]) < 1e-9,
				`${shape}: вершина ${i} в CSS ${poly[i]} против ${mine[i]}`
			)
		}
	}
})

/** Расстояние от точки до ближайшей грани контура. */
function offOutline(n: Node, p: { x: number; y: number }) {
	const poly = CLIP[n.shape]
	if (!poly) return null
	let best = Infinity
	for (let i = 0; i < poly.length; i++) {
		const a = poly[i]!
		const b = poly[(i + 1) % poly.length]!
		const ax = n.ax + a[0] * n.aw
		const ay = n.ay + a[1] * n.ah
		const bx = n.ax + b[0] * n.aw
		const by = n.ay + b[1] * n.ah
		const ex = bx - ax
		const ey = by - ay
		const len = ex * ex + ey * ey
		const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - ax) * ex + (p.y - ay) * ey) / len))
		best = Math.min(best, Math.hypot(p.x - (ax + ex * t), p.y - (ay + ey * t)))
	}
	return best
}

test('формы: точка выхода лежит на самом контуре, а не рядом', () => {
	for (const shape of Object.keys(CLIP) as NodeShape[]) {
		const n = box(shape, 10, 20, 160, 60)
		for (const side of ['l', 'r', 't', 'b'] as const) {
			const p = anchor(n, side)
			assert.ok(offOutline(n, p)! < 1e-9, `${shape} ${side}: точка в ${JSON.stringify(p)} вне грани`)
		}
	}
})

test('формы: у параллелограмма бока срезаны, а верх и низ — нет', () => {
	const n = box('parallelogram', 0, 0, 100, 40)
	assert.equal(+anchor(n, 'r').x.toFixed(3), 93.5, 'на середине высоты грань идёт по 93.5%')
	assert.equal(+anchor(n, 'l').x.toFixed(3), 6.5)
	assert.equal(anchor(n, 't').y, 0, 'верх плоский, срезать нечего')
	assert.equal(anchor(n, 'b').y, 40)
})

test('формы: у ромба точка выхода — вершина, у прямоугольника — середина грани', () => {
	const d = box('diamond', 0, 0, 100, 40)
	assert.deepEqual(anchor(d, 'r'), { x: 100, y: 20 })
	assert.deepEqual(anchor(d, 't'), { x: 50, y: 0 })
	const r = box('rect', 0, 0, 100, 40)
	assert.deepEqual(anchor(r, 'r'), { x: 100, y: 20 })
})

test('сторона выбирается по преобладающему направлению, а не по форме бокса', () => {
	// Плоский широкий узел: сосед сбоку и чуть выше. Луч из центра вышел бы
	// через низ — сторону определяет направление, а не вытянутость бокса.
	const n = box('rect', 0, 0, 200, 36)
	assert.equal(sideToward(n, { x: -300, y: -40 }), 'l')
	assert.equal(sideToward(n, { x: 120, y: -200 }), 't')
})

// ───────────────────────── форма линии ───────────────────────────────────────

const AXES = [0, 90, 180, -90]
/** Разница углов по кругу: 180 и −180 это одно направление. */
const apart = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180)

test('связь: линия начинается и кончается ровно на гранях узлов', () => {
	const cases: [NodeShape, NodeShape, number, number][] = [
		['parallelogram', 'rect', 300, 0],
		['diamond', 'circle', 0, 300],
		['stadium', 'hexagon', -300, 40],
		['rect', 'rect', 240, -180],
	]
	for (const [sa, sb, dx, dy] of cases) {
		const a = box(sa, 0, 0, 120, 44)
		const b = box(sb, dx, dy, 120, 44)
		const g = flowGeom(link(a, b))
		const start = head(g.d)
		const end = tail(g.d).b

		assert.deepEqual(
			[+start.x.toFixed(1), +start.y.toFixed(1)],
			[+anchor(a, sideToward(a, { x: dx + 60, y: dy + 22 })).x.toFixed(1), +anchor(a, sideToward(a, { x: dx + 60, y: dy + 22 })).y.toFixed(1)],
			`${sa}→${sb}: начало не на грани`
		)
		assert.deepEqual([+end.x.toFixed(1), +end.y.toFixed(1)], [+g.tip.x.toFixed(1), +g.tip.y.toFixed(1)], `${sa}→${sb}: конец не совпал с наконечником`)
		assert.ok(offOutline(b, end) === null || offOutline(b, end)! < 0.05, `${sa}→${sb}: конец вне контура`)
	}
})

test('связь: наконечник смотрит по касательной кривой, а не по хорде', () => {
	// Раньше угол считался по прямой от предыдущей опорной точки, и у выгнутого
	// ребра наконечник стоял наискось к грани, в которую упирался.
	for (const [dx, dy] of [
		[300, 120],
		[-280, 60],
		[40, 260],
		[90, -300],
	]) {
		const a = box('rect', 0, 0, 120, 40)
		const b = box('rect', dx!, dy!, 120, 40)
		const g = flowGeom(link(a, b))
		const { c2, b: end } = tail(g.d)
		const real = (Math.atan2(end.y - c2.y, end.x - c2.x) * 180) / Math.PI
		assert.ok(apart(real, g.angle) < 0.5, `угол ${g.angle} против касательной ${real.toFixed(1)}`)
		assert.ok(AXES.includes(g.angle), `вход под углом ${g.angle}, а должен быть по оси`)
	}
})

test('связь: из грани выходит перпендикулярно ей', () => {
	const a = box('rect', 0, 0, 120, 40)
	const b = box('rect', 400, 260, 120, 40)
	const d = flowGeom(link(a, b)).d
	const start = head(d)
	const { c1 } = firstSeg(d)
	assert.equal(+c1.y.toFixed(6), +start.y.toFixed(6), 'первый ус должен быть горизонтальным')
	assert.ok(c1.x > start.x, 'и смотреть наружу')
})

test('связь: промежуточные точки раскладки остаются на линии', () => {
	const a = box('rect', 0, 0, 120, 40)
	const b = box('rect', 0, 400, 120, 40)
	const bend = [
		{ x: 300, y: 150 },
		{ x: 300, y: 250 },
	]
	const d = flowGeom(link(a, b, bend)).d
	assert.equal(d.split('C').length - 1, 3, 'три кубических куска на три пролёта')
	for (const p of bend) assert.ok(d.includes(`${p.x},${p.y}`), `точка ${p.x},${p.y} потерялась`)
})

test('связь: подпись садится на середину кривой', () => {
	const a = box('rect', 0, 0, 120, 40)
	const b = box('rect', 400, 300, 120, 40)
	const g = flowGeom(link(a, b))
	// Кривая выгнута, поэтому её середина заметно ниже середины хорды,
	// но остаётся внутри описанного прямоугольника пролёта.
	assert.ok(g.mid.x > 120 && g.mid.x < 400, `подпись уехала по x: ${g.mid.x}`)
	assert.ok(g.mid.y > 20 && g.mid.y < 320, `подпись уехала по y: ${g.mid.y}`)
})

test('связь: ручек «добавить точку» ровно по числу пролётов', () => {
	const a = box('rect', 0, 0, 120, 40)
	const b = box('rect', 0, 400, 120, 40)
	assert.equal(flowGeom(link(a, b)).mids.length, 1)
	assert.equal(flowGeom(link(a, b, [{ x: 300, y: 200 }])).mids.length, 2)
})

test('связь: ручка стоит на кривой, а не на хорде', () => {
	// Пролёт сильно выгнут: середина хорды лежит в стороне от линии,
	// и ручка в этом месте выглядела бы потерянной.
	const a = box('rect', 0, 0, 120, 40)
	const b = box('rect', 400, 300, 120, 40)
	const g = flowGeom(link(a, b))
	const m = g.mids[0]!
	const near = g.pts.reduce((d, p) => Math.min(d, Math.hypot(p.x - m.x, p.y - m.y)), Infinity)
	assert.ok(near < 1, `ручка в ${near.toFixed(1)} px от линии`)
})

test('петля на себя: гнуть нечего', () => {
	const n = box('rect', 0, 0, 120, 40)
	assert.deepEqual(flowGeom(link(n, n)).mids, [])
})

test('петля на себя: наконечник смотрит по касательной', () => {
	// Угол был записан числом и оказался зеркальным: стрелка петли смотрела
	// вниз вместо верха.
	const n = box('rect', 0, 0, 120, 40)
	const g = flowGeom(link(n, n))
	const { c2, b } = tail(g.d)
	const real = (Math.atan2(b.y - c2.y, b.x - c2.x) * 180) / Math.PI
	assert.ok(apart(real, g.angle) < 0.5, `угол ${g.angle} против касательной ${real.toFixed(1)}`)
})

// ───────────────────────── порты ─────────────────────────────────────────────

test('порты: две связи в одну грань расходятся по ней', () => {
	const target = box('rect', 400, 0, 120, 40)
	const a = box('rect', 0, -120, 120, 40)
	const b = box('rect', 0, 120, 120, 40)
	const e1 = link(a, target)
	const e2 = link(b, target)
	const ports = edgePorts([e1, e2])
	const end1 = flowGeom(e1, ports.get(e1.uid)).tip
	const end2 = flowGeom(e2, ports.get(e2.uid)).tip
	assert.equal(end1.x, end2.x, 'обе на левой грани')
	assert.ok(Math.abs(end1.y - end2.y) > 8, `концы слиплись: ${end1.y} и ${end2.y}`)
	assert.ok(end1.y > 0 && end2.y < 40, 'и не вылезли за грань')
})

test('порты: у ромба веер остаётся из одной вершины', () => {
	// У ромба «сторона» — это вершина. Смещение вдоль оси увело бы точку
	// внутрь фигуры, поэтому там лучше честный веер из одной точки.
	const d = box('diamond', 0, 0, 120, 60)
	const a = box('rect', 400, -120, 120, 40)
	const b = box('rect', 400, 120, 120, 40)
	const e1 = link(d, a)
	const e2 = link(d, b)
	const ports = edgePorts([e1, e2])
	assert.equal(ports.size, 0, 'ромб разводить нечем')
	assert.deepEqual(head(flowGeom(e1, ports.get(e1.uid)).d), head(flowGeom(e2, ports.get(e2.uid)).d))
})

test('порты: единственная связь остаётся по центру грани', () => {
	const a = box('rect', 0, 0, 120, 40)
	const b = box('rect', 400, 0, 120, 40)
	const e = link(a, b)
	assert.equal(edgePorts([e]).size, 0)
	assert.equal(flowGeom(e).tip.y, 20)
})

test('порты: узкая грань не разводит концы за свои края', () => {
	const target = box('rect', 400, 0, 120, 22)
	const ends = [-200, -80, 80, 200].map((y) => link(box('rect', 0, y, 120, 40), target))
	const ports = edgePorts(ends)
	for (const e of ends) {
		const tip = flowGeom(e, ports.get(e.uid)).tip
		assert.ok(tip.y >= 0 && tip.y <= 22, `конец на ${tip.y} вне грани 0..22`)
	}
})
