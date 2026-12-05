import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { CLIP, anchor, edgePorts, flowGeom, sideToward } from '../src/layout/edges.ts'
import { makeNode } from '../src/md.ts'
import type { Edge, Node, NodeShape } from '../src/types.ts'

/**
 * The edges' geometry: where a line touches a node and at what angle.
 *
 * We check not the picture but two promises that are visible to the eye:
 * the line's end lies exactly on the figure's outline, and the line comes to the
 * face perpendicularly — the arrowhead is set by the same tangent the curve ends
 * with rather than by the chord.
 */

let nth = 0

function box(shape: NodeShape, x: number, y: number, w = 100, h = 40): Node {
	const n = makeNode('n', null, shape)
	n.uid = `u${++nth}`
	n.x = n.ax = x
	n.y = n.ay = y
	n.w = n.aw = w
	n.h = n.ah = h
	return n
}

function link(from: Node, to: Node, bend: { x: number; y: number }[] = []): Edge {
	nth++
	return { id: `e${nth}`, uid: `e${nth}`, from, to, label: '', style: 'solid', arrow: true, bend }
}

const nums = (s: string) => s.trim().split(/[\s,]+/).map(Number)

function head(d: string) {
	const m = /^M(-?[\d.]+),(-?[\d.]+)/.exec(d)
	assert.ok(m, `cannot parse the start of the path: ${d}`)
	return { x: +m[1]!, y: +m[2]! }
}

/** The last cubic piece: by it the real tangent at the end is visible. */
function tail(d: string) {
	const parts = d.split('C')
	const v = nums(parts[parts.length - 1]!)
	return { c2: { x: v[2]!, y: v[3]! }, b: { x: v[4]!, y: v[5]! } }
}

function firstSeg(d: string) {
	const parts = d.split('C')
	const v = nums(parts[1]!)
	return { c1: { x: v[0]!, y: v[1]! } }
}

// ───────────────────────── the outlines of the figures ───────────────────────

test('shapes: the table of outlines matches the clip-path in CSS', () => {
	// The outlines are duplicated in two places out of necessity: CSS cuts the
	// figure, while the geometry has to know where the face now runs. Should they
	// diverge, the lines will start butting into emptiness beside the node, and that
	// can be noticed only by eye. So we compare with the CSS itself.
	const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8')
	const found = new Map<string, [number, number][]>()
	for (const m of css.matchAll(/\.mm-node\[data-shape="(\w+)"\]\s*\{([^}]*)\}/g)) {
		const poly = /clip-path:\s*polygon\(([^)]*)\)/.exec(m[2]!)
		if (!poly) continue
		found.set(
			m[1]!,
			poly[1]!.split(',').map((pair) => {
				const [x, y] = pair.trim().split(/\s+/)
				return [parseFloat(x!) / 100, parseFloat(y!) / 100] as [number, number]
			})
		)
	}

	assert.deepEqual(
		[...found.keys()].sort(),
		Object.keys(CLIP).sort(),
		'CSS and the table have different sets of cut figures'
	)
	for (const [shape, poly] of found) {
		const mine = CLIP[shape as NodeShape]!
		assert.equal(poly.length, mine.length, `${shape}: a different number of vertices`)
		for (let i = 0; i < poly.length; i++) {
			assert.ok(
				Math.abs(poly[i]![0] - mine[i]![0]) < 1e-9 && Math.abs(poly[i]![1] - mine[i]![1]) < 1e-9,
				`${shape}: vertex ${i} in CSS ${poly[i]} against ${mine[i]}`
			)
		}
	}
})

