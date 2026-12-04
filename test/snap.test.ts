import assert from 'node:assert/strict'
import { test } from 'node:test'
import { measure, snap } from '../src/layout/snap.ts'
import type { Rect } from '../src/types.ts'

const r = (x: number, y: number, w = 100, h = 40): Rect => ({ x, y, w, h })

test('almost level with the left edge — it reaches to it', () => {
	const s = snap(r(103, 300), [r(100, 100)], 8)
	assert.equal(s.dx, -3)
	assert.equal(s.dy, 0)
})

test('far away — we do not touch it', () => {
	// Snapping must help one hit, not prevent one from placing off.
	const s = snap(r(140, 300), [r(100, 100)], 8)
	assert.equal(s.dx, 0)
	assert.deepEqual(s.guides, [])
})

test('the centre is caught just like an edge', () => {
	// The neighbour is wider: the middles coincide, not the left edges.
	const s = snap(r(154, 300, 100, 40), [r(100, 100, 200, 40)], 8)
	assert.equal(s.dx, -4)
	assert.equal(s.guides[0]!.at, 200)
})

test('an edge can stand by the centre of a neighbour', () => {
	const s = snap(r(148, 300), [r(100, 100)], 8)
	assert.equal(s.dx, 2)
	assert.equal(s.guides[0]!.at, 150)
})

test('both axes are caught independently', () => {
	const s = snap(r(102, 258), [r(100, 100), r(400, 260)], 8)
	assert.equal(s.dx, -2)
	assert.equal(s.dy, 2)
	assert.equal(s.guides.length, 2)
	assert.deepEqual(s.guides.map((g) => g.axis), ['x', 'y'])
})

test('of two close ones the nearest line wins', () => {
	const s = snap(r(103, 300), [r(100, 100), r(106, 100)], 8)
	assert.equal(s.dx, -3)
})

test('the line is drawn through everyone standing on it', () => {
	// Otherwise it is unclear what it levelled by: only the last one is seen.
	const s = snap(r(103, 300), [r(100, 100, 100, 40), r(100, 600, 100, 40)], 8)
	const g = s.guides[0]!
	assert.equal(g.axis, 'x')
	assert.equal(g.at, 100)
	assert.equal(g.from, 100)
	assert.equal(g.to, 640)
})

test('the tolerance is set by the caller — it knows the scale', () => {
	// In the wide view eight screen pixels are tens of world units.
	assert.equal(snap(r(120, 300), [r(100, 100)], 8).dx, 0)
	assert.equal(snap(r(120, 300), [r(100, 100)], 40).dx, -20)
})

test('with no neighbours nothing happens', () => {
	const s = snap(r(103, 300), [], 8)
	assert.deepEqual(s, { dx: 0, dy: 0, guides: [] })
})

// ───────────────────────────── equal intervals ───────────────────────────────

/** An interval's labels differ from the alignment lines by a caption with the size. */
const marks = (s: ReturnType<typeof snap>) => s.guides.filter((g) => g.label !== undefined)

test('between two neighbours a node stands so that the gaps become equal', () => {
	// There is 100 of free room for two, so 50 on each side: x = 150.
	const s = snap(r(147, 300), [r(0, 300), r(300, 300)], 8)
	assert.equal(s.dx, 3)
	assert.deepEqual(
		marks(s).map((g) => g.label),
		['50', '50']
	)
})

test('the interval labels lie on one line and measure the gaps themselves', () => {
	const s = snap(r(147, 300), [r(0, 300), r(300, 300)], 8)
	const [a, b] = marks(s)
	// The bar is drawn across the axis the gap is counted along.
	assert.equal(a!.axis, 'y')
	// By the far edge of the led node: in the middle the label would lie on an edge.
	assert.equal(a!.at, 340)
	assert.equal(b!.at, 340)
	assert.deepEqual([a!.from, a!.to], [100, 150])
	assert.deepEqual([b!.from, b!.to], [250, 300])
})

test('a miss larger than the tolerance — the rhythm is not imposed', () => {
	const s = snap(r(130, 300), [r(0, 300), r(300, 300)], 8)
	assert.equal(s.dx, 0)
	assert.deepEqual(marks(s), [])
})

test('a neighbour on one side — the node picks up the step set by the pair', () => {
	// The pair stands 50 apart, so the third stands the same 50 away: x = 300.
	const s = snap(r(296, 300), [r(0, 300), r(150, 300)], 8)
	assert.equal(s.dx, 4)
	assert.deepEqual(
		marks(s).map((g) => [g.from, g.to, g.label]),
		[
			[100, 150, '50'],
			[250, 300, '50'],
		]
	)
})

test('nodes outside this row do not take part in the rhythm', () => {
	const s = snap(r(147, 500), [r(0, 300), r(300, 300)], 8)
	assert.equal(s.dx, 0)
	assert.deepEqual(marks(s), [])
})

test('alignment beats the interval: along its own axis it decides', () => {
	// By x there is a neighbour's line at 145 and a rhythm calling to 150. The line wins.
	const s = snap(r(147, 300), [r(0, 300), r(300, 300), r(145, 900)], 8)
	assert.equal(s.dx, -2)
	assert.deepEqual(marks(s), [])
})

