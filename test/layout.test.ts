import assert from 'node:assert/strict'
import { test } from 'node:test'
import { treePath } from '../src/layout/edges.ts'
import { layoutBoard } from '../src/layout/board.ts'
import { layoutGantt, parseDuration } from '../src/layout/gantt.ts'
import { assignFlowColumns, layoutLayered } from '../src/layout/layered.ts'
import { layoutSequence } from '../src/layout/sequence.ts'
import { layoutTable } from '../src/layout/table.ts'
import { layoutTidy } from '../src/layout/tidy.ts'
import { parseDoc } from '../src/md.ts'
import type { Block, LayoutOptions, Node } from '../src/types.ts'

/**
 * Layouts are pure arithmetic, they can be computed without a browser. In the
 * usual run of things the sizes of the nodes come from measuring the DOM, so
 * here they are set by hand: that is the only thing a layout takes from outside.
 */

const OPTS: LayoutOptions = {
	gapX: 56,
	gapY: 20,
	laneGap: 64,
	nodeGap: 48,
	twoSided: false,
	vertical: false,
	lines: 'curvy',
}

function sized(b: Block, w = 100, h = 40): Block {
	for (const n of b.nodes) {
		n.w = w
		n.h = h
		n.aw = w
		n.ah = h
	}
	return b
}

const visible = (n: Node, out: Node[] = []): Node[] => {
	out.push(n)
	if (!n.collapsed) for (const c of n.children) visible(c, out)
	return out
}

const overlap = (a: Node, b: Node) =>
	a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

const mapBlock = (src: string) => sized(parseDoc(`# t\n\n${src}\n`).blocks[0]!)
const flowBlock = (body: string) => sized(parseDoc(`# t\n\n\`\`\`mermaid\n${body}\n\`\`\`\n`).blocks[0]!)

// ───────────────────────────── the tree ──────────────────────────────────────

const TREE = ['- a', '  - a1', '  - a2', '    - a21', '- b', '  - b1', '- c'].join('\n')

test('the tree: the nodes do not overlap', () => {
	const b = mapBlock(TREE)
	layoutTidy(b, OPTS)
	const ns = visible(b.root!)
	for (let i = 0; i < ns.length; i++) {
		for (let j = i + 1; j < ns.length; j++) {
			assert.equal(overlap(ns[i]!, ns[j]!), false, `${ns[i]!.text} and ${ns[j]!.text} climbed onto each other`)
		}
	}
})

test('the tree: a tall node does not climb onto its neighbour', () => {
	// This is what a multi-line node looks like next to an ordinary one: it is
	// taller than all of its children together, and it used to stick out of the
	// band allotted to it, because it was centred on children pressed to its top.
	const b = mapBlock(['- a', '- b', '  - b1', '- c'].join('\n'))
	for (const n of b.nodes) if (n.text === 'b') n.h = n.ah = 240
	layoutTidy(b, OPTS)
	const ns = visible(b.root!)
	for (let i = 0; i < ns.length; i++) {
		for (let j = i + 1; j < ns.length; j++) {
			assert.equal(
				overlap(ns[i]!, ns[j]!),
				false,
				`${ns[i]!.text} and ${ns[j]!.text} climbed onto each other`
			)
		}
	}
})

test('the tree: a node of any height stays inside its own band', () => {
	// A sweep instead of one example: an overlap is caught not at the height you
	// would think up, but at the one a foreign font gives.
	let seed = 7
	const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
	for (let round = 0; round < 60; round++) {
		const b = mapBlock(['- a', '  - a1', '  - a2', '    - a21', '- b', '  - b1', '- c', '  - c1', '    - c11'].join('\n'))
		for (const n of b.nodes) {
			n.h = n.ah = 28 + Math.round(rnd() * 200)
			n.w = n.aw = 60 + Math.round(rnd() * 120)
		}
		layoutTidy(b, { ...OPTS, twoSided: round % 2 === 1 })
		const ns = visible(b.root!)
		for (let i = 0; i < ns.length; i++) {
			for (let j = i + 1; j < ns.length; j++) {
				assert.equal(
					overlap(ns[i]!, ns[j]!),
					false,
					`round ${round}: ${ns[i]!.text} (${ns[i]!.h}) and ${ns[j]!.text} (${ns[j]!.h}) climbed`
				)
			}
		}
	}
})