/** The distance from a point to the nearest face of the outline. */
function offOutline(n: Node, p: { x: number; y: number }) {
	const poly = CLIP[n.shape]
	if (!poly) return null
	let best = Infinity
	for (let i = 0; i < poly.length; i++) {
		const a = poly[i]!
		const b = poly[(i + 1) % poly.length]!
		const ax = n.ax + a[0] * n.aw
		const ay = n.ay + a[1] * n.ah
		const bx = n.ax + b[0] * n.aw
		const by = n.ay + b[1] * n.ah
		const ex = bx - ax
		const ey = by - ay
		const len = ex * ex + ey * ey
		const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - ax) * ex + (p.y - ay) * ey) / len))
		best = Math.min(best, Math.hypot(p.x - (ax + ex * t), p.y - (ay + ey * t)))
	}
	return best
}

test('shapes: the exit point lies on the outline itself rather than beside it', () => {
	for (const shape of Object.keys(CLIP) as NodeShape[]) {
		const n = box(shape, 10, 20, 160, 60)
		for (const side of ['l', 'r', 't', 'b'] as const) {
			const p = anchor(n, side)
			assert.ok(offOutline(n, p)! < 1e-9, `${shape} ${side}: the point at ${JSON.stringify(p)} is off the face`)
		}
	}
})

test('shapes: a parallelogram has its sides cut, the top and bottom not', () => {
	const n = box('parallelogram', 0, 0, 100, 40)
	assert.equal(+anchor(n, 'r').x.toFixed(3), 93.5, 'at half the height the face runs along 93.5%')
	assert.equal(+anchor(n, 'l').x.toFixed(3), 6.5)
	assert.equal(anchor(n, 't').y, 0, 'the top is flat, there is nothing to cut')
	assert.equal(anchor(n, 'b').y, 40)
})

test('shapes: for a rhombus the exit point is a vertex, for a rectangle the middle of a face', () => {
	const d = box('diamond', 0, 0, 100, 40)
	assert.deepEqual(anchor(d, 'r'), { x: 100, y: 20 })
	assert.deepEqual(anchor(d, 't'), { x: 50, y: 0 })
	const r = box('rect', 0, 0, 100, 40)
	assert.deepEqual(anchor(r, 'r'), { x: 100, y: 20 })
})

test('the side is chosen by the prevailing direction, not by the shape of the box', () => {
	// A flat wide node: the neighbour is to the side and slightly above. A ray from
	// the centre would leave through the bottom — the side is set by the direction.
	const n = box('rect', 0, 0, 200, 36)
	assert.equal(sideToward(n, { x: -300, y: -40 }), 'l')
	assert.equal(sideToward(n, { x: 120, y: -200 }), 't')
})

// ───────────────────────── the shape of the line ─────────────────────────────

const AXES = [0, 90, 180, -90]
/** The difference of angles around the circle: 180 and −180 are one direction. */
const apart = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180)

test('edge: the line starts and ends exactly on the faces of the nodes', () => {
	const cases: [NodeShape, NodeShape, number, number][] = [
		['parallelogram', 'rect', 300, 0],
		['diamond', 'circle', 0, 300],
		['stadium', 'hexagon', -300, 40],
		['rect', 'rect', 240, -180],
	]
	for (const [sa, sb, dx, dy] of cases) {
		const a = box(sa, 0, 0, 120, 44)
		const b = box(sb, dx, dy, 120, 44)
		const g = flowGeom(link(a, b))
		const start = head(g.d)
		const end = tail(g.d).b

		assert.deepEqual(
			[+start.x.toFixed(1), +start.y.toFixed(1)],
			[+anchor(a, sideToward(a, { x: dx + 60, y: dy + 22 })).x.toFixed(1), +anchor(a, sideToward(a, { x: dx + 60, y: dy + 22 })).y.toFixed(1)],
			`${sa}→${sb}: the start is not on a face`
		)
		assert.deepEqual([+end.x.toFixed(1), +end.y.toFixed(1)], [+g.tip.x.toFixed(1), +g.tip.y.toFixed(1)], `${sa}→${sb}: the end did not match the arrowhead`)
		assert.ok(offOutline(b, end) === null || offOutline(b, end)! < 0.05, `${sa}→${sb}: the end is outside the outline`)
	}
})

