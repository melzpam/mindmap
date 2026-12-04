import { makeNode } from '../md.ts'
import type { Block, Edge, LayoutOptions, Node, Rect } from '../types.ts'

/**
 * The layered layout of a digraph — classic Sugiyama in four steps:
 *
 *   1. breaking cycles  — back edges are temporarily reversed;
 *   2. assigning layers — the longest path from the sources;
 *   3. order in a layer — the median heuristic, several passes back and forth;
 *   4. coordinates      — the neighbours' median + spreading, placeholders first.
 *
 * Long edges are broken up by placeholder nodes, their centres becoming bend
 * points — so a line goes around other blocks instead of cutting through them.
 *
 * We always compute in the canonical form "layers go down" and turn the result
 * to the needed direction at the end. This is ~250 lines against a megabyte of
 * elkjs, and on hand-written diagrams the difference in quality is invisible.
 */

interface Work {
	layers: Node[][]
	/** Edges after cycles are broken and split: only between neighbouring layers. */
	segs: { from: Node; to: Node; edge: Edge }[]
}

// ───────────────────────────── 1. cycles ─────────────────────────────────────

/** Marks edges leading back along the DFS and reverses them while computing. */
function breakCycles(nodes: Node[], edges: Edge[]): Set<Edge> {
	const out = new Map<Node, Edge[]>()
	for (const n of nodes) out.set(n, [])
	for (const e of edges) if (e.from !== e.to) out.get(e.from)!.push(e)

	const WHITE = 0
	const GREY = 1
	const BLACK = 2
	const color = new Map<Node, number>()
	for (const n of nodes) color.set(n, WHITE)
	const reversed = new Set<Edge>()

	// Iterative DFS: recursion on a big graph risks overflowing the stack.
	for (const start of nodes) {
		if (color.get(start) !== WHITE) continue
		const stack: { node: Node; i: number }[] = [{ node: start, i: 0 }]
		color.set(start, GREY)
		while (stack.length) {
			const top = stack[stack.length - 1]!
			const list = out.get(top.node)!
			if (top.i >= list.length) {
				color.set(top.node, BLACK)
				stack.pop()
				continue
			}
			const e = list[top.i++]!
			const c = color.get(e.to)
			if (c === GREY) reversed.add(e)
			else if (c === WHITE) {
				color.set(e.to, GREY)
				stack.push({ node: e.to, i: 0 })
			}
		}
	}
	return reversed
}

// ───────────────────────────── 2. layers ─────────────────────────────────────

function assignLayers(nodes: Node[], edges: Edge[], reversed: Set<Edge>): Node[][] {
	const pred = new Map<Node, Node[]>()
	const succ = new Map<Node, Node[]>()
	for (const n of nodes) {
		pred.set(n, [])
		succ.set(n, [])
	}
	for (const e of edges) {
		if (e.from === e.to) continue
		const a = reversed.has(e) ? e.to : e.from
		const b = reversed.has(e) ? e.from : e.to
		succ.get(a)!.push(b)
		pred.get(b)!.push(a)
	}

	const layer = new Map<Node, number>()
	const indeg = new Map<Node, number>()
	for (const n of nodes) indeg.set(n, pred.get(n)!.length)

	const queue = nodes.filter((n) => indeg.get(n) === 0)
	for (const n of queue) layer.set(n, 0)

	let head = 0
	while (head < queue.length) {
		const n = queue[head++]!
		for (const m of succ.get(n)!) {
			layer.set(m, Math.max(layer.get(m) ?? 0, (layer.get(n) ?? 0) + 1))
			indeg.set(m, indeg.get(m)! - 1)
			if (indeg.get(m) === 0) queue.push(m)
		}
	}
	// Nodes left out of the topological order (cycle leftovers) go to layer 0.
	for (const n of nodes) if (!layer.has(n)) layer.set(n, 0)

	let max = 0
	for (const n of nodes) max = Math.max(max, layer.get(n)!)
	const layers: Node[][] = Array.from({ length: max + 1 }, () => [])
	for (const n of nodes) {
		n.depth = layer.get(n)!
		layers[n.depth]!.push(n)
	}
	return layers
}

// ───────────────────────────── 3. placeholders ───────────────────────────────

function addDummies(layers: Node[][], edges: Edge[], reversed: Set<Edge>): Work['segs'] {
	const segs: Work['segs'] = []
	for (const e of edges) {
		if (e.from === e.to) continue
		const a = reversed.has(e) ? e.to : e.from
		const b = reversed.has(e) ? e.from : e.to
		e.bend = []
		const span = b.depth - a.depth
		if (span <= 1) {
			segs.push({ from: a, to: b, edge: e })
			continue
		}
		let prev = a
		for (let d = a.depth + 1; d < b.depth; d++) {
			const dummy = makeNode('', null, 'circle')
			dummy.dummy = true
			dummy.depth = d
			dummy.w = 1
			dummy.h = 1
			layers[d]!.push(dummy)
			segs.push({ from: prev, to: dummy, edge: e })
			prev = dummy
		}
		segs.push({ from: prev, to: b, edge: e })
	}
	return segs
}

