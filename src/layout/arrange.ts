/*
 * Выравнивание и распределение выделенного.
 *
 * Обе операции возвращают смещения, а не новые координаты: двигает узлы
 * приложение, одним шагом истории на всё выделение. По шагу на узел означало
 * бы, что отмена разбирает групповое действие по частям.
 *
 * Работает это только по схеме в ручном режиме: в карте место узла задаёт
 * дерево, и двигать его руками нечем.
 */

import { union } from '../rect.ts'
import type { Rect } from '../types.ts'

/** Край или ось общего габарита, по которой равняемся. */
export type AlignEdge = 'l' | 'r' | 'cx' | 't' | 'b' | 'cy'

export interface Shift {
	dx: number
	dy: number
}

const still = (rects: Rect[]): Shift[] => rects.map(() => ({ dx: 0, dy: 0 }))

/** Выровнять по краю или оси общего габарита группы. */
export function align(rects: Rect[], edge: AlignEdge): Shift[] {
	const b = union(rects)
	if (!b || rects.length < 2) return still(rects)
	return rects.map((r) => {
		switch (edge) {
			case 'l':
				return { dx: b.x - r.x, dy: 0 }
			case 'r':
				return { dx: b.x + b.w - (r.x + r.w), dy: 0 }
			case 'cx':
				return { dx: b.x + b.w / 2 - (r.x + r.w / 2), dy: 0 }
			case 't':
				return { dx: 0, dy: b.y - r.y }
			case 'b':
				return { dx: 0, dy: b.y + b.h - (r.y + r.h) }
			default:
				return { dx: 0, dy: b.y + b.h / 2 - (r.y + r.h / 2) }
		}
	})
}

/**
 * Разложить с равными зазорами между габаритами.
 *
 * Равняются именно зазоры, а не расстояния между центрами: у узлов разной
 * ширины равные центры дают разные промежутки, и глаз видит кривизну.
 * Крайние остаются на месте — распределение прибирает промежутки, а не
 * раздвигает группу.
 */
export function distribute(rects: Rect[], axis: 'x' | 'y'): Shift[] {
	const out = still(rects)
	if (rects.length < 3) return out

	const lo = (r: Rect) => (axis === 'x' ? r.x : r.y)
	const size = (r: Rect) => (axis === 'x' ? r.w : r.h)
	// Порядок берётся по координате, а не по порядку выделения: человек
	// выделяет как попало, а раскладывать надо слева направо.
	const order = rects.map((_, i) => i).sort((a, b) => lo(rects[a]!) - lo(rects[b]!))
	const first = rects[order[0]!]!
	const last = rects[order[order.length - 1]!]!
	const span = lo(last) + size(last) - lo(first)
	const total = order.reduce((s, i) => s + size(rects[i]!), 0)
	const gap = (span - total) / (order.length - 1)

	let at = lo(first)
	for (const i of order) {
		const r = rects[i]!
		const d = at - lo(r)
		out[i] = axis === 'x' ? { dx: d, dy: 0 } : { dx: 0, dy: d }
		at += size(r) + gap
	}
	return out
}