test('edge: the arrowhead looks along the tangent of the curve, not the chord', () => {
	// Before, the angle was computed by the straight line from the previous control
	// point, and on a bent edge the arrowhead stood askew to the face it butted into.
	for (const [dx, dy] of [
		[300, 120],
		[-280, 60],
		[40, 260],
		[90, -300],
	]) {
		const a = box('rect', 0, 0, 120, 40)
		const b = box('rect', dx!, dy!, 120, 40)
		const g = flowGeom(link(a, b))
		const { c2, b: end } = tail(g.d)
		const real = (Math.atan2(end.y - c2.y, end.x - c2.x) * 180) / Math.PI
		assert.ok(apart(real, g.angle) < 0.5, `the angle ${g.angle} against the tangent ${real.toFixed(1)}`)
		assert.ok(AXES.includes(g.angle), `the entry is at the angle ${g.angle}, and must be along an axis`)
	}
})

test('edge: it leaves a face perpendicular to it', () => {
	const a = box('rect', 0, 0, 120, 40)
	const b = box('rect', 400, 260, 120, 40)
	const d = flowGeom(link(a, b)).d
	const start = head(d)
	const { c1 } = firstSeg(d)
	assert.equal(+c1.y.toFixed(6), +start.y.toFixed(6), 'the first whisker must be horizontal')
	assert.ok(c1.x > start.x, 'and look outwards')
})

test('edge: the intermediate points of the layout stay on the line', () => {
	const a = box('rect', 0, 0, 120, 40)
	const b = box('rect', 0, 400, 120, 40)
	const bend = [
		{ x: 300, y: 150 },
		{ x: 300, y: 250 },
	]
	const d = flowGeom(link(a, b, bend)).d
	assert.equal(d.split('C').length - 1, 3, 'three cubic pieces for three spans')
	for (const p of bend) assert.ok(d.includes(`${p.x},${p.y}`), `the point ${p.x},${p.y} was lost`)
})

test('edge: the label sits on the middle of the curve', () => {
	const a = box('rect', 0, 0, 120, 40)
	const b = box('rect', 400, 300, 120, 40)
	const g = flowGeom(link(a, b))
	// The curve is bent, so its middle is notably below the chord's middle,
	// but stays inside the span's bounding rectangle.
	assert.ok(g.mid.x > 120 && g.mid.x < 400, `the label went off by x: ${g.mid.x}`)
	assert.ok(g.mid.y > 20 && g.mid.y < 320, `the label went off by y: ${g.mid.y}`)
})

test('edge: there are exactly as many "add a point" handles as spans', () => {
	const a = box('rect', 0, 0, 120, 40)
	const b = box('rect', 0, 400, 120, 40)
	assert.equal(flowGeom(link(a, b)).mids.length, 1)
	assert.equal(flowGeom(link(a, b, [{ x: 300, y: 200 }])).mids.length, 2)
})

test('edge: a name takes the middle, and the handle steps aside', () => {
	// The label stands at the middle of the line, and on a line of one span the
	// handle of the middle stood at the very same point: it covered the letters and
	// took the press meant for them.
	const a = box('rect', 0, 0, 120, 40)
	const b = box('rect', 0, 400, 120, 40)
	const bare = flowGeom(link(a, b))
	assert.ok(
		Math.hypot(bare.mids[0]!.x - bare.mid.x, bare.mids[0]!.y - bare.mid.y) < 1,
		'without a name the handle stays at the middle'
	)
	const named = link(a, b)
	named.label = 'text'
	const g = flowGeom(named)
	const m = g.mids[0]!
	assert.ok(
		Math.hypot(m.x - g.mid.x, m.y - g.mid.y) > 20,
		`the handle is ${Math.hypot(m.x - g.mid.x, m.y - g.mid.y).toFixed(1)} px from the name`
	)
	// And below it: the line's panel stands above the middle, and the handle that
	// stepped up went under the panel instead of out from under the name.
	assert.ok(m.y > g.mid.y, `the handle went up: ${m.y.toFixed(1)} against ${g.mid.y.toFixed(1)}`)
	// And it stays on the line it drags.
	const near = g.pts.reduce((d, p) => Math.min(d, Math.hypot(p.x - m.x, p.y - m.y)), Infinity)
	assert.ok(near < 1, `the handle is ${near.toFixed(1)} px from the line`)
})

