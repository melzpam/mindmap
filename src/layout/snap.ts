/*
 * Прилипание при ручном переносе.
 *
 * Пока схему раскладывает алгоритм, она аккуратна сама по себе. Первый же
 * перенос руками переводит блок в ручной режим — и дальше узлы встают на
 * глаз, то есть почти ровно и потому заметно криво. Прилипание убирает
 * именно этот разрыв: узел, который человек ведёт почти вровень с соседом,
 * дотягивается до него сам.
 *
 * Считается это по шести линиям у каждого прямоугольника: три по горизонтали
 * (левый край, центр, правый) и три по вертикали. Совпадение ищется между
 * любой парой — левый край может встать по центру соседа, если человек ведёт
 * именно туда.
 */

import type { Rect } from '../types.ts'

export interface Guide {
	/** Вдоль какой оси тянется линия: 'x' — вертикальная, 'y' — горизонтальная. */
	axis: 'x' | 'y'
	/** Координата линии. */
	at: number
	/** Отрезок, который линия покрывает по другой оси. */
	from: number
	to: number
	/** Размер зазора. Есть только у меток интервала, у выравнивания его нет. */
	label?: string
}

export interface Snap {
	dx: number
	dy: number
	guides: Guide[]
}

/** Найденный ритм: насколько подвинуть и какие зазоры показать. */
interface Spacing {
	delta: number
	guides: Guide[]
}

/** Сетка холста: шаг и допуск прилипания. */
export interface Grid {
	/** Шаг в мировых единицах — ровно тот, с которым нарисованы точки. */
	step: number
	tol: number
}

const lines = (r: Rect, axis: 'x' | 'y') =>
	axis === 'x' ? [r.x, r.x + r.w / 2, r.x + r.w] : [r.y, r.y + r.h / 2, r.y + r.h]

const span = (r: Rect, axis: 'x' | 'y'): [number, number] =>
	axis === 'x' ? [r.y, r.y + r.h] : [r.x, r.x + r.w]

/** Начало, размер и конец прямоугольника вдоль оси, по которой считаем. */
const lo = (r: Rect, axis: 'x' | 'y') => (axis === 'x' ? r.x : r.y)
const size = (r: Rect, axis: 'x' | 'y') => (axis === 'x' ? r.w : r.h)
const hi = (r: Rect, axis: 'x' | 'y') => lo(r, axis) + size(r, axis)

/**
 * Те, кто стоит с ведомым в одном ряду — перекрывается с ним по другой оси.
 * Расстояние до узла, разъехавшегося поперёк, ничего не говорит ни о ритме,
 * ни о зазоре: мерить его значит мерить пустоту между разными рядами.
 */
function rowOf(m: Rect, others: Rect[], axis: 'x' | 'y') {
	const [mc0, mc1] = span(m, axis)
	return others.filter((o) => {
		const [c0, c1] = span(o, axis)
		return c0 < mc1 - 0.5 && mc0 < c1 - 0.5
	})
}

/**
 * Ближайшие соседи по ряду до и после ведомого. Касание считается соседством:
 * допуск в полпикселя закрывает округление раскладки.
 */
function neighbours(m: Rect, row: Rect[], axis: 'x' | 'y') {
	const before = row.filter((o) => hi(o, axis) <= lo(m, axis) + 0.5)
	const after = row.filter((o) => lo(o, axis) >= hi(m, axis) - 0.5)
	return {
		left: before.length ? before.reduce((a, b) => (hi(a, axis) >= hi(b, axis) ? a : b)) : null,
		right: after.length ? after.reduce((a, b) => (lo(a, axis) <= lo(b, axis) ? a : b)) : null,
	}
}

/**
 * Метка зазора: линия поперёк оси замера с числом посередине. Подпись и делает
 * её меткой — по ней вид отличает замер от линии выравнивания.
 */
const gapGuide = (axis: 'x' | 'y', at: number, from: number, to: number): Guide => ({
	axis: axis === 'x' ? 'y' : 'x',
	at,
	from,
	to,
	label: String(Math.round(to - from)),
})

/**
 * Притяжение к сетке. Тянется начало прямоугольника, а не центр и не три
 * линии сразу: размеры узлов шагу не кратны, так что на сетку в любом случае
 * встаёт один край, — и пусть это будет тот, по которому узлы и равняют.
 */
function toGrid(v: number, g: Grid): number {
	const delta = Math.round(v / g.step) * g.step - v
	return Math.abs(delta) <= g.tol ? delta : 0
}

/** Лучшее совпадение по одной оси: насколько подвинуть и к какой линии. */
function along(moving: Rect, others: Rect[], tol: number, axis: 'x' | 'y') {
	let best: { delta: number; at: number } | null = null
	for (const o of others) {
		for (const a of lines(moving, axis)) {
			for (const b of lines(o, axis)) {
				const delta = b - a
				if (Math.abs(delta) > tol) continue
				// При равной близости выигрывает первая найденная: порядок узлов
				// стабилен, поэтому и выбор не мигает между кадрами.
				if (!best || Math.abs(delta) < Math.abs(best.delta) - 1e-9) best = { delta, at: b }
			}
		}
	}
	if (!best) return null

	// Линию рисуем через всех, кто на ней стоит, а не только через ближайшего:
	// именно это и показывает, по чему выравнивание произошло.
	const moved: Rect =
		axis === 'x' ? { ...moving, x: moving.x + best.delta } : { ...moving, y: moving.y + best.delta }
	let from = span(moved, axis)[0]
	let to = span(moved, axis)[1]
	for (const o of others) {
		if (!lines(o, axis).some((v) => Math.abs(v - best!.at) < 0.5)) continue
		const [a, b] = span(o, axis)
		from = Math.min(from, a)
		to = Math.max(to, b)
	}
	return { delta: best.delta, guide: { axis, at: best.at, from, to } as Guide }
}