test('the tree: a child sits right of its parent, the gap is kept', () => {
	const b = mapBlock(TREE)
	layoutTidy(b, OPTS)
	for (const n of visible(b.root!)) {
		for (const c of n.children) {
			assert.ok(c.x >= n.x + n.w + OPTS.gapX - 0.5, `${c.text} stands too close to ${n.text}`)
		}
	}
})

test('the tree: the parent is midway between the first and the last child', () => {
	const b = mapBlock(TREE)
	layoutTidy(b, OPTS)
	const a = b.root!.children[0]!
	const mid = (a.children[0]!.y + a.children[a.children.length - 1]!.y + a.children[0]!.h) / 2
	assert.ok(Math.abs(a.y + a.h / 2 - mid) < 0.5, 'the parent is not centred on its children')
})

test('the tree: the vertical one is the same tree with the axes swapped', () => {
	// The nodes are square on purpose: only then does the turn give an exact mirror.
	// On rectangular ones the step between levels and the step between neighbours
	// lean on different sides of a node, and the extents diverge as they should.
	const h = sized(mapBlock(TREE), 60, 60)
	const v = sized(mapBlock(TREE), 60, 60)
	const rh = layoutTidy(h, OPTS)
	const rv = layoutTidy(v, { ...OPTS, vertical: true })
	assert.ok(Math.abs(rh.w - rv.h) < 1, `width ${rh.w} against height ${rv.h}`)
	assert.ok(Math.abs(rh.h - rv.w) < 1, `height ${rh.h} against width ${rv.w}`)
	for (const n of visible(v.root!)) {
		for (const c of n.children) {
			assert.ok(c.y > n.y, `${c.text} must be below ${n.text}`)
		}
	}
})

test('the tree: a folded branch takes no room', () => {
	const b = mapBlock(TREE)
	const full = layoutTidy(b, OPTS)
	b.root!.children[0]!.collapsed = true
	const small = layoutTidy(b, OPTS)
	assert.ok(small.h < full.h, 'folding did not reduce the height')
})

test('the tree: a two-sided layout spreads the branches to both sides', () => {
	const b = mapBlock(TREE)
	layoutTidy(b, { ...OPTS, twoSided: true })
	const sides = new Set(b.root!.children.map((c) => c.side))
	assert.deepEqual([...sides].sort(), [-1, 1])
})

// ───────────────────────────── the edges ─────────────────────────────────────

test('the edges of a tree: all four combinations give a valid path', () => {
	const b = mapBlock('- a\n  - b')
	layoutTidy(b, OPTS)
	const [p, c] = [b.root!.children[0]!, b.root!.children[0]!.children[0]!]
	for (const n of [p, c]) {
		n.ax = n.x
		n.ay = n.y
	}
	for (const vertical of [false, true]) {
		for (const angular of [false, true]) {
			const d = treePath(p, c, vertical, angular)
			assert.match(d, /^M[-\d.]+,[-\d.]+/, `the path does not start with M: ${d}`)
			assert.doesNotMatch(d, /NaN|Infinity/, `rubbish in the path: ${d}`)
		}
	}
})

