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

export type Dir = 'l' | 'r' | 'u' | 'd'

/**
 * Ближайший узел в сторону стрелки — чем ходят по схеме, где дерева нет.
 *
 * Ищется в конусе, а не в полосе напротив: строго напротив соседа может
 * не оказаться вовсе, а глазами человек всё равно видит «вон тот, правее
 * и выше». Конус в сорок пять градусов — это и есть «в ту сторону».
 *
 * Внутри конуса выигрывает ближайший, но отклонение вбок считается вдвое
 * дороже движения вперёд: иначе «направо» то и дело уводило бы по диагонали,
 * хотя прямо справа кто-то есть.
 */
export function nearest(from: Rect, others: Rect[], dir: Dir): number {
	const cx = from.x + from.w / 2
	const cy = from.y + from.h / 2
	let best = -1
	let score = Infinity
	others.forEach((r, i) => {
		const dx = r.x + r.w / 2 - cx
		const dy = r.y + r.h / 2 - cy
		const along = dir === 'l' ? -dx : dir === 'r' ? dx : dir === 'u' ? -dy : dy
		const cross = Math.abs(dir === 'l' || dir === 'r' ? dy : dx)
		if (along <= 0.5 || cross > along) return
		const s = along + cross * 2
		if (s < score) {
			score = s
			best = i
		}
	})
	return best
}

/**
 * Убрать пустоты: сдвинуть слои так, чтобы между ними был штатный зазор.
 *
 * Нужно только ручной раскладке — автоматическая перестроится сама. После
 * удаления пары узлов в схеме остаётся дыра, и выравнивать её руками тоскливо.
 *
 * Слой — это узлы, пересекающиеся вдоль оси потока: они стоят «в одной
 * колонке» и двигаться должны вместе, иначе развалится то, что человек уже
 * выстроил. Поперёк оси не двигаем ничего: там порядок его, а не наш.
 */
export function compact(rects: Rect[], axis: 'x' | 'y', gap: number): Shift[] {
	const lo = (r: Rect) => (axis === 'x' ? r.x : r.y)
	const hi = (r: Rect) => lo(r) + (axis === 'x' ? r.w : r.h)
	const shifts: Shift[] = rects.map(() => ({ dx: 0, dy: 0 }))
	if (rects.length < 2) return shifts

	const order = rects.map((_, i) => i).sort((a, b) => lo(rects[a]!) - lo(rects[b]!))
	const layers: number[][] = []
	let edge = -Infinity
	for (const i of order) {
		const r = rects[i]!
		if (!layers.length || lo(r) >= edge - 0.5) {
			layers.push([i])
			edge = hi(r)
		} else {
			layers[layers.length - 1]!.push(i)
			edge = Math.max(edge, hi(r))
		}
	}

	// Первый слой остаётся на месте: сдвигать всю схему незачем, человек
	// поставил её туда, где она ему нужна.
	let at = Math.max(...layers[0]!.map((i) => hi(rects[i]!)))
	for (const layer of layers.slice(1)) {
		const from = Math.min(...layer.map((i) => lo(rects[i]!)))
		const d = at + gap - from
		for (const i of layer) {
			if (axis === 'x') shifts[i]!.dx = d
			else shifts[i]!.dy = d
		}
		at = Math.max(...layer.map((i) => hi(rects[i]!) + d))
	}
	return shifts
}

/**
 * Цель переноса: ближайший к точке прямоугольник. Внутри расстояние ноль,
 * снаружи — до ближайшего края; `reach` — предел, за которым цели нет вовсе.
 *
 * Отдельная функция, а не ветка `nearest`, потому что вопрос другой: там
 * «кто в эту сторону», здесь «кто под курсором или ближе всех к нему».
 *
 * Выбор именно ближайшего — это и есть суть. Раньше цель искалась перебором
 * «попал ли курсор в прямоугольник, расширенный на пару десятков пикселей»,
 * и побеждал последний подошедший. Расширенные прямоугольники соседей
 * перекрываются — у сестёр в столбике почти всегда, — поэтому подсветка
 * доставалась не тому, в кого целятся, а тому, кто позже в списке.
 */
export function dropTarget(p: { x: number; y: number }, rects: Rect[], reach: number): number {
	let best = -1
	let bestD = Infinity
	for (let i = 0; i < rects.length; i++) {
		const r = rects[i]!
		const dx = Math.max(r.x - p.x, 0, p.x - (r.x + r.w))
		const dy = Math.max(r.y - p.y, 0, p.y - (r.y + r.h))
		const d = Math.hypot(dx, dy)
		// При равной близости выигрывает первый: порядок узлов стабилен,
		// поэтому и подсветка не мигает между кадрами.
		if (d <= reach && d < bestD - 1e-9) {
			bestD = d
			best = i
		}
	}
	return best
}
