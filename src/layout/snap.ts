/*
 * Snapping while moving by hand.
 *
 * While a diagram is laid out by the algorithm, it is tidy by itself. The very
 * first move by hand puts the block into manual mode — and from then on the nodes
 * stand by eye, that is, almost level and therefore visibly crooked. Snapping
 * removes exactly that gap: a node a person leads almost flush with its neighbour
 * reaches it by itself.
 *
 * It is computed by six lines on every rectangle: three horizontally (the left
 * edge, the centre, the right one) and three vertically. A match is looked for
 * between any pair — a left edge may line up with a neighbour's centre, if that
 * is where the person is leading.
 */

import type { Rect } from '../types.ts'

export interface Guide {
	/** Which axis the line runs along: 'x' — vertical, 'y' — horizontal. */
	axis: 'x' | 'y'
	/** The line's coordinate. */
	at: number
	/** The segment the line covers along the other axis. */
	from: number
	to: number
	/** The gap's size. Only interval labels have it, alignment ones do not. */
	label?: string
}

export interface Snap {
	dx: number
	dy: number
	guides: Guide[]
}

/** The rhythm found: how far to move and which gaps to show. */
interface Spacing {
	delta: number
	guides: Guide[]
}

/** The canvas grid: the step and the snapping tolerance. */
export interface Grid {
	/** The step in world units — exactly the one the dots are drawn with. */
	step: number
	tol: number
}

const lines = (r: Rect, axis: 'x' | 'y') =>
	axis === 'x' ? [r.x, r.x + r.w / 2, r.x + r.w] : [r.y, r.y + r.h / 2, r.y + r.h]

const span = (r: Rect, axis: 'x' | 'y'): [number, number] =>
	axis === 'x' ? [r.y, r.y + r.h] : [r.x, r.x + r.w]

/** The start, size and end of a rectangle along the axis we are computing. */
const lo = (r: Rect, axis: 'x' | 'y') => (axis === 'x' ? r.x : r.y)
const size = (r: Rect, axis: 'x' | 'y') => (axis === 'x' ? r.w : r.h)
const hi = (r: Rect, axis: 'x' | 'y') => lo(r, axis) + size(r, axis)

/**
 * Those standing in one row with the led node — overlapping it along the other
 * axis. The distance to a node that has moved off sideways says nothing about the
 * rhythm or the gap: measuring it means measuring the void between rows.
 */
function rowOf(m: Rect, others: Rect[], axis: 'x' | 'y') {
	const [mc0, mc1] = span(m, axis)
	return others.filter((o) => {
		const [c0, c1] = span(o, axis)
		return c0 < mc1 - 0.5 && mc0 < c1 - 0.5
	})
}

/**
 * The nearest neighbours in the row before and after the led node. Touching
 * counts as adjacency: half a pixel of tolerance covers the layout's rounding.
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
 * A gap label: a line across the measuring axis with a number in the middle. The
 * caption makes it a label — by it the view tells a measure from an alignment line.
 */
const gapGuide = (axis: 'x' | 'y', at: number, from: number, to: number): Guide => ({
	axis: axis === 'x' ? 'y' : 'x',
	at,
	from,
	to,
	label: String(Math.round(to - from)),
})

/**
 * Attraction to the grid. The rectangle's start is pulled, not its centre and not
 * three lines at once: node sizes are not multiples of the step, so one edge ends
 * up on the grid in any case — let it be the one the nodes are lined up by.
 */
function toGrid(v: number, g: Grid): number {
	const delta = Math.round(v / g.step) * g.step - v
	return Math.abs(delta) <= g.tol ? delta : 0
}

/** The best match along one axis: how far to move and to which line. */
function along(moving: Rect, others: Rect[], tol: number, axis: 'x' | 'y') {
	let best: { delta: number; at: number } | null = null
	for (const o of others) {
		for (const a of lines(moving, axis)) {
			for (const b of lines(o, axis)) {
				const delta = b - a
				if (Math.abs(delta) > tol) continue
				// At equal closeness the first one found wins: the node order is
				// stable, so the choice does not flicker between frames.
				if (!best || Math.abs(delta) < Math.abs(best.delta) - 1e-9) best = { delta, at: b }
			}
		}
	}
	if (!best) return null

	// We draw the line through everyone standing on it, not only through the nearest:
	// that is exactly what shows what the alignment happened by.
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
 * Equal intervals. Two cases, and both about rhythm rather than a line:
 *
 * — a node is led between two neighbours: it stands so that the gap on the left
 *   equals the gap on the right;
 * — there are neighbours on one side only: the node picks up the step that pair
 *   has already set, and stands behind it in the same cell.
 *
 * Only those standing in one row with the led node count: the distance to a node
 * that has moved off sideways says nothing about the rhythm.
 */
function spacing(m: Rect, others: Rect[], tol: number, axis: 'x' | 'y'): Spacing | null {
	const row = rowOf(m, others, axis)
	if (row.length < 2) return null
	const { left, right } = neighbours(m, row, axis)

	// Both labels go along one line, otherwise they do not read as one measure.
	// That line is the led node's far edge, not its middle: along the middle the
	// label would lie right on the edge, which in a left-to-right diagram runs
	// exactly there. The inset from the edge is added by the view: it is screen-sized.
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
	// The pair that set the step is looked for further along the row, past the nearest.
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
 * Where to pull the node and which lines to show while doing it.
 *
 * `tol` is in the same units as the rectangles. The caller divides the screen
 * tolerance by the zoom: snapping must feel the same both in a wide view and
 * close up.
 */
export function snap(moving: Rect, others: Rect[], tol: number, grid?: Grid | null): Snap {
	const x = along(moving, others, tol, 'x')
	const y = along(moving, others, tol, 'y')
	// The interval is a second-rank hint: along the axis where alignment found a
	// line, alignment decides. Or two snaps would pull the node each its own way.
	const sx = x ? null : spacing(moving, others, tol, 'x')
	const sy = y ? null : spacing(moving, others, tol, 'y')
	// The grid comes third and for the same reason: flush with a neighbour is better
	// than flush with the grid. It draws no line — the canvas dots are that line.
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
 * A measurement: the distances to the nearest neighbours on four sides.
 *
 * Snapping answers the question "where to stand", a measurement the question
 * "where am I now". So it moves nothing and looks for nothing within a tolerance:
 * it takes the neighbours in the row and the column and returns ready gap labels —
 * the same ones equal intervals are shown with, because this is the same knowledge.
 *
 * Neighbours flush against us (a gap under a pixel) get no label: there is nothing
 * to measure there, and a line of zero length looks like rubbish on screen.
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
