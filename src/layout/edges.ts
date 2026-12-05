import type { Edge, Node, NodeShape } from '../types.ts'

export interface Pt {
	x: number
	y: number
}

export type Side = 'l' | 'r' | 't' | 'b'

/**
 * What the geometry asks of a node: a box as it stands this frame, and a shape.
 * Nothing else — not the text, not the children, not the place in the tree.
 *
 * A `Node` satisfies this by itself, so nothing at the call sites changes. What
 * it buys is a second kind of end: a link between blocks joins whole diagrams as
 * readily as nodes, and a diagram's box is a rectangle with no node behind it.
 */
export interface GeomBox {
	ax: number
	ay: number
	aw: number
	ah: number
	shape: NodeShape
}

/** The same for an edge: two boxes and the points between them. */
export interface GeomEdge {
	from: GeomBox
	to: GeomBox
	bend: Pt[]
	/** The name on the line, if it has one: a handle of a middle steps aside from it. */
	label?: string
}

const cx = (n: GeomBox) => n.ax + n.aw / 2
const cy = (n: GeomBox) => n.ay + n.ah / 2

/** The unit outward normal of a side. */
const NORMAL: Record<Side, Pt> = {
	l: { x: -1, y: 0 },
	r: { x: 1, y: 0 },
	t: { x: 0, y: -1 },
	b: { x: 0, y: 1 },
}

/**
 * The outlines of the figures cut by clip-path — in box fractions, as in CSS.
 * This is a copy of the values from style.css, and a test catches any divergence:
 * it reads the rules themselves and checks them against the table. Otherwise it
 * would be enough to fix a figure in CSS for the lines to butt into empty space.
 */
export const CLIP: Partial<Record<NodeShape, [number, number][]>> = {
	diamond: [
		[0.5, 0],
		[1, 0.5],
		[0.5, 1],
		[0, 0.5],
	],
	parallelogram: [
		[0.13, 0],
		[1, 0],
		[0.87, 1],
		[0, 1],
	],
	hexagon: [
		[0.12, 0],
		[0.88, 0],
		[1, 0.5],
		[0.88, 1],
		[0.12, 1],
		[0, 0.5],
	],
}

/** The nearest intersection of a ray from the origin with a convex outline. */
function rayHit(poly: [number, number][], dx: number, dy: number): number {
	let best = Infinity
	for (let i = 0; i < poly.length; i++) {
		const [ax, ay] = poly[i]!
		const [bx, by] = poly[(i + 1) % poly.length]!
		const ex = bx - ax
		const ey = by - ay
		const den = dx * ey - dy * ex
		if (den === 0) continue
		const t = (ax * ey - ay * ex) / den
		const s = (ax * dy - ay * dx) / den
		if (t > 0 && s >= -1e-9 && s <= 1 + 1e-9 && t < best) best = t
	}
	return best === Infinity ? 1 : best
}

/**
 * Where the outline crosses an axis, in fractions of the half-box: 1 — the edge of
 * the bounding rectangle. Computed from CLIP rather than eyeballed: a diamond and
 * a hexagon have their vertices exactly on the axes, while a parallelogram has a
 * cut side, and at mid-height its face runs at 0.87.
 */
const REACH = new Map<string, Record<Side, number>>()
for (const [shape, poly] of Object.entries(CLIP)) {
	const box = poly!.map(([x, y]) => [x * 2 - 1, y * 2 - 1] as [number, number])
	REACH.set(shape, {
		l: rayHit(box, -1, 0),
		r: rayHit(box, 1, 0),
		t: rayHit(box, 0, -1),
		b: rayHit(box, 0, 1),
	})
}

/**
 * The point from which a line leaves the needed side of a node.
 *
 * There are exactly four sides, and a line leaves the face at a right angle. This
 * is a deliberate choice in favour of "straight": the point used to be taken on a
 * ray from the centre to the neighbour, and on a flat wide node the ray went out
 * through the bottom — the arrow stuck into a corner tangentially, neighbour aside.
 */
export function anchor(n: GeomBox, side: Side, off = 0): Pt {
	const k = REACH.get(n.shape)?.[side] ?? 1
	const d = NORMAL[side]
	const p = { x: cx(n) + d.x * (n.aw / 2) * k, y: cy(n) + d.y * (n.ah / 2) * k }
	if (off) {
		if (d.y === 0) p.y += off
		else p.x += off
	}
	return p
}

