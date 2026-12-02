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
}

export interface Snap {
	dx: number
	dy: number
	guides: Guide[]
}

const lines = (r: Rect, axis: 'x' | 'y') =>
	axis === 'x' ? [r.x, r.x + r.w / 2, r.x + r.w] : [r.y, r.y + r.h / 2, r.y + r.h]

const span = (r: Rect, axis: 'x' | 'y'): [number, number] =>
	axis === 'x' ? [r.y, r.y + r.h] : [r.x, r.x + r.w]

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
 * Куда дотянуть узел и какие линии при этом показать.
 *
 * `tol` — в тех же единицах, что и прямоугольники. Вызывающая сторона делит
 * экранный допуск на масштаб: прилипание должно ощущаться одинаково и на
 * общем плане, и вблизи.
 */
export function snap(moving: Rect, others: Rect[], tol: number): Snap {
	const x = along(moving, others, tol, 'x')
	const y = along(moving, others, tol, 'y')
	return {
		dx: x?.delta ?? 0,
		dy: y?.delta ?? 0,
		guides: [x?.guide, y?.guide].filter((g): g is Guide => !!g),
	}
}
