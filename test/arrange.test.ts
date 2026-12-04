import assert from 'node:assert/strict'
import { test } from 'node:test'
import { align, compact, distribute, dropTarget, nearest } from '../src/layout/arrange.ts'
import type { Rect } from '../src/types.ts'

const r = (x: number, y: number, w = 100, h = 40): Rect => ({ x, y, w, h })

/** The rectangles after the offsets are applied — the invariants are checked on them. */
const moved = (rects: Rect[], shifts: { dx: number; dy: number }[]) =>
	rects.map((q, i) => ({ ...q, x: q.x + shifts[i]!.dx, y: q.y + shifts[i]!.dy }))

test('by the left edge — all share one left edge, nobody moved on the other axis', () => {
	const rects = [r(100, 0), r(40, 60), r(180, 120, 60)]
	const out = moved(rects, align(rects, 'l'))
	assert.deepEqual(
		out.map((q) => q.x),
		[40, 40, 40]
	)
	assert.deepEqual(
		out.map((q) => q.y),
		[0, 60, 120]
	)
})

test('by the right edge the right edges level, not the left ones', () => {
	const rects = [r(0, 0, 100), r(0, 60, 40)]
	const out = moved(rects, align(rects, 'r'))
	assert.deepEqual(
		out.map((q) => q.x + q.w),
		[100, 100]
	)
})

test('by the centre the middles of nodes of different widths level', () => {
	const rects = [r(0, 0, 100), r(0, 60, 40)]
	const out = moved(rects, align(rects, 'cx'))
	assert.deepEqual(
		out.map((q) => q.x + q.w / 2),
		[50, 50]
	)
})

test('top, bottom and middle level vertically without touching the horizontal', () => {
	const rects = [r(0, 10, 100, 40), r(200, 100, 100, 80)]
	for (const [edge, got] of [
		['t', (q: Rect) => q.y],
		['b', (q: Rect) => q.y + q.h],
		['cy', (q: Rect) => q.y + q.h / 2],
	] as const) {
		const out = moved(rects, align(rects, edge))
		const [a, b] = out.map(got)
		assert.equal(a, b, `edge ${edge}`)
		assert.deepEqual(
			out.map((q) => q.x),
			[0, 200],
			`edge ${edge} moved it horizontally`
		)
	}
})

test('there is nothing to align while one is selected', () => {
	assert.deepEqual(align([r(10, 10)], 'l'), [{ dx: 0, dy: 0 }])
	assert.deepEqual(align([], 'l'), [])
})

test('distributing makes the gaps equal and does not touch the outermost', () => {
	const rects = [r(0, 0, 100), r(120, 0, 60), r(500, 0, 40)]
	const out = moved(rects, distribute(rects, 'x'))
	assert.equal(out[0]!.x, 0)
	assert.equal(out[2]!.x, 500)
	const g1 = out[1]!.x - (out[0]!.x + out[0]!.w)
	const g2 = out[2]!.x - (out[1]!.x + out[1]!.w)
	assert.ok(Math.abs(g1 - g2) < 1e-9, `gaps ${g1} and ${g2}`)
})

test('the order is taken by coordinate rather than by order of selection', () => {
	// The same three nodes selected out of order: the result must match.
	const asc = [r(0, 0, 100), r(120, 0, 60), r(500, 0, 40)]
	const mix = [asc[2]!, asc[0]!, asc[1]!]
	const a = moved(asc, distribute(asc, 'x')).map((q) => q.x)
	const b = moved(mix, distribute(mix, 'x')).map((q) => q.x)
	assert.deepEqual(b, [a[2], a[0], a[1]])
})

test('distributing vertically counts the same gaps', () => {
	const rects = [r(0, 0, 100, 40), r(0, 90, 100, 20), r(0, 400, 100, 60)]
	const out = moved(rects, distribute(rects, 'y'))
	const g1 = out[1]!.y - (out[0]!.y + out[0]!.h)
	const g2 = out[2]!.y - (out[1]!.y + out[1]!.h)
	assert.ok(Math.abs(g1 - g2) < 1e-9, `gaps ${g1} and ${g2}`)
	assert.deepEqual(
		out.map((q) => q.x),
		[0, 0, 0]
	)
})

test('there is no point in two distributing: there is one gap between them', () => {
	const rects = [r(0, 0), r(300, 0)]
	assert.deepEqual(distribute(rects, 'x'), [
		{ dx: 0, dy: 0 },
		{ dx: 0, dy: 0 },
	])
})

test('distributing does not change the order of the nodes', () => {
	const rects = [r(0, 0, 200), r(210, 0, 20), r(260, 0, 300)]
	const out = moved(rects, distribute(rects, 'x'))
	const xs = out.map((q) => q.x)
	assert.deepEqual([...xs].sort((a, b) => a - b), xs)
})

// ───────────────────────── moving with the arrows ────────────────────────────

test('an arrow leads to the nearest one in its direction', () => {
	const from = r(0, 0)
	const right = r(200, 0)
	const left = r(-200, 0)
	const down = r(0, 200)
	assert.equal(nearest(from, [right, left, down], 'r'), 0)
	assert.equal(nearest(from, [right, left, down], 'l'), 1)
	assert.equal(nearest(from, [right, left, down], 'd'), 2)
	assert.equal(nearest(from, [right, left, down], 'u'), -1)
})

test('nothing is found behind', () => {
	assert.equal(nearest(r(0, 0), [r(-300, 0)], 'r'), -1)
})