/**
 * The length of the flat part of a face — ports can be spread along it.
 * Zero means "do not spread": a diamond and a hexagon have a vertex on the axis,
 * a circle and a stadium's sides have an arc, and an offset along the face would
 * take the point inside the figure or into the empty space beside it.
 */
function flatSpan(n: GeomBox, side: Side): number {
	const horiz = side === 'l' || side === 'r'
	if (n.shape === 'rect' || n.shape === 'round') return horiz ? n.ah : n.aw
	if (n.shape === 'stadium') return horiz ? 0 : Math.max(0, n.aw - n.ah)
	return 0
}

const PORT_STEP = 16
/** Do not come closer to a face's corner than this. */
const PORT_PAD = 10

interface Slot {
	uid: string
	end: 0 | 1
	/** The neighbour's coordinate across the face — we sort by it to avoid crossings. */
	key: number
	span: number
}

/**
 * The ends' offsets along a face. Without them several edges entering one node on
 * one side converge in a single point and the arrowheads lie on top of each other.
 * Returns only those we really move: by offset per end.
 */
export function edgePorts(edges: Edge[]): Map<string, [number, number]> {
	const slots = new Map<string, Slot[]>()
	const add = (n: Node, side: Side, uid: string, end: 0 | 1, toward: Pt) => {
		const span = flatSpan(n, side)
		if (span <= 0) return
		const g = `${n.uid}|${side}`
		let list = slots.get(g)
		if (!list) slots.set(g, (list = []))
		list.push({ uid, end, key: side === 'l' || side === 'r' ? toward.y : toward.x, span })
	}

	for (const e of edges) {
		if (e.from === e.to) continue
		const near = e.bend[0] ?? { x: cx(e.to), y: cy(e.to) }
		const far = e.bend[e.bend.length - 1] ?? { x: cx(e.from), y: cy(e.from) }
		add(e.from, sideToward(e.from, near), e.uid, 0, near)
		add(e.to, sideToward(e.to, far), e.uid, 1, far)
	}

	const out = new Map<string, [number, number]>()
	for (const list of slots.values()) {
		if (list.length < 2) continue
		list.sort((a, b) => a.key - b.key)
		const span = Math.max(0, list[0]!.span - PORT_PAD * 2)
		const step = Math.min(PORT_STEP, span / (list.length - 1))
		if (step <= 0.5) continue
		for (let i = 0; i < list.length; i++) {
			const s = list[i]!
			const cur = out.get(s.uid) ?? [0, 0]
			cur[s.end] = (i - (list.length - 1) / 2) * step
			out.set(s.uid, cur)
		}
	}
	return out
}

/** The side a node is turned towards a point: by the prevailing direction. */
export function sideToward(n: GeomBox, to: Pt): Side {
	const dx = to.x - cx(n)
	const dy = to.y - cy(n)
	return Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 'r' : 'l') : dy >= 0 ? 'b' : 't'
}

/**
 * A mindmap edge: a cubic Bézier with horizontal tangents at both ends. The
 * control points are moved out by half the span, and a little more on a large
 * vertical drop — otherwise long edges look limp while short ones with a large
 * drop break.
 */
