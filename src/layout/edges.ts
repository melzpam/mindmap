import type { Edge, Node, NodeShape } from '../types.ts'

export interface Pt {
	x: number
	y: number
}

export type Side = 'l' | 'r' | 't' | 'b'

const cx = (n: Node) => n.ax + n.aw / 2
const cy = (n: Node) => n.ay + n.ah / 2

/** Единичная внешняя нормаль стороны. */
const NORMAL: Record<Side, Pt> = {
	l: { x: -1, y: 0 },
	r: { x: 1, y: 0 },
	t: { x: 0, y: -1 },
	b: { x: 0, y: 1 },
}

/**
 * Контуры фигур, которые режет clip-path, — в долях бокса, как в CSS.
 * Это копия значений из style.css, и расхождение ловит тест: он читает сами
 * правила и сверяет их с таблицей. Иначе достаточно поправить фигуру
 * в CSS, чтобы линии начали упираться в пустоту рядом с ней.
 */
export const CLIP: Partial<Record<NodeShape, [number, number][]>> = {
	diamond: [
		[0.5, 0],
		[1, 0.5],
		[0.5, 1],
		[0, 0.5],
	],
	parallelogram: [
		[0.13, 0],
		[1, 0],
		[0.87, 1],
		[0, 1],
	],
	hexagon: [
		[0.12, 0],
		[0.88, 0],
		[1, 0.5],
		[0.88, 1],
		[0.12, 1],
		[0, 0.5],
	],
}

/** Ближайшее пересечение луча из начала координат с выпуклым контуром. */
function rayHit(poly: [number, number][], dx: number, dy: number): number {
	let best = Infinity
	for (let i = 0; i < poly.length; i++) {
		const [ax, ay] = poly[i]!
		const [bx, by] = poly[(i + 1) % poly.length]!
		const ex = bx - ax
		const ey = by - ay
		const den = dx * ey - dy * ex
		if (den === 0) continue
		const t = (ax * ey - ay * ex) / den
		const s = (ax * dy - ay * dx) / den
		if (t > 0 && s >= -1e-9 && s <= 1 + 1e-9 && t < best) best = t
	}
	return best === Infinity ? 1 : best
}

/**
 * Где контур пересекает ось, в долях полубокса: 1 — край описанного
 * прямоугольника. Считается из CLIP, а не подбирается на глаз: у ромба
 * и шестиугольника по осям как раз вершины, а у параллелограмма бок срезан,
 * и на середине высоты его грань проходит по 0.87.
 */
const REACH = new Map<string, Record<Side, number>>()
for (const [shape, poly] of Object.entries(CLIP)) {
	const box = poly!.map(([x, y]) => [x * 2 - 1, y * 2 - 1] as [number, number])
	REACH.set(shape, {
		l: rayHit(box, -1, 0),
		r: rayHit(box, 1, 0),
		t: rayHit(box, 0, -1),
		b: rayHit(box, 0, 1),
	})
}

/**
 * Точка, из которой линия уходит с нужной стороны узла.
 *
 * Сторон ровно четыре, и линия отходит от грани под прямым углом. Это
 * сознательный выбор в пользу «ровно»: раньше точка бралась на луче из центра
 * к соседу, и у плоского широкого узла луч выходил через низ — стрелка
 * втыкалась в угол по касательной, хотя сосед был сбоку.
 */
export function anchor(n: Node, side: Side, off = 0): Pt {
	const k = REACH.get(n.shape)?.[side] ?? 1
	const d = NORMAL[side]
	const p = { x: cx(n) + d.x * (n.aw / 2) * k, y: cy(n) + d.y * (n.ah / 2) * k }
	if (off) {
		if (d.y === 0) p.y += off
		else p.x += off
	}
	return p
}

/**
 * Длина плоского участка грани — по нему можно разводить порты.
 * Ноль значит «не разводить»: у ромба и шестиугольника по оси вершина,
 * у круга и боков стадиона дуга, и смещение вдоль грани увело бы точку
 * внутрь фигуры или в пустоту рядом с ней.
 */