test('edge: a handle stands on the curve rather than on the chord', () => {
	// The span is strongly bent: the chord's middle lies away from the line,
	// and a handle in that place would look lost.
	const a = box('rect', 0, 0, 120, 40)
	const b = box('rect', 400, 300, 120, 40)
	const g = flowGeom(link(a, b))
	const m = g.mids[0]!
	const near = g.pts.reduce((d, p) => Math.min(d, Math.hypot(p.x - m.x, p.y - m.y)), Infinity)
	assert.ok(near < 1, `the handle is ${near.toFixed(1)} px from the line`)
})

test('a loop on itself: there is nothing to bend', () => {
	const n = box('rect', 0, 0, 120, 40)
	assert.deepEqual(flowGeom(link(n, n)).mids, [])
})

test('a loop on itself: the arrowhead looks along the tangent', () => {
	// The angle was written as a number and turned out mirrored: the loop's arrow
	// looked down instead of up.
	const n = box('rect', 0, 0, 120, 40)
	const g = flowGeom(link(n, n))
	const { c2, b } = tail(g.d)
	const real = (Math.atan2(b.y - c2.y, b.x - c2.x) * 180) / Math.PI
	assert.ok(apart(real, g.angle) < 0.5, `the angle ${g.angle} against the tangent ${real.toFixed(1)}`)
})

// ───────────────────────── the ports ─────────────────────────────────────────

test('ports: two edges into one face spread along it', () => {
	const target = box('rect', 400, 0, 120, 40)
	const a = box('rect', 0, -120, 120, 40)
	const b = box('rect', 0, 120, 120, 40)
	const e1 = link(a, target)
	const e2 = link(b, target)
	const ports = edgePorts([e1, e2])
	const end1 = flowGeom(e1, ports.get(e1.uid)).tip
	const end2 = flowGeom(e2, ports.get(e2.uid)).tip
	assert.equal(end1.x, end2.x, 'both on the left face')
	assert.ok(Math.abs(end1.y - end2.y) > 8, `the ends stuck together: ${end1.y} and ${end2.y}`)
	assert.ok(end1.y > 0 && end2.y < 40, 'and did not go past the face')
})

test('ports: for a rhombus the fan stays from one vertex', () => {
	// For a rhombus a "side" is a vertex. An offset along the axis would take the
	// point inside the figure, so an honest fan from one point is better there.
	const d = box('diamond', 0, 0, 120, 60)
	const a = box('rect', 400, -120, 120, 40)
	const b = box('rect', 400, 120, 120, 40)
	const e1 = link(d, a)
	const e2 = link(d, b)
	const ports = edgePorts([e1, e2])
	assert.equal(ports.size, 0, 'a diamond has nothing to spread')
	assert.deepEqual(head(flowGeom(e1, ports.get(e1.uid)).d), head(flowGeom(e2, ports.get(e2.uid)).d))
})

test('ports: a lone edge stays at the centre of the side', () => {
	const a = box('rect', 0, 0, 120, 40)
	const b = box('rect', 400, 0, 120, 40)
	const e = link(a, b)
	assert.equal(edgePorts([e]).size, 0)
	assert.equal(flowGeom(e).tip.y, 20)
})

test('ports: a narrow side does not push the ends past its own edges', () => {
	const target = box('rect', 400, 0, 120, 22)
	const ends = [-200, -80, 80, 200].map((y) => link(box('rect', 0, y, 120, 40), target))
	const ports = edgePorts(ends)
	for (const e of ends) {
		const tip = flowGeom(e, ports.get(e.uid)).tip
		assert.ok(tip.y >= 0 && tip.y <= 22, `the end at ${tip.y} is outside the side 0..22`)
	}
})