export function treePath(
	parent: Node,
	child: Node,
	vertical = false,
	angular = false,
	/**
	 * The thickness of the underline at the parent and at the child — the same as the
	 * branch thickness in the `classic` styling. Given — the branch enters not the
	 * middle of the face but the underline itself, and by the same stroke runs under
	 * the label to its far edge. Then the line and the underline read as one branch
	 * with words written along it, rather than as a label beside a line.
	 *
	 * It aims at the middle of the underline's thickness, not at the node's bottom:
	 * the stroke lies on the path by its middle, and while the path ran along the
	 * bottom, the branch hung half its own thickness below the line under the label —
	 * there was a step at the joint, the more visible the thicker the branch.
	 *
	 * In a vertical tree the bottom is the direction of growth, so the branch enters
	 * where it did before, and the underline is drawn in separately.
	 */
	rule: { from: number; to: number } | null = null
): string {
	const dir = child.side
	// Half a thickness up from the node's bottom — the underline's middle is there.
	const lift1 = rule ? rule.from / 2 : 0
	const lift2 = rule ? rule.to / 2 : 0
	// A horizontal and a vertical tree are one and the same task in rotated axes, so
	// we compute in the axes "along the branch / across" and lay it back out at the
	// end.
	const along1 = vertical
		? dir === 1
			? parent.ay + parent.ah - lift1
			: parent.ay
		: dir === 1
			? parent.ax + parent.aw
			: parent.ax
	const across1 = vertical ? cx(parent) : rule ? parent.ay + parent.ah - lift1 : cy(parent)
	const along2 = vertical
		? dir === 1
			? child.ay
			: child.ay + child.ah - lift2
		: dir === 1
			? child.ax
			: child.ax + child.aw
	const across2 = vertical ? cx(child) : rule ? child.ay + child.ah - lift2 : cy(child)

	const pt = (a: number, b: number) => (vertical ? `${f(b)},${f(a)}` : `${f(a)},${f(b)}`)

	/**
	 * The underline under the child's label — by the same stroke as the branch.
	 *
	 * As a separate subpath rather than a continuation of the curve: in a vertical
	 * tree the branch enters from above, and there is nothing to draw the line from
	 * there in one stroke. In a horizontal one the subpath starts exactly where the
	 * curve ended — ends of the same thickness on the same line, no visible joint.
	 */
	const under = rule ? `M${f(child.ax)},${f(child.ay + child.ah - lift2)}H${f(child.ax + child.aw)}` : ''

	if (angular) {
		// A polyline with rounded corners: we leave along the branch, turn across,
		// reach the child. The radius is limited to half the span, otherwise on short
		// edges the arcs would overlap each other.
		const mid = (along1 + along2) / 2
		const da = Math.abs(along2 - along1)
		const db = Math.abs(across2 - across1)
		const r = Math.max(0, Math.min(10, da / 2, db / 2))
		const sa = along2 >= along1 ? 1 : -1
		const sb = across2 >= across1 ? 1 : -1
		if (r < 1) return `M${pt(along1, across1)}L${pt(along2, across2)}${under}`
		return (
			`M${pt(along1, across1)}` +
			`L${pt(mid - r * sa, across1)}` +
			`Q${pt(mid, across1)} ${pt(mid, across1 + r * sb)}` +
			`L${pt(mid, across2 - r * sb)}` +
			`Q${pt(mid, across2)} ${pt(mid + r * sa, across2)}` +
			`L${pt(along2, across2)}` +
			under
		)
	}

	const da = Math.abs(along2 - along1)
	const bend = Math.max(da * 0.5, Math.min(da * 0.5 + Math.abs(across2 - across1) * 0.25, da * 0.9))
	const c1 = along1 + bend * dir
	const c2 = along2 - bend * dir
	return `M${pt(along1, across1)}C${pt(c1, across1)} ${pt(c2, across2)} ${pt(along2, across2)}${under}`
}

const f = (v: number) => (Math.round(v * 10) / 10).toString()

const deg = (x: number, y: number) => (Math.atan2(y, x) * 180) / Math.PI

interface Seg {
	a: Pt
	c1: Pt
	c2: Pt
	b: Pt
}

/**
 * The length of the "whisker" at a line's end. Along the normal — half the span, so
 * the curve has time to turn; for sideways drift we add a little, otherwise with a
 * large offset the line leaves the face and immediately breaks sideways. A
 * neighbour behind means the nodes stand back to back: there the whisker has to be
 * longer, so the line goes around the side instead of returning into itself.
 */
function reachOut(from: Pt, to: Pt, dir: Pt): number {
	const ax = to.x - from.x
	const ay = to.y - from.y
	const along = ax * dir.x + ay * dir.y
	const across = Math.abs(ax * dir.y - ay * dir.x)
	const dist = Math.hypot(ax, ay)
	// A ceiling of 0.75 of the span keeps the whiskers' overlap in check: without it,
	// on a narrow span with a large drift the line goes out further than the whole
	// span and comes back as a hook.
	const base = along > 0 ? Math.min(along * 0.5 + across * 0.15, along * 0.75) : Math.max(across * 0.4, 34)
	return Math.min(Math.max(base, Math.min(14, dist * 0.5)), 220)
}