test('the edges of a tree: in "classic" a branch runs along the middle of the underline and leads it under the caption', () => {
	const b = mapBlock('- a\n  - b')
	layoutTidy(b, OPTS)
	const [p, c] = [b.root!.children[0]!, b.root!.children[0]!.children[0]!]
	for (const n of [p, c]) {
		n.ax = n.x
		n.ay = n.y
	}
	const r1 = (v: number) => (Math.round(v * 10) / 10).toString()
	const rule = { from: 2.5, to: 1.75 }
	const d = treePath(p, c, false, false, rule)

	// The tail of the path is the underline: the full width of the node, along the middle of the thickness.
	const mid = c.ay + c.ah - rule.to / 2
	assert.equal(d.slice(d.lastIndexOf('M')), `M${r1(c.ax)},${r1(mid)}H${r1(c.ax + c.aw)}`)

	// The curve arrives at the same place, not at the bottom of the node, and it
	// leaves the middle of the underline of the parent: otherwise the joint steps by half a thickness.
	const curve = d.slice(0, d.lastIndexOf('M'))
	const end = curve.match(/([-\d.]+),([-\d.]+)$/)!
	assert.equal(end[2], r1(mid), `the branch did not arrive at the underline: ${d}`)
	assert.equal(end[1], r1(c.side === 1 ? c.ax : c.ax + c.aw))
	assert.ok(curve.startsWith(`M${r1(p.ax + (p.side === 1 ? p.aw : 0))},${r1(p.ay + p.ah - rule.from / 2)}`), d)

	// With no thicknesses (the "card" and "branch" themes) there is no underline at all.
	const plain = treePath(p, c, false, false)
	assert.equal(plain.indexOf('M'), plain.lastIndexOf('M'), `a spare underline: ${plain}`)
})

// ───────────────────────────── the layers ────────────────────────────────────

test('a diagram: the layer of a child is greater than the layer of its parent', () => {
	const b = flowBlock(['flowchart TD', '  a --> b', '  b --> c', '  a --> c'].join('\n'))
	layoutLayered(b, OPTS)
	const by = new Map(b.nodes.filter((n) => !n.dummy).map((n) => [n.key, n.depth]))
	assert.ok(by.get('b')! > by.get('a')!)
	assert.ok(by.get('c')! > by.get('b')!)
})

test('a diagram: a long edge gets bend points', () => {
	// a → c jumps over a layer, so a placeholder stands between them.
	const b = flowBlock(['flowchart TD', '  a --> b', '  b --> c', '  a --> c'].join('\n'))
	layoutLayered(b, OPTS)
	const long = b.edges.find((e) => e.from.key === 'a' && e.to.key === 'c')!
	assert.ok(long.bend.length > 0, 'the long edge has no bend')
})

test('a diagram: a cycle does not hang the layout', () => {
	const b = flowBlock(['flowchart TD', '  a --> b', '  b --> c', '  c --> a'].join('\n'))
	const r = layoutLayered(b, OPTS)
	assert.ok(Number.isFinite(r.w) && Number.isFinite(r.h))
	assert.equal(b.nodes.filter((n) => !n.dummy).length, 3)
})

test('a diagram: the algorithm does not touch manual positions', () => {
	const b = flowBlock(['flowchart TD', '  a --> b', '  %% pos a 11 22', '  %% pos b 33 44'].join('\n'))
	layoutLayered(b, OPTS)
	const a = b.nodes.find((n) => n.key === 'a')!
	assert.deepEqual([a.x, a.y], [11, 22])
})

const handy = (...extra: string[]) =>
	flowBlock(['flowchart TD', '  a --> b', '  %% pos a 0 0', '  %% pos b 0 200', ...extra].join('\n'))

test('a diagram: a manual route becomes the route of the edge', () => {
	const b = handy('  %% bend a b 150 100')
	layoutLayered(b, OPTS)
	assert.deepEqual(b.edges[0]!.bend, [{ x: 150, y: 100 }])
})

test('a diagram: the route is handed out as a copy, not as the same points', () => {
	// The view adds the offset of the block to `bend` on every pass. Were the
	// layout to hand out the same objects, the offset would pile up in the manual
	// route, and the edge would drift away with every rebuild.
	const b = handy('  %% bend a b 150 100')
	layoutLayered(b, OPTS)
	b.edges[0]!.bend[0]!.x += 1000
	layoutLayered(b, OPTS)
	assert.deepEqual(b.edges[0]!.bend, [{ x: 150, y: 100 }])
	assert.deepEqual(b.edges[0]!.hand, [{ x: 150, y: 100 }])
})