/**
 * Равные интервалы. Два случая, и оба про ритм, а не про линию:
 *
 * — узел ведут между двумя соседями: он встаёт так, чтобы зазор слева
 *   сравнялся с зазором справа;
 * — соседи есть только с одной стороны: узел подхватывает шаг, который эта
 *   пара уже задала, и встаёт за ней в ту же клетку.
 *
 * Считаются только те, кто стоит с ведомым в одном ряду: расстояние до узла,
 * разъехавшегося поперёк, ничего не говорит о ритме.
 */
function spacing(m: Rect, others: Rect[], tol: number, axis: 'x' | 'y'): Spacing | null {
	const row = rowOf(m, others, axis)
	if (row.length < 2) return null
	const { left, right } = neighbours(m, row, axis)

	// Обе метки идут по одной линии, иначе они не читаются как один замер.
	// Линия эта — дальний край ведомого узла, а не его середина: по середине
	// метка легла бы ровно на связь, которая в схеме слева направо идёт как
	// раз там. Отступ от края добавляет вид: он должен быть экранным.
	const mark = (from: number, to: number) => gapGuide(axis, span(m, axis)[1], from, to)

	if (left && right) {
		const free = lo(right, axis) - hi(left, axis) - size(m, axis)
		if (free < 2) return null
		const gap = free / 2
		const delta = hi(left, axis) + gap - lo(m, axis)
		if (Math.abs(delta) > tol) return null
		const start = hi(left, axis)
		return {
			delta,
			guides: [mark(start, start + gap), mark(start + gap + size(m, axis), lo(right, axis))],
		}
	}

	const side = left ?? right
	if (!side) return null
	// Пару, задавшую шаг, ищем дальше по ряду — за ближайшим соседом.
	const rest = row.filter((o) =>
		left ? hi(o, axis) <= lo(side, axis) + 0.5 : lo(o, axis) >= hi(side, axis) - 0.5
	)
	if (!rest.length) return null
	const next = left
		? rest.reduce((a, b) => (hi(a, axis) >= hi(b, axis) ? a : b))
		: rest.reduce((a, b) => (lo(a, axis) <= lo(b, axis) ? a : b))
	const step = left ? lo(side, axis) - hi(next, axis) : lo(next, axis) - hi(side, axis)
	if (step < 2) return null

	const target = left ? hi(side, axis) + step : lo(side, axis) - step - size(m, axis)
	const delta = target - lo(m, axis)
	if (Math.abs(delta) > tol) return null
	return {
		delta,
		guides: left
			? [mark(hi(next, axis), lo(side, axis)), mark(hi(side, axis), target)]
			: [mark(target + size(m, axis), lo(side, axis)), mark(hi(side, axis), lo(next, axis))],
	}
}

/**
 * Куда дотянуть узел и какие линии при этом показать.
 *
 * `tol` — в тех же единицах, что и прямоугольники. Вызывающая сторона делит
 * экранный допуск на масштаб: прилипание должно ощущаться одинаково и на
 * общем плане, и вблизи.
 */
export function snap(moving: Rect, others: Rect[], tol: number, grid?: Grid | null): Snap {
	const x = along(moving, others, tol, 'x')
	const y = along(moving, others, tol, 'y')
	// Интервал — подсказка второго ряда: по оси, где выравнивание нашло линию,
	// решает оно. Иначе два прилипания тянули бы узел каждое в свою сторону.
	const sx = x ? null : spacing(moving, others, tol, 'x')
	const sy = y ? null : spacing(moving, others, tol, 'y')
	// Сетка — третьим номером и по той же причине: ровно по соседу лучше, чем
	// ровно по сетке. Линию она не рисует — точки холста и есть эта линия.
	const gx = grid && !x && !sx ? toGrid(moving.x, grid) : 0
	const gy = grid && !y && !sy ? toGrid(moving.y, grid) : 0
	return {
		dx: x?.delta ?? sx?.delta ?? gx,
		dy: y?.delta ?? sy?.delta ?? gy,
		guides: [x?.guide, y?.guide, ...(sx?.guides ?? []), ...(sy?.guides ?? [])].filter(
			(g): g is Guide => !!g
		),
	}
}

/**
 * Замер: расстояния до ближайших соседей с четырёх сторон.
 *
 * Прилипание отвечает на вопрос «куда встать», замер — на вопрос «а где я
 * сейчас». Поэтому он ничего не двигает и ничего не ищет в допуске: берёт
 * соседей по ряду и по колонке и возвращает готовые метки зазоров — те же,
 * которыми показываются равные интервалы, потому что это то же самое знание.
 *
 * Соседи вплотную (зазор меньше пикселя) метки не получают: мерить там нечего,
 * а линия нулевой длины на экране выглядит как мусор.
 */
export function measure(target: Rect, others: Rect[]): Guide[] {
	const out: Guide[] = []
	for (const axis of ['x', 'y'] as const) {
		const { left, right } = neighbours(target, rowOf(target, others, axis), axis)
		const at = span(target, axis)[1]
		const add = (from: number, to: number) => {
			if (to - from >= 1) out.push(gapGuide(axis, at, from, to))
		}
		if (left) add(hi(left, axis), lo(target, axis))
		if (right) add(hi(target, axis), lo(right, axis))
	}
	return out
}