test('past the cone does not count as its direction', () => {
	// A node 100 to the right and 300 below is "down" rather than "right".
	assert.equal(nearest(r(0, 0), [r(100, 300)], 'r'), -1)
	assert.equal(nearest(r(0, 0), [r(100, 300)], 'd'), 0)
})

test('straight ahead beats a nearer one on the diagonal', () => {
	// A sideways deviation costs more than movement forward, otherwise "right" leads
	// off diagonally past the one straight to the right.
	const ahead = r(260, 0)
	const askew = r(200, 180)
	assert.equal(nearest(r(0, 0), [ahead, askew], 'r'), 0)
})

test('with no neighbours nothing is returned', () => {
	assert.equal(nearest(r(0, 0), [], 'r'), -1)
})

// ───────────────────────────── remove the emptiness ──────────────────────────

const packed = (rects: Rect[], axis: 'x' | 'y', gap: number) =>
	moved(rects, compact(rects, axis, gap))

test('the emptiness between layers becomes the standard gap', () => {
	// Three columns with a hole in the middle: 0…100, 400…500, 900…1000.
	const out = packed([r(0, 0), r(400, 0), r(900, 0)], 'x', 90)
	assert.deepEqual(
		out.map((b) => b.x),
		[0, 190, 380]
	)
})

test('the first layer stays in place', () => {
	const out = packed([r(300, 0), r(900, 0)], 'x', 90)
	assert.equal(out[0]!.x, 300)
})

test('the nodes of one layer travel together', () => {
	// Two nodes in one column and different rows are one layer.
	const out = packed([r(0, 0), r(500, 0), r(500, 200)], 'x', 90)
	assert.equal(out[1]!.x, out[2]!.x)
	assert.deepEqual([out[1]!.y, out[2]!.y], [0, 200])
})

test('across the axis nothing moves', () => {
	const src = [r(0, 0), r(400, 150)]
	const out = packed(src, 'x', 90)
	assert.deepEqual(
		out.map((b) => b.y),
		[0, 150]
	)
})

test('a diagram that is already dense is not touched', () => {
	const out = packed([r(0, 0), r(190, 0)], 'x', 90)
	assert.deepEqual(
		out.map((b) => b.x),
		[0, 190]
	)
})

test('vertically it is counted the same way', () => {
	const out = packed([r(0, 0), r(0, 400)], 'y', 90)
	assert.deepEqual(
		out.map((b) => b.y),
		[0, 130]
	)
})

test('removing the emptiness creates no overlaps', () => {
	// The layers move apart only along the axis, and inside a layer all travel
	// alike — so only what intersected before can intersect after.
	const src = [r(0, 0), r(0, 120), r(500, 40), r(500, 300, 60), r(900, 0, 200, 300)]
	const out = packed(src, 'x', 90)
	for (let i = 0; i < out.length; i++) {
		for (let j = i + 1; j < out.length; j++) {
			const a = out[i]!, b = out[j]!
			const over = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
			assert.equal(over, false, `${i} and ${j} overlapped after the removal`)
		}
	}
})

// ───────────────────────── the target of a drag ──────────────────────────────

const at = (x: number, y: number) => ({ x, y })

test('a point inside a node — it is the target', () => {
	assert.equal(dropTarget(at(50, 20), [r(0, 0), r(300, 0)], 30), 0)
})

test('on an overlap the nearer one wins rather than the last', () => {
	// That very bug: the target was searched by a sweep with overwriting, and the
	// last that fitted won. The cursor is in the gap between sisters, nearer the upper.
	const upper = r(0, 0)
	const lower = r(0, 48)
	// The same cursor, two orders of the list: the upper is nearer, and it must be
	// the one chosen — in both cases.
	assert.equal(dropTarget(at(50, 43), [upper, lower], 30), 0)
	assert.equal(dropTarget(at(50, 43), [lower, upper], 30), 1)
})

test('the choice does not depend on the order of the list', () => {
	const a = r(0, 0)
	const b = r(0, 60)
	const c = r(0, 120)
	const p = at(50, 70)
	assert.equal(dropTarget(p, [a, b, c], 40), 1)
	assert.equal(dropTarget(p, [c, b, a], 40), 1)
	assert.equal(dropTarget(p, [b, a, c], 40), 0)
})

test('in the gap between nodes there is a target all the same', () => {
	// Before, a cursor between two widened rectangles fell into neither,
	// and the highlight went out for no reason.
	assert.equal(dropTarget(at(50, 70), [r(0, 0), r(0, 100)], 40), 0)
})

test('beyond the reach there is no target', () => {
	assert.equal(dropTarget(at(50, 500), [r(0, 0)], 40), -1)
	assert.equal(dropTarget(at(50, 20), [], 40), -1)
})

test('at an equal distance the first wins', () => {
	// Stability matters more than fairness: otherwise the highlight would flicker
	// between two neighbours while the cursor stands exactly in the middle.
	const out = dropTarget(at(50, 70), [r(0, 0, 100, 40), r(0, 100, 100, 40)], 40)
	assert.equal(out, 0)
})

test('the reach is counted from the edge rather than from the middle', () => {
	// A wide node catches the cursor by its edge, even if its middle is far away.
	assert.equal(dropTarget(at(390, 20), [r(0, 0, 400, 40)], 20), 0)
	assert.equal(dropTarget(at(415, 20), [r(0, 0, 400, 40)], 20), 0)
	assert.equal(dropTarget(at(460, 20), [r(0, 0, 400, 40)], 20), -1)
})