/**
 * A cubic chain through points: Catmull—Rom inside, with the tangents at the ends
 * fixed hard. That is what "straight" means — the line leaves the face and enters
 * it perpendicular, and the arrowhead is set by that tangent, not by the chord.
 */
function chain(pts: Pt[], out: Pt, into: Pt): Seg[] {
	const n = pts.length
	const tan = pts.map((_, i) => {
		const prev = pts[i - 1] ?? pts[i]!
		const next = pts[i + 1] ?? pts[i]!
		return { x: (next.x - prev.x) / 6, y: (next.y - prev.y) / 6 }
	})
	const s0 = reachOut(pts[0]!, pts[1]!, out)
	const first = { x: out.x * s0, y: out.y * s0 }
	const s1 = reachOut(pts[n - 1]!, pts[n - 2]!, { x: -into.x, y: -into.y })
	const last = { x: into.x * s1, y: into.y * s1 }

	const segs: Seg[] = []
	for (let i = 0; i < n - 1; i++) {
		const a = pts[i]!
		const b = pts[i + 1]!
		const ta = i === 0 ? first : tan[i]!
		const tb = i + 1 === n - 1 ? last : tan[i + 1]!
		segs.push({ a, c1: { x: a.x + ta.x, y: a.y + ta.y }, c2: { x: b.x - tb.x, y: b.y - tb.y }, b })
	}
	return segs
}

function draw(segs: Seg[]): string {
	let d = `M${f(segs[0]!.a.x)},${f(segs[0]!.a.y)}`
	for (const s of segs) d += `C${f(s.c1.x)},${f(s.c1.y)} ${f(s.c2.x)},${f(s.c2.y)} ${f(s.b.x)},${f(s.b.y)}`
	return d
}

function at(s: Seg, u: number): Pt {
	const v = 1 - u
	const k0 = v * v * v
	const k1 = 3 * v * v * u
	const k2 = 3 * v * u * u
	const k3 = u * u * u
	return {
		x: k0 * s.a.x + k1 * s.c1.x + k2 * s.c2.x + k3 * s.b.x,
		y: k0 * s.a.y + k1 * s.c1.y + k2 * s.c2.y + k3 * s.b.y,
	}
}

/**
 * The middle by the length of the curve itself, not of a polyline through its
 * control points: a label must lie on the line, and on a bowed edge those differ.
 */
/** The polyline of a curve: both the middle and the crossings are computed from it. */
function sample(segs: Seg[], step = 10): Pt[] {
	const pts: Pt[] = [segs[0]!.a]
	for (const s of segs) for (let i = 1; i <= step; i++) pts.push(at(s, i / step))
	return pts
}

function midOf(segs: Seg[]): Pt {
	const pts = sample(segs)
	const len = (i: number) => Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y)
	let total = 0
	for (let i = 1; i < pts.length; i++) total += len(i)
	let acc = 0
	for (let i = 1; i < pts.length; i++) {
		const l = len(i)
		if (acc + l >= total / 2) {
			const t = l === 0 ? 0 : (total / 2 - acc) / l
			return {
				x: pts[i - 1]!.x + (pts[i]!.x - pts[i - 1]!.x) * t,
				y: pts[i - 1]!.y + (pts[i]!.y - pts[i - 1]!.y) * t,
			}
		}
		acc += l
	}
	return pts[pts.length - 1]!
}

/**
 * The crossings of edges with each other.
 *
 * Where two lines overlap it is unclear which goes where — and that is no trifle:
 * on a diagram of two dozen steps a confused branch changes the meaning.
 * Whimsical solves this with a break: the lower line is interrupted, the upper one
 * runs solid. We only need to find the places of the breaks; the view draws them.
 *
 * On top is the edge that comes later in the list: the drawing order is like that
 * anyway, so the break coincides with what a person sees.
 */
