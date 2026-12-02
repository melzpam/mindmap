/*
 * Прямоугольники: то, что нужно и виду, и раскладке.
 *
 * Общий габарит считают трое — миникарта, «вписать выделенное» и
 * выравнивание, — поэтому он живёт отдельно от всех троих.
 */

import type { Rect } from './types.ts'

/** Прямоугольник, накрывающий все переданные. Пустой список — ничего. */
export function union(rects: Rect[]): Rect | null {
	if (rects.length === 0) return null
	let minX = Infinity
	let minY = Infinity
	let maxX = -Infinity
	let maxY = -Infinity
	for (const r of rects) {
		minX = Math.min(minX, r.x)
		minY = Math.min(minY, r.y)
		maxX = Math.max(maxX, r.x + r.w)
		maxY = Math.max(maxY, r.y + r.h)
	}
	return { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
}