function flatSpan(n: Node, side: Side): number {
	const horiz = side === 'l' || side === 'r'
	if (n.shape === 'rect' || n.shape === 'round') return horiz ? n.ah : n.aw
	if (n.shape === 'stadium') return horiz ? 0 : Math.max(0, n.aw - n.ah)
	return 0
}

const PORT_STEP = 16
/** Не подходить к углу грани ближе, чем на столько. */
const PORT_PAD = 10

interface Slot {
	uid: string
	end: 0 | 1
	/** Координата соседа поперёк грани — по ней сортируем, чтобы не плодить пересечения. */
	key: number
	span: number
}

/**
 * Смещения концов вдоль грани. Без них несколько связей, входящих в один узел
 * с одной стороны, сходятся в одну точку и наконечники ложатся друг на друга.
 * Возвращает только тех, кого действительно двигаем: по смещению на конец.
 */
export function edgePorts(edges: Edge[]): Map<string, [number, number]> {
	const slots = new Map<string, Slot[]>()
	const add = (n: Node, side: Side, uid: string, end: 0 | 1, toward: Pt) => {
		const span = flatSpan(n, side)
		if (span <= 0) return
		const g = `${n.uid}|${side}`
		let list = slots.get(g)
		if (!list) slots.set(g, (list = []))
		list.push({ uid, end, key: side === 'l' || side === 'r' ? toward.y : toward.x, span })
	}

	for (const e of edges) {
		if (e.from === e.to) continue
		const near = e.bend[0] ?? { x: cx(e.to), y: cy(e.to) }
		const far = e.bend[e.bend.length - 1] ?? { x: cx(e.from), y: cy(e.from) }
		add(e.from, sideToward(e.from, near), e.uid, 0, near)
		add(e.to, sideToward(e.to, far), e.uid, 1, far)
	}

	const out = new Map<string, [number, number]>()
	for (const list of slots.values()) {
		if (list.length < 2) continue
		list.sort((a, b) => a.key - b.key)
		const span = Math.max(0, list[0]!.span - PORT_PAD * 2)
		const step = Math.min(PORT_STEP, span / (list.length - 1))
		if (step <= 0.5) continue
		for (let i = 0; i < list.length; i++) {
			const s = list[i]!
			const cur = out.get(s.uid) ?? [0, 0]
			cur[s.end] = (i - (list.length - 1) / 2) * step
			out.set(s.uid, cur)
		}
	}
	return out
}

/** Сторона, которой узел повёрнут к точке: по преобладающему направлению. */
export function sideToward(n: Node, to: Pt): Side {
	const dx = to.x - cx(n)
	const dy = to.y - cy(n)
	return Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 'r' : 'l') : dy >= 0 ? 'b' : 't'
}

/**
 * Ребро mindmap: кубическая Безье с горизонтальными касательными на обоих концах.
 * Контрольные точки отодвинуты на половину пролёта и чуть сильнее при большом
 * перепаде по вертикали — иначе длинные рёбра выглядят вялыми, а короткие
 * с большим перепадом ломаются.
 */
