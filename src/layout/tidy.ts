import type { Block, LayoutOptions, Node, Rect } from '../types.ts'

/**
 * Tree packing in two passes, O(n).
 *
 * This is a simplified Reingold—Tilford: the children stack vertically flush, the
 * parent is centred on the first and the last child. Walker's full algorithm with
 * contour merging packs tighter by wedging neighbouring subtrees into each other
 * — for a mind map that is exactly harmful: the branches stop reading as separate
 * columns.
 */

function kids(n: Node): Node[] {
	return n.collapsed ? [] : n.children
}

/** Pass 1: the vertical size of every subtree. */
function measure(n: Node, o: LayoutOptions): number {
	const cs = kids(n)
	if (cs.length === 0) {
		n.extent = n.h
		return n.extent
	}
	let total = 0
	for (const c of cs) total += measure(c, o) + o.gapY
	total -= o.gapY
	n.extent = Math.max(n.h, total)
	return n.extent
}

/** Pass 2: coordinates. `edge` — the left edge at dir=1, the right one at dir=-1. */
function place(n: Node, edge: number, yTop: number, dir: 1 | -1, o: LayoutOptions) {
	n.side = dir
	n.x = dir === 1 ? edge : edge - n.w

	const cs = kids(n)
	if (cs.length === 0) {
		n.y = yTop + (n.extent - n.h) / 2
		return
	}

	const childEdge = dir === 1 ? n.x + n.w + o.gapX : n.x - o.gapX
	// The children stand in the middle of the band allotted to them rather than
	// against its top: a node is sometimes taller than all its children together,
	// and then the band is wider than their column. Pushing the children to the top
	// would take the parent itself past the edge — it is centred on them.
	const total = sumExtents(cs, o.gapY)
	let cy = yTop + (n.extent - total) / 2
	for (const c of cs) {
		place(c, childEdge, cy, dir, o)
		cy += c.extent + o.gapY
	}

	const first = cs[0]!
	const last = cs[cs.length - 1]!
	// The middle between the first and the last child is not the middle of their
	// column: the outer children have subtrees of different heights. So the result
	// is also clamped into the band: beyond its edges stand the neighbours.
	const want = (first.y + first.h / 2 + (last.y + last.h / 2)) / 2 - n.h / 2
	n.y = Math.min(Math.max(want, yTop), yTop + n.extent - n.h)
}

function sumExtents(ns: Node[], gapY: number): number {
	if (ns.length === 0) return 0
	let t = 0
	for (const n of ns) t += n.extent + gapY
	return t - gapY
}

/**
 * A vertical tree is computed by the same algorithm as a horizontal one: the
 * nodes swap width with height, the tree is laid out as usual, and at the end the
 * coordinates are transposed. Writing a second pass mirrored would mean keeping
 * two copies of one logic.
 */
function transpose(root: Node) {
	const visit = (n: Node) => {
		;[n.x, n.y] = [n.y, n.x]
		;[n.w, n.h] = [n.h, n.w]
		for (const c of n.children) visit(c)
	}
	visit(root)
}

function swapSizes(root: Node) {
	const visit = (n: Node) => {
		;[n.w, n.h] = [n.h, n.w]
		for (const c of n.children) visit(c)
	}
	visit(root)
}

export function layoutTidy(block: Block, o: LayoutOptions): Rect {
	const root = block.root!
	if (o.vertical) swapSizes(root)

	// A first-level branch sets the colour of its whole subtree — that way the map
	// reads by large pieces rather than by shades of depth.
	root.branch = -1
	root.children.forEach((c, i) => {
		const paint = (n: Node, b: number) => {
			n.branch = b
			for (const k of n.children) paint(k, b)
		}
		paint(c, i)
	})

	if (!o.twoSided) {
		measure(root, o)
		place(root, 0, 0, 1, o)
	} else {
		const cs = kids(root)
		for (const c of cs) measure(c, o)

		// The first half to the right, the second to the left — reading order is kept.
		const cut = Math.ceil(cs.length / 2)
		const right = cs.slice(0, cut)
		const left = cs.slice(cut)

		root.side = 1
		root.x = -root.w / 2
		root.y = -root.h / 2
		root.extent = Math.max(root.h, sumExtents(right, o.gapY), sumExtents(left, o.gapY))

		let cy = -sumExtents(right, o.gapY) / 2
		for (const c of right) {
			place(c, root.x + root.w + o.gapX, cy, 1, o)
			cy += c.extent + o.gapY
		}
		cy = -sumExtents(left, o.gapY) / 2
		for (const c of left) {
			place(c, root.x - o.gapX, cy, -1, o)
			cy += c.extent + o.gapY
		}
	}

	if (o.vertical) transpose(root)

	let minX = Infinity
	let minY = Infinity
	let maxX = -Infinity
	let maxY = -Infinity
	const visit = (n: Node) => {
		minX = Math.min(minX, n.x)
		minY = Math.min(minY, n.y)
		maxX = Math.max(maxX, n.x + n.w)
		maxY = Math.max(maxY, n.y + n.h)
		for (const c of kids(n)) visit(c)
	}
	visit(root)
	return { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
}