export function crossings(lines: { uid: string; pts: Pt[] }[]): Map<string, Pt[]> {
	const out = new Map<string, Pt[]>()
	// The lines' ends meet on the nodes' faces — those are joints, not crossings.
	const SKIP_ENDS = 12

	const boxOf = (pts: Pt[]) => {
		let x0 = Infinity
		let y0 = Infinity
		let x1 = -Infinity
		let y1 = -Infinity
		for (const p of pts) {
			x0 = Math.min(x0, p.x)
			y0 = Math.min(y0, p.y)
			x1 = Math.max(x1, p.x)
			y1 = Math.max(y1, p.y)
		}
		return { x0, y0, x1, y1 }
	}
	const boxes = lines.map((l) => boxOf(l.pts))

	for (let j = 1; j < lines.length; j++) {
		const b = lines[j]!
		if (b.pts.length < 2) continue
		const hits: Pt[] = []
		for (let i = 0; i < j; i++) {
			const a = lines[i]!
			if (a.pts.length < 2) continue
			// Sifting by bounding box: most pairs do not cross at all, and there is no
			// reason to compute hundreds of segments for them.
			const ba = boxes[i]!
			const bb = boxes[j]!
			if (ba.x1 < bb.x0 || bb.x1 < ba.x0 || ba.y1 < bb.y0 || bb.y1 < ba.y0) continue

			for (let p = 1; p < a.pts.length; p++) {
				const a0 = a.pts[p - 1]!
				const a1 = a.pts[p]!
				for (let q = 1; q < b.pts.length; q++) {
					const b0 = b.pts[q - 1]!
					const b1 = b.pts[q]!
					const hit = cross(a0, a1, b0, b1)
					if (!hit) continue
					if (nearEnd(hit, a.pts, SKIP_ENDS) || nearEnd(hit, b.pts, SKIP_ENDS)) continue
					hits.push(hit)
				}
			}
		}
		if (hits.length) out.set(b.uid, hits)
	}
	return out
}

function nearEnd(p: Pt, pts: Pt[], r: number): boolean {
	const a = pts[0]!
	const z = pts[pts.length - 1]!
	return Math.hypot(p.x - a.x, p.y - a.y) < r || Math.hypot(p.x - z.x, p.y - z.y) < r
}

/** The intersection point of two segments, if there is one strictly inside both. */
function cross(a0: Pt, a1: Pt, b0: Pt, b1: Pt): Pt | null {
	const dax = a1.x - a0.x
	const day = a1.y - a0.y
	const dbx = b1.x - b0.x
	const dby = b1.y - b0.y
	const den = dax * dby - day * dbx
	if (den === 0) return null
	const t = ((b0.x - a0.x) * dby - (b0.y - a0.y) * dbx) / den
	const u = ((b0.x - a0.x) * day - (b0.y - a0.y) * dax) / den
	if (t <= 0 || t >= 1 || u <= 0 || u >= 1) return null
	return { x: a0.x + dax * t, y: a0.y + day * t }
}

export interface EdgeGeom {
	d: string
	/** The line's middle — the label goes there. */
	mid: Pt
	/** The end and the angle in degrees — the arrowhead goes there. */
	tip: Pt
	angle: number
	/** The same line as a polyline — crossings with neighbours are found by it. */
	pts: Pt[]
	/**
	 * The middle of every stretch between control points. The "add a bend point"
	 * handles are set by them: on the curve itself rather than on the chord —
	 * otherwise on a bent edge the handle would hang aside from the line it drags.
	 */
	mids: Pt[]
}

/** A self-loop: a neat arc to the right of the block. */
function selfLoop(n: GeomBox): EdgeGeom {
	const r = Math.max(18, n.ah * 0.45)
	const x = n.ax + n.aw
	const y1 = cy(n) - n.ah * 0.22
	const y2 = cy(n) + n.ah * 0.22
	const c2 = { x: x + r * 1.8, y: y2 + r }
	const tip = { x, y: y2 }
	return {
		d: `M${f(x)},${f(y1)}C${f(x + r * 1.8)},${f(y1 - r)} ${f(c2.x)},${f(c2.y)} ${f(tip.x)},${f(tip.y)}`,
		mid: { x: x + r * 1.35, y: cy(n) },
		tip,
		// We compute the angle from the curve itself: a hand-written one was mirrored,
		// and the loop's arrowhead looked down instead of up.
		angle: deg(tip.x - c2.x, tip.y - c2.y),
		// The loop hangs beside the node and crosses nothing in earnest.
		pts: [],
		// A loop is not bent: it is already an arc around its own node.
		mids: [],
	}
}

/** The one that lies lower on the screen — the y of the world grows downwards. */
const lower = (a: Pt, b: Pt) => (a.y >= b.y ? a : b)