export function treePath(
	parent: Node,
	child: Node,
	vertical = false,
	angular = false,
	/**
	 * Толщина подчёркивания у родителя и у ребёнка — она же толщина ветки
	 * в оформлении `classic`. Задана — значит ветка входит не в середину
	 * грани, а в само подчёркивание, и тем же штрихом идёт под подписью
	 * до её дальнего края. Тогда линия и подчёркивание читаются как одна
	 * ветка, вдоль которой написаны слова, а не как подпись рядом с линией.
	 *
	 * Целится она в середину подчёркивания по толщине, а не в низ узла:
	 * штрих ложится на путь серединой, и пока путь шёл по низу, ветка
	 * свешивалась на половину своей толщины ниже линии под подписью —
	 * на стыке была ступенька, тем заметнее, чем толще ветка и крупнее зум.
	 *
	 * У вертикального дерева низ — направление роста, поэтому ветка входит
	 * туда же, куда и раньше, а подчёркивание дорисовывается отдельно.
	 */
	rule: { from: number; to: number } | null = null
): string {
	const dir = child.side
	// Полтолщины вверх от низа узла — там середина подчёркивания.
	const lift1 = rule ? rule.from / 2 : 0
	const lift2 = rule ? rule.to / 2 : 0
	// Горизонтальное и вертикальное дерево — одна и та же задача в повёрнутых
	// осях, поэтому считаем в осях «вдоль ветки / поперёк», а в конце
	// раскладываем обратно.
	const along1 = vertical
		? dir === 1
			? parent.ay + parent.ah - lift1
			: parent.ay
		: dir === 1
			? parent.ax + parent.aw
			: parent.ax
	const across1 = vertical ? cx(parent) : rule ? parent.ay + parent.ah - lift1 : cy(parent)
	const along2 = vertical
		? dir === 1
			? child.ay
			: child.ay + child.ah - lift2
		: dir === 1
			? child.ax
			: child.ax + child.aw
	const across2 = vertical ? cx(child) : rule ? child.ay + child.ah - lift2 : cy(child)

	const pt = (a: number, b: number) => (vertical ? `${f(b)},${f(a)}` : `${f(a)},${f(b)}`)

	/**
	 * Подчёркивание под подписью ребёнка — тем же штрихом, что и ветка.
	 *
	 * Отдельным подпутём, а не продолжением кривой: в вертикальном дереве
	 * ветка входит сверху, и дорисовать линию одним росчерком оттуда нечем.
	 * В горизонтальном подпуть начинается ровно там, где кончилась кривая,
	 * — концы той же толщины на той же линии, стыка не видно.
	 */
	const under = rule ? `M${f(child.ax)},${f(child.ay + child.ah - lift2)}H${f(child.ax + child.aw)}` : ''

	if (angular) {
		// Ломаная со скруглёнными углами: выходим вдоль ветки, сворачиваем
		// поперёк, доходим до ребёнка. Радиус ограничен половиной пролёта,
		// иначе на коротких рёбрах дуги наложатся друг на друга.
		const mid = (along1 + along2) / 2
		const da = Math.abs(along2 - along1)
		const db = Math.abs(across2 - across1)
		const r = Math.max(0, Math.min(10, da / 2, db / 2))
		const sa = along2 >= along1 ? 1 : -1
		const sb = across2 >= across1 ? 1 : -1
		if (r < 1) return `M${pt(along1, across1)}L${pt(along2, across2)}${under}`
		return (
			`M${pt(along1, across1)}` +
			`L${pt(mid - r * sa, across1)}` +
			`Q${pt(mid, across1)} ${pt(mid, across1 + r * sb)}` +
			`L${pt(mid, across2 - r * sb)}` +
			`Q${pt(mid, across2)} ${pt(mid + r * sa, across2)}` +
			`L${pt(along2, across2)}` +
			under
		)
	}

	const da = Math.abs(along2 - along1)
	const bend = Math.max(da * 0.5, Math.min(da * 0.5 + Math.abs(across2 - across1) * 0.25, da * 0.9))
	const c1 = along1 + bend * dir
	const c2 = along2 - bend * dir
	return `M${pt(along1, across1)}C${pt(c1, across1)} ${pt(c2, across2)} ${pt(along2, across2)}${under}`
}

const f = (v: number) => (Math.round(v * 10) / 10).toString()

const deg = (x: number, y: number) => (Math.atan2(y, x) * 180) / Math.PI

interface Seg {
	a: Pt
	c1: Pt
	c2: Pt
	b: Pt
}

/**
 * Длина «уса» на конце линии. Вдоль нормали — половина пролёта, чтобы кривая
 * успела развернуться; за боковой снос добавляем немного, иначе при большом
 * смещении линия выходит из грани и сразу ломается вбок. Сосед позади значит,
 * что узлы стоят спиной друг к другу: там ус нужен длиннее, чтобы линия обошла
 * бок, а не вернулась в себя.
 */
function reachOut(from: Pt, to: Pt, dir: Pt): number {
	const ax = to.x - from.x
	const ay = to.y - from.y
	const along = ax * dir.x + ay * dir.y
	const across = Math.abs(ax * dir.y - ay * dir.x)
	const dist = Math.hypot(ax, ay)
	// Потолок в 0.75 пролёта держит перехлёст усов в узде: без него при узком
	// пролёте и большом сносе линия уходит наружу дальше, чем весь пролёт,
	// и возвращается крючком.
	const base = along > 0 ? Math.min(along * 0.5 + across * 0.15, along * 0.75) : Math.max(across * 0.4, 34)
	return Math.min(Math.max(base, Math.min(14, dist * 0.5)), 220)
}

