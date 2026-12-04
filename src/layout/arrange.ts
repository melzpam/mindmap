/*
 * Aligning and distributing the selection.
 *
 * Both operations return offsets rather than new coordinates: the nodes are moved
 * by the application, in one history step for the whole selection. A step per node
 * would mean that undo takes a group action apart piece by piece.
 *
 * This works only on a diagram in manual mode: in a map a node's place is set by
 * the tree, and there is nothing to move it by hand with.
 */

import { union } from '../rect.ts'
import type { Rect } from '../types.ts'

/** The edge or axis of the common bounding box we align to. */
export type AlignEdge = 'l' | 'r' | 'cx' | 't' | 'b' | 'cy'

export interface Shift {
	dx: number
	dy: number
}

const still = (rects: Rect[]): Shift[] => rects.map(() => ({ dx: 0, dy: 0 }))

/** Align to an edge or axis of the group's common bounding box. */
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
 * Lay out with equal gaps between the bounding boxes.
 *
 * It is the gaps that are equalised, not the distances between centres: with
 * nodes of different widths equal centres give different gaps, and the eye sees
 * crookedness. The outer ones stay in place — distributing tidies the gaps, it
 * does not spread the group apart.
 */
export function distribute(rects: Rect[], axis: 'x' | 'y'): Shift[] {
	const out = still(rects)
	if (rects.length < 3) return out

	const lo = (r: Rect) => (axis === 'x' ? r.x : r.y)
	const size = (r: Rect) => (axis === 'x' ? r.w : r.h)
	// The order is taken by coordinate, not by selection order: a person selects
	// any which way, while laying out has to go left to right.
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
 * The nearest node in the arrow's direction — how a diagram with no tree is walked.
 *
 * Looked for in a cone rather than in the band straight ahead: straight ahead
 * there may be no neighbour at all, while by eye a person still sees "that one,
 * further right and up". A forty-five degree cone is exactly "in that direction".
 *
 * Inside the cone the nearest one wins, but a sideways deviation counts twice as
 * dear as forward movement: otherwise "right" would keep leading off diagonally
 * even though somebody is directly to the right.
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
 * Remove the voids: shift the layers so that the standard gap is between them.
 *
 * Needed only by the manual layout — the automatic one rebuilds itself. After a
 * couple of nodes are deleted a hole is left, and levelling it by hand is dreary.
 *
 * A layer is the nodes that overlap along the flow axis: they stand "in one
 * column" and have to move together, otherwise what a person has already built
 * falls apart. Across the axis we move nothing: there the order is theirs, not ours.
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

	// The first layer stays in place: there is no reason to shift the whole diagram,
	// a person put it where they need it.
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
 * A drop target: the rectangle nearest to the point. Inside, the distance is zero,
 * outside — to the nearest edge; `reach` is the limit past which there is no target.
 *
 * A separate function rather than a branch of `nearest`, because the question is
 * different: there it is "who is in that direction", here "who is under the cursor".
 *
 * Choosing the nearest is the whole point. The target used to be looked for by
 * walking "did the cursor land in a rectangle grown by a couple of dozen pixels",
 * and the last one that fitted won. Neighbours' grown rectangles overlap — for
 * sisters in a column almost always — so the highlight went not to the one being
 * aimed at but to the one later in the list.
 */
export function dropTarget(p: { x: number; y: number }, rects: Rect[], reach: number): number {
	let best = -1
	let bestD = Infinity
	for (let i = 0; i < rects.length; i++) {
		const r = rects[i]!
		const dx = Math.max(r.x - p.x, 0, p.x - (r.x + r.w))
		const dy = Math.max(r.y - p.y, 0, p.y - (r.y + r.h))
		const d = Math.hypot(dx, dy)
		// At equal closeness the first one wins: the node order is stable,
		// so the highlight does not flicker between frames.
		if (d <= reach && d < bestD - 1e-9) {
			bestD = d
			best = i
		}
	}
	return best
}