test('the rhythm is counted vertically too', () => {
	const s = snap(r(300, 147), [r(300, 0), r(300, 300)], 8)
	assert.equal(s.dy, 3)
	const m = marks(s)
	assert.equal(m[0]!.axis, 'x')
	assert.equal(m[0]!.at, 400) // the right edge of the led node
	assert.deepEqual(
		m.map((g) => g.label),
		['110', '110']
	)
})

test('the neighbour has nowhere to squeeze in — there is no rhythm', () => {
	// Between the neighbours there is 40 with a node width of 100: nothing to level.
	const s = snap(r(147, 300), [r(0, 300), r(140, 300)], 8)
	assert.deepEqual(marks(s), [])
})

// ───────────────────────────── the grid ──────────────────────────────────────

// The step is the one the canvas is ruled by — `GRID` in `view.ts` (24). The
// function itself takes any; the number stands here so that the positions in the
// tests read as real rather than picked for round arithmetic. That it agrees with
// the sheet's numbers is checked by a separate test in `sticky.test.ts`.
const grid = { step: 24, tol: 4 }

test('with no neighbours a node is pulled to the grid', () => {
	const s = snap(r(99, 300), [], 8, grid)
	assert.equal(s.dx, -3)
	assert.equal((99 + s.dx) % grid.step, 0)
	// Vertically the nearest grid line is beyond the tolerance — nothing there:
	// 300 lies exactly halfway between 288 and 312.
	assert.equal(s.dy, 0)
})

test('further to the grid than its tolerance — no pull', () => {
	// The grid's tolerance is smaller than the object one: the points stand close
	// together, and a large one would make everything magnetic. From 110 to 120 — ten.
	assert.equal(snap(r(110, 300), [], 8, grid).dx, 0)
})

test('a neighbour beats the grid', () => {
	// The main regression: a grid that is on must not cancel the snapping to a
	// neighbour — exactly by a neighbour is better than exactly by the grid. Here the
	// grid is even nearer: one pixel to the point 96, three to the neighbour's edge.
	const s = snap(r(97, 300), [r(100, 100)], 8, grid)
	assert.equal(s.dx, 3)
	assert.equal(s.guides.length, 1)
})

test('the grid draws no lines', () => {
	// The canvas's points are that line; there is nothing to draw over them.
	const s = snap(r(99, 300), [], 8, grid)
	assert.equal(s.dx, -3)
	assert.deepEqual(s.guides, [])
})

test('with no grid there is no snapping to it', () => {
	assert.equal(snap(r(99, 300), [], 8).dx, 0)
	assert.equal(snap(r(99, 300), [], 8, null).dx, 0)
})

// ───────────────────────────── the measurement ───────────────────────────────

test('the measurement measures the gaps to the neighbours in the row', () => {
	const g = measure(r(200, 300), [r(50, 300), r(350, 300)])
	assert.deepEqual(
		g.map((m) => m.label),
		['50', '50']
	)
	// Both labels are horizontal and lie on the node's bottom edge — as with intervals.
	assert.deepEqual(
		g.map((m) => [m.axis, m.at]),
		[
			['y', 340],
			['y', 340],
		]
	)
})

test('the measurement measures vertically too', () => {
	const g = measure(r(200, 300), [r(200, 100)])
	assert.equal(g.length, 1)
	assert.equal(g[0]!.label, '160')
	assert.equal(g[0]!.axis, 'x')
	assert.equal(g[0]!.at, 300)
})

test('a node outside the row and the column is not measured', () => {
	assert.deepEqual(measure(r(200, 300), [r(500, 700)]), [])
})

test('a neighbour flush against it gives no labels', () => {
	// Zero on the screen is a line of zero length and a number about nothing.
	assert.deepEqual(measure(r(200, 300), [r(100, 300)]), [])
})

test('with no neighbours the measurement is empty', () => {
	assert.deepEqual(measure(r(0, 0), []), [])
})

// ───────────────────── a bend point is the same rectangle ────────────────────

/** A point of an edge's route: a rectangle of zero size. */
const p = (x: number, y: number): Rect => ({ x, y, w: 0, h: 0 })

test('a bend point snaps to the centre of a node', () => {
	// A rectangle's six lines work for a point too — snapping needs no separate
	// code for it.
	const node = r(100, 300) // centre 150, 320
	const s = snap(p(153, 317), [node], 8)
	assert.deepEqual([153 + s.dx, 317 + s.dy], [150, 320])
})

test('a bend point snaps to an edge of a node, not only to the centre', () => {
	const s = snap(p(196, 50), [r(100, 300)], 8)
	assert.equal(196 + s.dx, 200)
})

test('a bend point stands on the grid when there are no neighbours near', () => {
	const s = snap(p(50, 74), [], 8, grid)
	assert.deepEqual([50 + s.dx, 74 + s.dy], [48, 72])
})

test('the node is nearer than the grid: the point goes to the node', () => {
	// The same order as for dragging a node: exactly by a neighbour is better than
	// exactly by the grid — and here the grid is again two pixels nearer.
	const s = snap(p(97, 1000), [r(100, 100)], 8, grid)
	assert.equal(97 + s.dx, 100)
})