// ───────────────────────────── 4. order in a layer ───────────────────────────

function minimizeCrossings(layers: Node[][], segs: Work['segs'], sweeps = 4) {
	const up = new Map<Node, Node[]>()
	const down = new Map<Node, Node[]>()
	const push = (m: Map<Node, Node[]>, k: Node, v: Node) => {
		const a = m.get(k)
		if (a) a.push(v)
		else m.set(k, [v])
	}
	for (const s of segs) {
		push(down, s.from, s.to)
		push(up, s.to, s.from)
	}

	const reindex = () => {
		for (const layer of layers) for (let i = 0; i < layer.length; i++) layer[i]!.order = i
	}
	reindex()

	const median = (n: Node, side: Map<Node, Node[]>): number => {
		const ns = side.get(n)
		if (!ns || ns.length === 0) return n.order
		const xs = ns.map((m) => m.order).sort((a, b) => a - b)
		const mid = xs.length >> 1
		return xs.length % 2 ? xs[mid]! : (xs[mid - 1]! + xs[mid]!) / 2
	}

	for (let s = 0; s < sweeps; s++) {
		const forward = s % 2 === 0
		const range = forward
			? [...layers.keys()].slice(1)
			: [...layers.keys()].slice(0, -1).reverse()
		for (const li of range) {
			const layer = layers[li]!
			const side = forward ? up : down
			const key = new Map<Node, number>()
			for (const n of layer) key.set(n, median(n, side))
			layer.sort((a, b) => key.get(a)! - key.get(b)! || a.order - b.order)
			reindex()
		}
	}
}

// ───────────────────────────── 5. coordinates ────────────────────────────────

function assignCoords(layers: Node[][], segs: Work['segs'], o: LayoutOptions) {
	const up = new Map<Node, Node[]>()
	const down = new Map<Node, Node[]>()
	const push = (m: Map<Node, Node[]>, k: Node, v: Node) => {
		const a = m.get(k)
		if (a) a.push(v)
		else m.set(k, [v])
	}
	for (const s of segs) {
		push(down, s.from, s.to)
		push(up, s.to, s.from)
	}

	// Layers down the page: by the height of the tallest node in the layer.
	let y = 0
	for (const layer of layers) {
		let hmax = 0
		for (const n of layer) hmax = Math.max(hmax, n.h)
		for (const n of layer) n.y = y + (hmax - n.h) / 2
		y += hmax + o.laneGap
	}

	// The initial packing left to right.
	for (const layer of layers) {
		let cx = 0
		for (const n of layer) {
			n.x = cx
			cx += n.w + o.nodeGap
		}
	}

	const sep = (a: Node, b: Node) => (a.dummy && b.dummy ? o.nodeGap * 0.4 : o.nodeGap)

	const packRight = (layer: Node[]) => {
		for (let i = 1; i < layer.length; i++) {
			const p = layer[i - 1]!
			const n = layer[i]!
			const min = p.x + p.w + sep(p, n)
			if (n.x < min) n.x = min
		}
	}
	const packLeft = (layer: Node[]) => {
		for (let i = layer.length - 2; i >= 0; i--) {
			const nx = layer[i + 1]!
			const n = layer[i]!
			const max = nx.x - sep(n, nx) - n.w
			if (n.x > max) n.x = max
		}
	}

	const medianCenter = (n: Node, side: Map<Node, Node[]>): number | null => {
		const ns = side.get(n)
		if (!ns || ns.length === 0) return null
		const xs = ns.map((m) => m.x + m.w / 2).sort((a, b) => a - b)
		const mid = xs.length >> 1
		return xs.length % 2 ? xs[mid]! : (xs[mid - 1]! + xs[mid]!) / 2
	}

	for (let iter = 0; iter < 8; iter++) {
		const forward = iter % 2 === 0
		const order = forward ? [...layers.keys()] : [...layers.keys()].reverse()
		for (const li of order) {
			const layer = layers[li]!
			const side = forward ? up : down
			for (const n of layer) {
				const m = medianCenter(n, side)
				// Placeholders are pulled to the median hard — so long edges run straighter.
				if (m !== null) n.x = n.dummy ? m - n.w / 2 : n.x + (m - n.w / 2 - n.x) * 0.7
			}
			layer.sort((a, b) => a.x - b.x)
			packRight(layer)
			packLeft(layer)
			packRight(layer)
		}
	}
}

