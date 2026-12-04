/*
 * Rectangles: what both the view and the layout need.
 *
 * The overall bounding box is computed by three callers — the minimap, "fit
 * selection" and alignment — so it lives apart from all three.
 */

import type { Rect } from './types.ts'

/** Rectangle covering all of the given ones. An empty list — nothing. */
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
