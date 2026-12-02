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

const lines = (r: Rect, axis: 'x' | 'y') =>
	axis === 'x' ? [r.x, r.x + r.w / 2, r.x + r.w] : [r.y, r.y + r.h / 2, r.y + r.h]

const span = (r: Rect, axis: 'x' | 'y'): [number, number] =>
	axis === 'x' ? [r.y, r.y + r.h] : [r.x, r.x + r.w]

/** Начало, размер и конец прямоугольника вдоль оси, по которой считаем. */
const lo = (r: Rect, axis: 'x' | 'y') => (axis === 'x' ? r.x : r.y)
const size = (r: Rect, axis: 'x' | 'y') => (axis === 'x' ? r.w : r.h)
const hi = (r: Rect, axis: 'x' | 'y') => lo(r, axis) + size(r, axis)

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
	const [mc0, mc1] = span(m, axis)
	const row = others.filter((o) => {
		const [c0, c1] = span(o, axis)
		return c0 < mc1 - 0.5 && mc0 < c1 - 0.5
	})
	if (row.length < 2) return null

	const before = row.filter((o) => hi(o, axis) <= lo(m, axis) + 0.5)
	const after = row.filter((o) => lo(o, axis) >= hi(m, axis) - 0.5)
	const left = before.length ? before.reduce((a, b) => (hi(a, axis) >= hi(b, axis) ? a : b)) : null
	const right = after.length ? after.reduce((a, b) => (lo(a, axis) <= lo(b, axis) ? a : b)) : null

	// Обе метки идут по одной линии, иначе они не читаются как один замер.
	// Линия эта — дальний край ведомого узла, а не его середина: по середине
	// метка легла бы ровно на связь, которая в схеме слева направо идёт как
	// раз там. Отступ от края добавляет вид: он должен быть экранным.
	const mark = (from: number, to: number): Guide => ({
		axis: axis === 'x' ? 'y' : 'x',
		at: mc1,
		from,
		to,
		label: String(Math.round(to - from)),
	})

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
export function snap(moving: Rect, others: Rect[], tol: number): Snap {
	const x = along(moving, others, tol, 'x')
	const y = along(moving, others, tol, 'y')
	// Интервал — подсказка второго ряда: по оси, где выравнивание нашло линию,
	// решает оно. Иначе два прилипания тянули бы узел каждое в свою сторону.
	const sx = x ? null : spacing(moving, others, tol, 'x')
	const sy = y ? null : spacing(moving, others, tol, 'y')
	return {
		dx: x?.delta ?? sx?.delta ?? 0,
		dy: y?.delta ?? sy?.delta ?? 0,
		guides: [x?.guide, y?.guide, ...(sx?.guides ?? []), ...(sy?.guides ?? [])].filter(
			(g): g is Guide => !!g
		),
	}
}