// ───────────────────────────── rotation and assembly ─────────────────────────

/**
 * Turning the result to the needed direction. Only the coordinates change: the
 * node's sides are not touched here, because the calling code has already put
 * them back after computing in rotated axes. An extra swap gave a node mixed-up
 * width and height — and then the selection handles stood around an imaginary
 * box, while the edges butted somewhere past its edges.
 */
function orient(nodes: Node[], dir: Block['dir']) {
	if (dir === 'TD') return
	for (const n of nodes) {
		const { x, y, h } = n
		if (dir === 'LR') {
			n.x = y
			n.y = x
		} else if (dir === 'BT') {
			n.y = -y - h
		} else if (dir === 'RL') {
			n.x = -y - n.w
			n.y = x
		}
	}
}

/**
 * The column number for lanes: the steps are counted as graph layers, as in an
 * ordinary diagram, but the coordinates are then placed by the board — the row is
 * taken from the lane, not from the order within the layer.
 */
export function assignFlowColumns(block: Block) {
	const real = block.nodes.filter((n) => !n.dummy)
	if (real.length === 0) return
	const reversed = breakCycles(real, block.edges)
	assignLayers(real, block.edges, reversed)
	let max = 0
	for (const n of real) max = Math.max(max, n.depth)
	for (const n of real) n.col = n.depth
	block.columns = Array.from({ length: max + 1 }, () => '')
	for (const e of block.edges) e.bend = []
}

export function layoutLayered(block: Block, o: LayoutOptions): Rect {
	const { nodes, edges, dir } = block

	// Placeholders from the previous run are thrown away — they are recreated each time.
	block.nodes = nodes.filter((n) => !n.dummy)
	const real = block.nodes
	if (real.length === 0) return { x: 0, y: 0, w: 0, h: 0 }

	// Laid out by hand — the algorithm keeps quiet, coordinates come from the file.
	if (block.manual) {
		let minX = Infinity
		let minY = Infinity
		let maxX = -Infinity
		let maxY = -Infinity
		for (const n of real) {
			n.x = n.mx ?? n.x
			n.y = n.my ?? n.y
			minX = Math.min(minX, n.x)
			minY = Math.min(minY, n.y)
			maxX = Math.max(maxX, n.x + n.w)
			maxY = Math.max(maxY, n.y + n.h)
		}
		// A chain through placeholders is not built here, but the hand-made route
		// comes into force. A copy, not the same objects: the view adds the block's
		// offset to `bend` on every pass, and the route would drift on each rebuild.
		for (const e of edges) {
			e.bend = (e.hand ?? []).map((p) => ({ ...p }))
			// A bend point taken out past the nodes is part of the diagram: leave it
			// out of the bounds and "fit all" will crop the edge's own route.
			for (const p of e.bend) {
				minX = Math.min(minX, p.x)
				minY = Math.min(minY, p.y)
				maxX = Math.max(maxX, p.x)
				maxY = Math.max(maxY, p.y)
			}
		}
		return { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
	}

	const reversed = breakCycles(real, edges)
	const layers = assignLayers(real, edges, reversed)
	const segs = addDummies(layers, edges, reversed)
	minimizeCrossings(layers, segs)

	// For LR/RL the layers go sideways, so width and height swap roles while computing.
	const sideways = dir === 'LR' || dir === 'RL'
	const all = layers.flat()
	if (sideways) for (const n of all) ([n.w, n.h] = [n.h, n.w])

	assignCoords(layers, segs, o)

	if (sideways) for (const n of all) ([n.w, n.h] = [n.h, n.w])
	orient(all, dir)

	// The bend points are the placeholders' centres, in the edge's order.
	const dummiesOf = new Map<Edge, Node[]>()
	for (const s of segs) {
		if (!s.to.dummy) continue
		const arr = dummiesOf.get(s.edge)
		if (arr) arr.push(s.to)
		else dummiesOf.set(s.edge, [s.to])
	}
	for (const [e, ds] of dummiesOf) {
		const ordered = reversed.has(e) ? [...ds].reverse() : ds
		e.bend = ordered.map((d) => ({ x: d.x + d.w / 2, y: d.y + d.h / 2 }))
	}
	for (const e of edges) if (!dummiesOf.has(e)) e.bend = []

	block.nodes = all

	let minX = Infinity
	let minY = Infinity
	let maxX = -Infinity
	let maxY = -Infinity
	for (const n of all) {
		if (n.dummy) continue
		minX = Math.min(minX, n.x)
		minY = Math.min(minY, n.y)
		maxX = Math.max(maxX, n.x + n.w)
		maxY = Math.max(maxY, n.y + n.h)
	}
	return { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
}