export function flowGeom(e: GeomEdge, port?: [number, number]): EdgeGeom {
	if (e.from === e.to) return selfLoop(e.from)

	const inner = e.bend
	const firstTarget = inner[0] ?? { x: cx(e.to), y: cy(e.to) }
	const lastSource = inner[inner.length - 1] ?? { x: cx(e.from), y: cy(e.from) }

	const fromSide = sideToward(e.from, firstTarget)
	const toSide = sideToward(e.to, lastSource)
	const out = NORMAL[fromSide]
	// The line comes in against the outward normal of the side it butts into.
	// `|| 0` removes negative zero: with it atan2 gives −180 instead of 180.
	const into = { x: -NORMAL[toSide].x || 0, y: -NORMAL[toSide].y || 0 }
	const angle = deg(into.x, into.y)

	const start = anchor(e.from, fromSide, port?.[0])
	const end = anchor(e.to, toSide, port?.[1])
	const pts: Pt[] = [start, ...inner, end]

	if (pts.length === 2 && start.x === end.x && start.y === end.y) {
		return { d: `M${f(start.x)},${f(start.y)}`, mid: start, tip: end, angle, pts: [start], mids: [] }
	}

	const segs = chain(pts, out, into)
	// A named line keeps its middle for the name: there the label stands, and on a
	// line of one stretch the handle of the middle wanted that very point. Measured
	// on a link: the pale point at x 497…504, y 281…288 inside the label's box,
	// 470…531 by 274…295. A quarter of the stretch is as much on the line as a
	// half, and the point a drag adds appears where the finger lets go rather than
	// where the handle stood. Of the two quarters the lower one: the line's panel
	// stands above the middle, and the upper quarter went under it — measured, the
	// handle at 424…431 by 263…270 inside the panel at 381…620 by 247…281.
	const named = !!e.label?.trim() && segs.length === 1
	return {
		d: draw(segs),
		mid: midOf(segs),
		tip: end,
		angle,
		pts: sample(segs, 8),
		mids: segs.map((s) => (named ? lower(at(s, 0.25), at(s, 0.75)) : at(s, 0.5))),
	}
}

/** An edge preview: the same exit point, the second end under the cursor. */
export function previewPath(from: GeomBox, to: Pt): string {
	const side = sideToward(from, to)
	const a = anchor(from, side)
	const horiz = NORMAL[side].y === 0
	const mx = (a.x + to.x) / 2
	const my = (a.y + to.y) / 2
	const c1 = horiz ? { x: mx, y: a.y } : { x: a.x, y: my }
	const c2 = horiz ? { x: mx, y: to.y } : { x: to.x, y: my }
	return `M${f(a.x)},${f(a.y)}C${f(c1.x)},${f(c1.y)} ${f(c2.x)},${f(c2.y)} ${f(to.x)},${f(to.y)}`
}

/**
 * A smooth curve through points: journey's mood curve is a trend,
 * not a staircase.
 *
 * The control points of both halves of a segment stand on one vertical — at the
 * middle between the neighbours — so at every point the curve is horizontal and
 * nowhere leaves the band between neighbouring values. Without this, "3, 5, 3"
 * would bow higher than the five.
 */
export function smoothPath(pts: Pt[]): string {
	const first = pts[0]
	if (!first) return ''
	let d = `M${f(first.x)},${f(first.y)}`
	for (let i = 0; i < pts.length - 1; i++) {
		const a = pts[i]!
		const b = pts[i + 1]!
		const mx = (a.x + b.x) / 2
		d += `C${f(mx)},${f(a.y)} ${f(mx)},${f(b.y)} ${f(b.x)},${f(b.y)}`
	}
	return d
}

/** A triangular arrowhead as a separate path — so it is coloured with the edge. */
export function arrowHead(tip: Pt, angle: number, size = 11): string {
	const a = (angle * Math.PI) / 180
	const back = size
	const half = size * 0.42
	const bx = tip.x - Math.cos(a) * back
	const by = tip.y - Math.sin(a) * back
	const nx = -Math.sin(a) * half
	const ny = Math.cos(a) * half
	return `M${f(tip.x)},${f(tip.y)}L${f(bx + nx)},${f(by + ny)}L${f(bx - nx)},${f(by - ny)}Z`
}