/**
 * Кубическая цепочка через точки: внутри Катмулл—Ром, а касательные на концах
 * заданы жёстко. Это и есть «ровно» — линия отходит от грани и входит в неё
 * перпендикулярно, и наконечник ставится по той же касательной, а не по хорде.
 */
function chain(pts: Pt[], out: Pt, into: Pt): Seg[] {
	const n = pts.length
	const tan = pts.map((_, i) => {
		const prev = pts[i - 1] ?? pts[i]!
		const next = pts[i + 1] ?? pts[i]!
		return { x: (next.x - prev.x) / 6, y: (next.y - prev.y) / 6 }
	})
	const s0 = reachOut(pts[0]!, pts[1]!, out)
	const first = { x: out.x * s0, y: out.y * s0 }
	const s1 = reachOut(pts[n - 1]!, pts[n - 2]!, { x: -into.x, y: -into.y })
	const last = { x: into.x * s1, y: into.y * s1 }

	const segs: Seg[] = []
	for (let i = 0; i < n - 1; i++) {
		const a = pts[i]!
		const b = pts[i + 1]!
		const ta = i === 0 ? first : tan[i]!
		const tb = i + 1 === n - 1 ? last : tan[i + 1]!
		segs.push({ a, c1: { x: a.x + ta.x, y: a.y + ta.y }, c2: { x: b.x - tb.x, y: b.y - tb.y }, b })
	}
	return segs
}

function draw(segs: Seg[]): string {
	let d = `M${f(segs[0]!.a.x)},${f(segs[0]!.a.y)}`
	for (const s of segs) d += `C${f(s.c1.x)},${f(s.c1.y)} ${f(s.c2.x)},${f(s.c2.y)} ${f(s.b.x)},${f(s.b.y)}`
	return d
}

function at(s: Seg, u: number): Pt {
	const v = 1 - u
	const k0 = v * v * v
	const k1 = 3 * v * v * u
	const k2 = 3 * v * u * u
	const k3 = u * u * u
	return {
		x: k0 * s.a.x + k1 * s.c1.x + k2 * s.c2.x + k3 * s.b.x,
		y: k0 * s.a.y + k1 * s.c1.y + k2 * s.c2.y + k3 * s.b.y,
	}
}

/**
 * Середина по длине самой кривой, а не ломаной по её опорным точкам: подпись
 * должна лежать на линии, а у выгнутого ребра это заметно разные места.
 */
/** Кривая ломаной: по ней считаются и середина, и пересечения с соседями. */
function sample(segs: Seg[], step = 10): Pt[] {
	const pts: Pt[] = [segs[0]!.a]
	for (const s of segs) for (let i = 1; i <= step; i++) pts.push(at(s, i / step))
	return pts
}

function midOf(segs: Seg[]): Pt {
	const pts = sample(segs)
	const len = (i: number) => Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y)
	let total = 0
	for (let i = 1; i < pts.length; i++) total += len(i)
	let acc = 0
	for (let i = 1; i < pts.length; i++) {
		const l = len(i)
		if (acc + l >= total / 2) {
			const t = l === 0 ? 0 : (total / 2 - acc) / l
			return {
				x: pts[i - 1]!.x + (pts[i]!.x - pts[i - 1]!.x) * t,
				y: pts[i - 1]!.y + (pts[i]!.y - pts[i - 1]!.y) * t,
			}
		}
		acc += l
	}
	return pts[pts.length - 1]!
}

/**
 * Пересечения связей между собой.
 *
 * Там, где две линии накладываются, непонятно, какая куда идёт, — и это не
 * мелочь: на схеме из двух десятков шагов перепутанная ветка меняет смысл.
 * Whimsical решает это разрывом: нижняя линия прерывается, верхняя идёт
 * сплошной. Нам нужно только найти места разрывов; рисует их вид.
 *
 * Сверху оказывается та связь, что идёт в списке позже: порядок рисования
 * и так такой, поэтому разрыв совпадает с тем, что человек видит.
 */