test('a diagram: a bend point enters the extent of the block', () => {
	// Otherwise "fit everything" would cut off the route of the edge itself.
	const plain = handy()
	const bent = handy('  %% bend a b 400 100')
	const r0 = layoutLayered(plain, OPTS)
	const r1 = layoutLayered(bent, OPTS)
	assert.ok(r1.w > r0.w, `${r1.w} is not greater than ${r0.w}`)
	assert.ok(r1.x + r1.w >= 400, 'the point stayed outside the border of the block')
})

test('a diagram: on an automatic layout the manual route keeps quiet', () => {
	// There the route is laid by the algorithm — through placeholders on long edges.
	const b = flowBlock(['flowchart TD', '  a --> b', '  %% bend a b 150 100'].join('\n'))
	layoutLayered(b, OPTS)
	assert.deepEqual(b.edges[0]!.bend, [])
})

test('a diagram: LR lays the layers sideways rather than downwards', () => {
	const td = flowBlock(['flowchart TD', '  a --> b'].join('\n'))
	const lr = flowBlock(['flowchart LR', '  a --> b'].join('\n'))
	layoutLayered(td, OPTS)
	layoutLayered(lr, OPTS)
	const d = (bl: Block) => {
		const [x, y] = [bl.nodes[0]!, bl.nodes[1]!]
		return { dx: Math.abs(y.x - x.x), dy: Math.abs(y.y - x.y) }
	}
	assert.ok(d(td).dy > d(td).dx, 'TD must grow downwards')
	assert.ok(d(lr).dx > d(lr).dy, 'LR must grow sideways')
})

test('a diagram: the sides of a node do not get mixed up in any direction', () => {
	// A regression: with LR and RL the width and the height swapped places twice —
	// first for the sake of the computation in turned axes, then once more when the
	// result was turned back. The node was left with its sides mixed up, so the
	// selection handles stood around an imaginary box, and the edges missed the brims.
	for (const dir of ['TD', 'LR', 'BT', 'RL']) {
		const b = flowBlock([`flowchart ${dir}`, '  a[One] --> b[Two]'].join('\n'))
		// sized() set everyone to 100×40 — after the layout it must stay that way.
		layoutLayered(b, OPTS)
		for (const n of b.nodes.filter((x) => !x.dummy)) {
			assert.equal(n.w, 100, `${dir}: the width of the node drifted`)
			assert.equal(n.h, 40, `${dir}: the height of the node drifted`)
		}
	}
})

// ───────────────────────────── the board ─────────────────────────────────────

test('the board: every card lies inside its own cell', () => {
	const b = flowBlock(['kanban', '  One', '    k1[A]', '    k2[B]', '  Two', '    k3[C]'].join('\n'))
	layoutBoard(b)
	for (const n of b.nodes) {
		const cell = b.cells!.find((c) => c.lane === n.lane && c.col === n.col)!
		assert.ok(n.x >= cell.x - 0.5 && n.x + n.w <= cell.x + cell.w + 0.5, `${n.text} stuck out horizontally`)
		assert.ok(n.y >= cell.y - 0.5 && n.y + n.h <= cell.y + cell.h + 0.5, `${n.text} stuck out vertically`)
	}
})

test('the board: the cards in one cell go in a stack, not overlapping', () => {
	const b = flowBlock(['kanban', '  One', '    k1[A]', '    k2[B]'].join('\n'))
	layoutBoard(b)
	const [a, c] = b.nodes
	assert.ok(c!.y >= a!.y + a!.h, 'the cards overlapped')
})

test('lanes: a column out of layers, a row out of a group', () => {
	const b = flowBlock(
		['flowchart LR', '  subgraph One', '    a[A]', '  end', '  subgraph Two', '    c[C]', '  end', '  a --> c'].join('\n')
	)
	assignFlowColumns(b)
	layoutBoard(b)
	const a = b.nodes.find((n) => n.key === 'a')!
	const c = b.nodes.find((n) => n.key === 'c')!
	assert.equal(a.lane, 0)
	assert.equal(c.lane, 1)
	assert.ok(c.col! > a.col!, 'the step-descendant must be in the column to the right')
})

// ───────────────────────────── time ──────────────────────────────────────────

test('gantt: the position and the width are proportional to the dates', () => {
	const b = flowBlock(
		['gantt', '  dateFormat YYYY-MM-DD', '  A :a1, 2026-01-01, 10d', '  B :b1, 2026-01-11, 20d'].join('\n')
	)
	layoutGantt(b)
	const [a, bb] = b.nodes
	assert.ok(bb!.x > a!.x, 'the second task must be further right')
	// Twice as long — twice as wide, up to rounding.
	assert.ok(Math.abs(bb!.w / a!.w - 2) < 0.1, `the widths ${a!.w} and ${bb!.w} are not in the ratio 1:2`)
	assert.equal(typeof b.pxDay, 'number')
})

test('gantt: durations are parsed', () => {
	assert.equal(parseDuration('3d'), 3 * 86400000)
	assert.equal(parseDuration('2w'), 14 * 86400000)
	assert.equal(parseDuration('12h'), 12 * 3600000)
	assert.equal(parseDuration('nonsense'), null)
})

test('sequence: the messages go in rows from top to bottom', () => {
	const b = flowBlock(['sequenceDiagram', '  A ->> B: one', '  B ->> A: two', '  A ->> B: three'].join('\n'))
	const r = layoutSequence(b)
	assert.deepEqual(
		b.edges.map((e) => e.row),
		[0, 1, 2]
	)
	// The lifelines stretch from the participants to the bottom of the diagram.
	const lines = b.deco.filter((d) => d.kind === 'vline')
	assert.equal(lines.length, 2)
	for (const l of lines) if (l.kind === 'vline') assert.ok(l.y2 <= r.h + 0.5)
})

test('sequence: a message to oneself is marked with a loop', () => {
	const b = flowBlock(['sequenceDiagram', '  A ->> A: to itself'].join('\n'))
	layoutSequence(b)
	assert.equal(b.edges[0]!.selfLoop, true)
})

// ───────────────────────────── the table ─────────────────────────────────────

const tableBlock = (md: string): Block => sized(parseDoc(md).blocks[0]!, 80, 20)

const TBL = ['# t', '', '| a | bb |', '|---|---|', '| 1 | 2 |', '| 3 | 4 |'].join('\n')

test('the table: the cells stand flush, on a grid', () => {
	const b = tableBlock(TBL)
	const r = layoutTable(b)
	const at = (lane: number, col: number) => b.nodes.find((n) => n.lane === lane && n.col === col)!
	// Columns of one width: all the cells are the same by measurement.
	assert.equal(at(0, 1).x - at(0, 0).x, at(1, 1).x - at(1, 0).x)
	// The rows go one after another, with no gap between them.
	const h = at(1, 0).y - at(0, 0).y
	assert.equal(at(2, 0).y - at(1, 0).y, h)
	assert.equal(r.h, h * 3)
})

test('the table: a wide cell pushes apart its own column, not all of them', () => {
	const b = tableBlock(TBL)
	const wide = b.nodes.find((n) => n.lane === 1 && n.col === 0)!
	wide.w = 300
	layoutTable(b)
	const left = b.nodes.filter((n) => n.col === 0)
	const right = b.nodes.filter((n) => n.col === 1)
	// All the cells of the first column are on one vertical, the second too.
	assert.equal(new Set(left.map((n) => n.x)).size, 1)
	assert.equal(new Set(right.map((n) => n.x)).size, 1)
	assert.ok(right[0]!.x > 300, `the second column did not move aside: ${right[0]!.x}`)
})

test('the table: the header gets a band, and the borders get a frame', () => {
	const b = tableBlock(TBL)
	layoutTable(b)
	assert.equal(b.deco.filter((d) => d.kind === 'band').length, 1)
	assert.equal(b.deco.filter((d) => d.kind === 'frame').length, 1)
	// There is one line fewer than rows and columns: the frame is at the brims.
	assert.equal(b.deco.filter((d) => d.kind === 'hline').length, 2)
	assert.equal(b.deco.filter((d) => d.kind === 'vline').length, 1)
})

test('the table: an empty one draws nothing', () => {
	const b = tableBlock(TBL)
	b.nodes = []
	assert.deepEqual(layoutTable(b), { x: 0, y: 0, w: 0, h: 0 })
})