export function crossings(lines: { uid: string; pts: Pt[] }[]): Map<string, Pt[]> {
	const out = new Map<string, Pt[]>()
	// Концы линий сходятся на гранях узлов — это стыки, а не пересечения.
	const SKIP_ENDS = 12

	const boxOf = (pts: Pt[]) => {
		let x0 = Infinity
		let y0 = Infinity
		let x1 = -Infinity
		let y1 = -Infinity
		for (const p of pts) {
			x0 = Math.min(x0, p.x)
			y0 = Math.min(y0, p.y)
			x1 = Math.max(x1, p.x)
			y1 = Math.max(y1, p.y)
		}
		return { x0, y0, x1, y1 }
	}
	const boxes = lines.map((l) => boxOf(l.pts))

	for (let j = 1; j < lines.length; j++) {
		const b = lines[j]!
		if (b.pts.length < 2) continue
		const hits: Pt[] = []
		for (let i = 0; i < j; i++) {
			const a = lines[i]!
			if (a.pts.length < 2) continue
			// Отсев по рамке: большинство пар не пересекается вовсе, и считать
			// для них сотни отрезков незачем.
			const ba = boxes[i]!
			const bb = boxes[j]!
			if (ba.x1 < bb.x0 || bb.x1 < ba.x0 || ba.y1 < bb.y0 || bb.y1 < ba.y0) continue

			for (let p = 1; p < a.pts.length; p++) {
				const a0 = a.pts[p - 1]!
				const a1 = a.pts[p]!
				for (let q = 1; q < b.pts.length; q++) {
					const b0 = b.pts[q - 1]!
					const b1 = b.pts[q]!
					const hit = cross(a0, a1, b0, b1)
					if (!hit) continue
					if (nearEnd(hit, a.pts, SKIP_ENDS) || nearEnd(hit, b.pts, SKIP_ENDS)) continue
					hits.push(hit)
				}
			}
		}
		if (hits.length) out.set(b.uid, hits)
	}
	return out
}

function nearEnd(p: Pt, pts: Pt[], r: number): boolean {
	const a = pts[0]!
	const z = pts[pts.length - 1]!
	return Math.hypot(p.x - a.x, p.y - a.y) < r || Math.hypot(p.x - z.x, p.y - z.y) < r
}

/** Точка пересечения двух отрезков, если она есть строго внутри обоих. */
function cross(a0: Pt, a1: Pt, b0: Pt, b1: Pt): Pt | null {
	const dax = a1.x - a0.x
	const day = a1.y - a0.y
	const dbx = b1.x - b0.x
	const dby = b1.y - b0.y
	const den = dax * dby - day * dbx
	if (den === 0) return null
	const t = ((b0.x - a0.x) * dby - (b0.y - a0.y) * dbx) / den
	const u = ((b0.x - a0.x) * day - (b0.y - a0.y) * dax) / den
	if (t <= 0 || t >= 1 || u <= 0 || u >= 1) return null
	return { x: a0.x + dax * t, y: a0.y + day * t }
}

export interface EdgeGeom {
	d: string
	/** Середина линии — туда кладём подпись. */
	mid: Pt
	/** Конец и угол в градусах — туда ставим наконечник. */
	tip: Pt
	angle: number
	/** Та же линия ломаной — по ней ищутся пересечения с соседями. */
	pts: Pt[]
	/**
	 * Середина каждого участка между опорными точками. По ним ставятся ручки
	 * «добавить точку изгиба»: на самой кривой, а не на хорде, — иначе у гнутой
	 * связи ручка висела бы в стороне от линии, за которую её тянут.
	 */
	mids: Pt[]
}

/** Петля на себя: аккуратная дуга справа от блока. */
function selfLoop(n: Node): EdgeGeom {
	const r = Math.max(18, n.ah * 0.45)
	const x = n.ax + n.aw
	const y1 = cy(n) - n.ah * 0.22
	const y2 = cy(n) + n.ah * 0.22
	const c2 = { x: x + r * 1.8, y: y2 + r }
	const tip = { x, y: y2 }
	return {
		d: `M${f(x)},${f(y1)}C${f(x + r * 1.8)},${f(y1 - r)} ${f(c2.x)},${f(c2.y)} ${f(tip.x)},${f(tip.y)}`,
		mid: { x: x + r * 1.35, y: cy(n) },
		tip,
		// Угол считаем из самой кривой: вручную записанный был зеркальным,
		// и наконечник петли смотрел вниз вместо верха.
		angle: deg(tip.x - c2.x, tip.y - c2.y),
		// Петля висит сбоку от узла и ни с чем не пересекается по делу.
		pts: [],
		// Петлю не гнут: она и так дуга вокруг своего узла.
		mids: [],
	}
}

export function flowGeom(e: Edge, port?: [number, number]): EdgeGeom {
	if (e.from === e.to) return selfLoop(e.from)

	const inner = e.bend
	const firstTarget = inner[0] ?? { x: cx(e.to), y: cy(e.to) }
	const lastSource = inner[inner.length - 1] ?? { x: cx(e.from), y: cy(e.from) }

	const fromSide = sideToward(e.from, firstTarget)
	const toSide = sideToward(e.to, lastSource)
	const out = NORMAL[fromSide]
	// Входит линия навстречу внешней нормали стороны, в которую упирается.
	// `|| 0` убирает минус-ноль: с ним atan2 даёт −180 вместо 180.
	const into = { x: -NORMAL[toSide].x || 0, y: -NORMAL[toSide].y || 0 }
	const angle = deg(into.x, into.y)

	const start = anchor(e.from, fromSide, port?.[0])
	const end = anchor(e.to, toSide, port?.[1])
	const pts: Pt[] = [start, ...inner, end]

	if (pts.length === 2 && start.x === end.x && start.y === end.y) {
		return { d: `M${f(start.x)},${f(start.y)}`, mid: start, tip: end, angle, pts: [start], mids: [] }
	}

	const segs = chain(pts, out, into)
	return {
		d: draw(segs),
		mid: midOf(segs),
		tip: end,
		angle,
		pts: sample(segs, 8),
		mids: segs.map((s) => at(s, 0.5)),
	}
}

/** Предпросмотр связи: та же точка выхода, второй конец — под курсором. */
export function previewPath(from: Node, to: Pt): string {
	const side = sideToward(from, to)
	const a = anchor(from, side)
	const horiz = NORMAL[side].y === 0
	const mx = (a.x + to.x) / 2
	const my = (a.y + to.y) / 2
	const c1 = horiz ? { x: mx, y: a.y } : { x: a.x, y: my }
	const c2 = horiz ? { x: mx, y: to.y } : { x: to.x, y: my }
	return `M${f(a.x)},${f(a.y)}C${f(c1.x)},${f(c1.y)} ${f(c2.x)},${f(c2.y)} ${f(to.x)},${f(to.y)}`
}

/**
 * Плавная кривая через точки: кривая настроения у journey это тренд,
 * а не ступеньки.
 *
 * Управляющие точки обеих половин сегмента стоят на одной вертикали —
 * на середине между соседями, — поэтому в каждой точке кривая горизонтальна
 * и нигде не выходит за полосу между соседними значениями. Без этого «3, 5, 3»
 * выгибалось бы выше пятёрки.
 */
export function smoothPath(pts: Pt[]): string {
	const first = pts[0]
	if (!first) return ''
	let d = `M${f(first.x)},${f(first.y)}`
	for (let i = 0; i < pts.length - 1; i++) {
		const a = pts[i]!
		const b = pts[i + 1]!
		const mx = (a.x + b.x) / 2
		d += `C${f(mx)},${f(a.y)} ${f(mx)},${f(b.y)} ${f(b.x)},${f(b.y)}`
	}
	return d
}

/** Треугольный наконечник как отдельный path — так он красится вместе с ребром. */
export function arrowHead(tip: Pt, angle: number, size = 11): string {
	const a = (angle * Math.PI) / 180
	const back = size
	const half = size * 0.42
	const bx = tip.x - Math.cos(a) * back
	const by = tip.y - Math.sin(a) * back
	const nx = -Math.sin(a) * half
	const ny = Math.cos(a) * half
	return `M${f(tip.x)},${f(tip.y)}L${f(bx + nx)},${f(by + ny)}L${f(bx - nx)},${f(by - ny)}Z`
}
