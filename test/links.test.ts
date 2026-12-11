import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
	anchorOf,
	anchorText,
	assignLinkUids,
	findAnchor,
	linkLine,
	linkToken,
	parseDoc,
	refreshTitles,
	resolveLinks,
	serializeDoc,
} from '../src/md.ts'
import { endRect, linkGeom } from '../src/layout/links.ts'
import type { Link } from '../src/types.ts'

/*
 * A link between any two objects of the canvas.
 *
 * What is checked here is the one thing this kind of block promises: the row is
 * WORKING markdown — two links one can click and an arrow between them — and it
 * survives a round trip through the file byte for byte. After that the ends: what
 * they are written as, what they resolve to, and what is said when they resolve to
 * nothing.
 */

const DOC = [
	'# A document',
	'',
	'## Ideas',
	'',
	'- Growth',
	'  - Ads',
	'',
	'## Plan',
	'',
	'```mermaid',
	'flowchart TD',
	'  A[Q1] --> B[Q2]',
	'```',
	'',
	'> <!-- mm: kind=sticky at=900,80 -->',
	'> ### The budget',
	'',
	'## Links',
	'<!-- mm: kind=links -->',
	'',
	'- [growth](#ideas--growth) --> [Q1](#plan--a): blocks',
	'- [the budget](#the-budget) -.-> [Ads](#ideas--ads)',
	'- [the whole plan](#plan) === [the budget](#the-budget)',
	'',
].join('\n')

test('a links block is parsed into rows, and each row keeps its arrow', () => {
	const d = parseDoc(DOC)
	const b = d.blocks.find((x) => x.kind === 'links')!
	assert.equal(b.title, 'Links')
	// It has no nodes and no edges: everything it says is about other blocks.
	assert.equal(b.nodes.length, 0)
	assert.equal(b.edges.length, 0)
	const rows = b.links!
	assert.equal(rows.length, 3)
	assert.deepEqual(
		rows.map((l) => [l.style, l.arrow, l.label]),
		[
			['solid', true, 'blocks'],
			['dashed', true, ''],
			['thick', false, ''],
		]
	)
	assert.deepEqual(
		rows.map((l) => l.from),
		['#ideas--growth', '#the-budget', '#plan']
	)
	// The words are the person's and are kept as they were written: the row says
	// "the whole plan" while the block is named "Plan".
	assert.equal(rows[2]!.fromText, 'the whole plan')
})

test('the ends resolve to a node, to a whole block, and to nothing', () => {
	const d = parseDoc(DOC)
	const [a, b, c] = d.blocks.find((x) => x.kind === 'links')!.links!
	assert.equal(a!.a!.node!.text, 'Growth')
	// `#plan--a` is the node named `A` in the file: an anchor is lower case
	// everywhere, while a diagram's names are case-sensitive.
	assert.equal(a!.b!.node!.text, 'Q1')
	// A sheet is addressed by the block: it is one node and that node is the block.
	assert.equal(b!.a!.block.title, 'The budget')
	assert.equal(b!.a!.node, null)
	assert.equal(c!.a!.block.title, 'Plan')
	assert.equal(c!.a!.node, null)
	assert.equal(d.warnings.length, 0)
})

test('an end that leads nowhere is a remark, not a crash', () => {
	const d = parseDoc(['# t', '', '## Ideas', '', '- Growth', '', '<!-- mm: kind=links -->', '', '- [a](#ideas--growth) --> [b](#nope)'].join('\n'))
	const l = d.blocks.find((x) => x.kind === 'links')!.links![0]!
	assert.ok(l.a)
	assert.equal(l.b, null)
	assert.deepEqual(d.warnings, ['a link leads nowhere: #nope'])
	// Nothing to draw it by, and nothing thrown either.
	assert.equal(linkGeom(l), null)
})

test('a row that is not a link, and a link onto itself, each earn a word', () => {
	const d = parseDoc(
		['# t', '', '## Ideas', '', '- Growth', '', '<!-- mm: kind=links -->', '', '- [a](#ideas--growth) ->> [b](#ideas)', '- [a](#ideas) --- [a](#ideas)'].join('\n')
	)
	assert.equal(d.warnings.length, 2)
	assert.match(d.warnings[0]!, /a link is written as/)
	assert.equal(d.warnings[1], 'a link leads to itself: #ideas')
	// The mistyped row stays in the block rather than becoming prose: it was written
	// under the marker, and that is where it is answered.
	assert.equal(d.blocks.find((x) => x.kind === 'links')!.links!.length, 1)
})

test('the file comes back byte for byte', () => {
	const d = parseDoc(DOC)
	assert.equal(serializeDoc(d), DOC)
})

test('a route by hand rides in the row and is written through a semicolon', () => {
	const src = [
		'# t',
		'',
		'## Ideas',
		'',
		'- Growth',
		'',
		'<!-- mm: kind=links -->',
		'',
		'- [a](#ideas) --> [b](#ideas--growth) <!-- mm: bend=120,40;180,40 -->',
	].join('\n')
	const d = parseDoc(src)
	const l = d.blocks.find((x) => x.kind === 'links')!.links![0]!
	assert.deepEqual(l.hand, [
		{ x: 120, y: 40 },
		{ x: 180, y: 40 },
	])
	assert.equal(serializeDoc(d), src)
	// Through a space it cannot be written, and that is why the separator is what it
	// is: the marker splits on spaces, so the second pair arrives as a property with
	// no `=` and is answered as one.
	const loose = parseDoc(src.replace(';', ' '))
	assert.equal(loose.blocks.find((x) => x.kind === 'links')!.links![0]!.hand!.length, 1)
	assert.match(loose.warnings[0]!, /a property is written as key=value/)
})

test('the arrow tokens read and write the same pairs', () => {
	for (const [style, arrow, tok] of [
		['solid', true, '-->'],
		['dashed', true, '-.->'],
		['thick', true, '==>'],
		['solid', false, '---'],
		['dashed', false, '-.-'],
		['thick', false, '==='],
	] as const) {
		assert.equal(linkToken(style, arrow), tok)
	}
})

test('a uid is the pair of ends, and a repeat gets a number', () => {
	const mk = (from: string, to: string): Link => ({
		uid: '',
		from,
		to,
		fromText: '',
		toText: '',
		label: '',
		style: 'solid',
		arrow: true,
	})
	const list = [mk('#a', '#b'), mk('#a', '#b'), mk('#b', '#a')]
	assignLinkUids(list)
	assert.deepEqual(
		list.map((l) => l.uid),
		['L|#a>#b', 'L|#a>#b#1', 'L|#b>#a']
	)
})

test('an address is written the way the search for it reads it', () => {
	const d = parseDoc(DOC)
	const ideas = d.blocks[0]!
	const plan = d.blocks[1]!
	const sheet = d.blocks[2]!
	assert.equal(anchorOf(d, ideas, ideas.nodes.find((n) => n.text === 'Growth')!), '#ideas--growth')
	// A diagram's name goes in lower case, and it is still found by it.
	assert.equal(anchorOf(d, plan, plan.nodes[0]!), '#plan--a')
	assert.equal(anchorOf(d, plan, null), '#plan')
	// A sheet is the block, whichever of the two one points at.
	assert.equal(anchorOf(d, sheet, sheet.nodes[0]!), '#the-budget')
	// The words of an end: the node's text, a block's name, and no brackets in them.
	assert.equal(anchorText(ideas, ideas.nodes.find((n) => n.text === 'Growth')!), 'Growth')
	assert.equal(anchorText(plan, null), 'Plan')
})

test('namesakes are told apart by a number, as heading anchors are everywhere', () => {
	// Two sheets made one after the other are both called "New sticky": the name of
	// a sheet is its first line, and the button writes the same first line. Before,
	// both had the one address `#new-sticky`, so a link to the second landed on the
	// first — measured on the canvas, the arrow drawn to the lower sheet came out at
	// the upper one.
	const d = parseDoc(
		[
			'# t',
			'',
			'> <!-- mm: kind=sticky -->',
			'> New sticky',
			'',
			'> <!-- mm: kind=sticky -->',
			'> New sticky',
			'',
		].join('\n')
	)
	const [first, second] = [d.blocks[0]!, d.blocks[1]!]
	assert.equal(first.title, 'New sticky')
	assert.equal(second.title, 'New sticky')
	assert.equal(anchorOf(d, first, null), '#new-sticky')
	assert.equal(anchorOf(d, second, null), '#new-sticky-1')
	// And the search reads back exactly what the writing wrote.
	assert.equal(findAnchor(d, '#new-sticky')?.block, first)
	assert.equal(findAnchor(d, '#new-sticky-1')?.block, second)
})

test('a block named by itself keeps its address away from the namesakes', () => {
	// `#report-1` belongs to the block really called "Report 1": its own name was
	// finding it long before the namesakes learned to be addressed at all.
	const d = parseDoc(
		['# t', '', '## Report', '', '- A', '', '## Report 1', '', '- B', '', '## Report', '', '- C'].join(
			'\n'
		)
	)
	assert.equal(findAnchor(d, '#report-1')?.block.title, 'Report 1')
	assert.equal(anchorOf(d, d.blocks[2]!, null), '#report-1')
})

test('two nodes of one name in a map are told apart the same way', () => {
	const d = parseDoc(['# t', '', '## Map', '', '- Root', '  - New node', '  - New node'].join('\n'))
	const b = d.blocks[0]!
	const twins = b.nodes.filter((n) => n.text === 'New node')
	assert.equal(twins.length, 2)
	assert.equal(anchorOf(d, b, twins[0]!), '#map--new-node')
	assert.equal(anchorOf(d, b, twins[1]!), '#map--new-node-1')
	assert.equal(findAnchor(d, '#map--new-node')?.node, twins[0])
	assert.equal(findAnchor(d, '#map--new-node-1')?.node, twins[1])
})

test("a sheet's name follows its text", () => {
	// The name is derived at the parse, and an edit on the canvas changes the text
	// alone. Without the refresh the name stayed as it was until a reload, and a
	// link's address — the slug of the name — pointed at the sheet's former self.
	const d = parseDoc(['# t', '', '> <!-- mm: kind=sticky -->', '> New sticky', ''].join('\n'))
	const b = d.blocks[0]!
	b.nodes[0]!.text = 'wwwww'
	refreshTitles(d)
	assert.equal(b.title, 'wwwww')
	assert.equal(anchorOf(d, b, null), '#wwwww')
})

test('a block the file names by a heading keeps that name', () => {
	const d = parseDoc(['# t', '', '## The budget', '', '> <!-- mm: kind=sticky -->', '> Numbers', ''].join('\n'))
	const b = d.blocks[0]!
	b.nodes[0]!.text = 'Other numbers'
	refreshTitles(d)
	assert.equal(b.title, 'The budget')
})

test('a nameless block cannot be addressed, and says so with an empty address', () => {
	const d = parseDoc(['# t', '', '## ???', '', '- Growth'].join('\n'))
	assert.equal(anchorOf(d, d.blocks[0]!, null), '')
})

test('the line is taken by rectangles: a node, a whole block, and neither', () => {
	const d = parseDoc(DOC)
	const [a, , c] = d.blocks.find((x) => x.kind === 'links')!.links!
	// The ends are counted anew: the test lays the boxes out itself, since no view
	// has run here and the layout has not either.
	for (const b of d.blocks) b.bounds = { x: 0, y: 0, w: 0, h: 0 }
	const growth = d.blocks[0]!.nodes.find((n) => n.text === 'Growth')!
	Object.assign(growth, { ax: 0, ay: 0, aw: 100, ah: 40 })
	const q1 = d.blocks[1]!.nodes[0]!
	Object.assign(q1, { ax: 400, ay: 200, aw: 80, ah: 40 })
	d.blocks[1]!.bounds = { x: 400, y: 200, w: 80, h: 140 }
	d.blocks[2]!.bounds = { x: 900, y: 80, w: 240, h: 240 }
	resolveLinks(d)

	assert.deepEqual(endRect(a!.a), { x: 0, y: 0, w: 100, h: 40 })
	assert.deepEqual(endRect(a!.b), { x: 400, y: 200, w: 80, h: 40 })
	// A whole block is its bounds.
	assert.deepEqual(endRect(c!.a), { x: 400, y: 200, w: 80, h: 140 })
	const g = linkGeom(a!)!
	assert.ok(g.d.startsWith('M'))
	assert.ok(g.mid.x > 0 && g.mid.y > 0)
	// A block with nothing in it has no rectangle, so there is no line either.
	assert.equal(endRect(null), null)
	assert.equal(endRect({ block: { ...d.blocks[0]!, bounds: { x: 0, y: 0, w: 0, h: 0 } }, node: null }), null)
})

test('a link into a folded branch is counted by the node that holds the fold', () => {
	const d = parseDoc(DOC)
	const ideas = d.blocks[0]!
	const root = ideas.root!
	const growth = ideas.nodes.find((n) => n.text === 'Growth')!
	const ads = ideas.nodes.find((n) => n.text === 'Ads')!
	// The boxes are laid by hand: no view has run here, so nothing has placed them.
	Object.assign(root, { ax: 0, ay: 0, aw: 80, ah: 30 })
	Object.assign(growth, { ax: 100, ay: 0, aw: 100, ah: 40 })
	Object.assign(ads, { ax: 220, ay: 0, aw: 60, ah: 40 })
	for (const b of d.blocks) b.bounds = { x: 0, y: 0, w: 0, h: 0 }
	resolveLinks(d)
	// `- [the budget](#the-budget) -.-> [Ads](#ideas--ads)`: the second end is a node
	// two levels deep in the map.
	const l = d.blocks.find((x) => x.kind === 'links')!.links![1]!

	assert.deepEqual(endRect(l.b), { x: 220, y: 0, w: 60, h: 40 })
	// Folded, `Ads` keeps that box while nothing is drawn there any more, so the end
	// moves to what IS drawn: the node holding the fold.
	growth.collapsed = true
	assert.deepEqual(endRect(l.b), { x: 100, y: 0, w: 100, h: 40 })
	// A fold inside a fold is hidden itself: the end belongs to the outermost one.
	root.collapsed = true
	assert.deepEqual(endRect(l.b), { x: 0, y: 0, w: 80, h: 30 })
	// The row in the file is untouched by any of it: a fold is of the screen.
	assert.equal(l.to, '#ideas--ads')
	assert.equal(serializeDoc(d), DOC)
})

test('two ends inside one fold leave no line to draw', () => {
	const d = parseDoc(
		['# t', '', '## Ideas', '', '- Growth', '  - Ads', '', '<!-- mm: kind=links -->', '', '- [a](#ideas--growth) --> [b](#ideas--ads)'].join('\n')
	)
	const ideas = d.blocks[0]!
	Object.assign(ideas.nodes.find((n) => n.text === 'Growth')!, { ax: 100, ay: 0, aw: 100, ah: 40 })
	Object.assign(ideas.nodes.find((n) => n.text === 'Ads')!, { ax: 220, ay: 0, aw: 60, ah: 40 })
	for (const b of d.blocks) b.bounds = { x: 0, y: 0, w: 0, h: 0 }
	resolveLinks(d)
	const l = d.blocks.find((x) => x.kind === 'links')!.links![0]!
	assert.ok(linkGeom(l))
	// Both ends come to the one box that holds them, and a line from an object to
	// itself is not drawn: inside the fold there is nothing left for it to say.
	ideas.root!.collapsed = true
	assert.equal(linkGeom(l), null)
})

test('a row is written back exactly as it is read', () => {
	const l: Link = {
		uid: '',
		from: '#a',
		to: '#b',
		fromText: 'one',
		toText: 'two',
		label: 'because',
		style: 'dashed',
		arrow: true,
	}
	assert.equal(linkLine(l), '- [one](#a) -.-> [two](#b): because')
	l.label = ''
	assert.equal(linkLine(l), '- [one](#a) -.-> [two](#b)')
	l.hand = [{ x: 1.4, y: -2.6 }]
	assert.equal(linkLine(l), '- [one](#a) -.-> [two](#b) <!-- mm: bend=1,-3 -->')
})

/*
 * A link both ways, and two links between one pair.
 *
 * `<-->` is mermaid's own token: the file says an exchange, not a direction, and
 * a reader of the markdown sees what the canvas shows. The fanning is the other
 * half of the same picture — the request down and the answer up are two rows,
 * and without a step between them they are one line with two names on it.
 */

const PAIR = [
	'# A document',
	'',
	'## Ideas',
	'',
	'- Growth',
	'',
	'## Plan',
	'',
	'- Q1',
	'',
	'## Links',
	'<!-- mm: kind=links -->',
	'',
	'- [ideas](#ideas) --> [plan](#plan): the request',
	'- [plan](#plan) --> [ideas](#ideas): the answer',
	'- [ideas](#ideas) <--> [plan](#plan): the exchange',
	'',
].join('\n')

/** The two blocks of PAIR, one above the other, with their boxes counted. */
function stack(d: ReturnType<typeof parseDoc>) {
	d.blocks[0]!.bounds = { x: 0, y: 0, w: 200, h: 80 }
	d.blocks[1]!.bounds = { x: 0, y: 200, w: 200, h: 80 }
	for (const b of d.blocks.slice(2)) b.bounds = { x: 0, y: 0, w: 0, h: 0 }
	resolveLinks(d)
	return d.blocks.find((x) => x.kind === 'links')!.links!
}

test('a link both ways is read, drawn from and written back', () => {
	const rows = parseDoc(PAIR).blocks.find((x) => x.kind === 'links')!.links!
	assert.deepEqual(
		rows.map((l) => [l.style, l.arrow, l.back ?? false]),
		[
			['solid', true, false],
			['solid', true, false],
			['solid', true, true],
		]
	)
	assert.equal(linkToken('solid', true, true), '<-->')
	assert.equal(linkToken('dashed', true, true), '<-.->')
	assert.equal(linkToken('thick', true, true), '<==>')
	// Without the second head the token is the plain one: the two ways are a flag
	// of their own and do not disturb what was already written.
	assert.equal(linkToken('solid', true), '-->')
	assert.equal(linkLine(rows[2]!), '- [ideas](#ideas) <--> [plan](#plan): the exchange')
	// And the whole document comes back byte for byte.
	assert.equal(serializeDoc(parseDoc(PAIR)), PAIR)
})

test('the token of two ways is read whole, not as an arrow with a letter before it', () => {
	const rows = parseDoc(PAIR).blocks.find((x) => x.kind === 'links')!.links!
	// `-->` fits the tail of `<-->`, and read that way the row would point out of a
	// block called `<`. The address is the one the row names, and nothing else.
	assert.equal(rows[2]!.from, '#ideas')
	assert.equal(rows[2]!.fromText, 'ideas')
})

test('links between one pair are counted into a bunch, the way round not minding', () => {
	const links = stack(parseDoc(PAIR))
	assert.deepEqual(
		links.map((l) => l.fan),
		[
			{ i: 0, n: 3 },
			{ i: 1, n: 3 },
			{ i: 2, n: 3 },
		]
	)
})

test('a link that stands alone is not fanned', () => {
	const d = parseDoc(DOC)
	for (const b of d.blocks) b.bounds = { x: 0, y: 0, w: 200, h: 80 }
	resolveLinks(d)
	for (const l of d.blocks.find((x) => x.kind === 'links')!.links!) {
		assert.equal(l.fan, undefined)
	}
})

test('the lines of a bunch leave the face at different points', () => {
	const links = stack(parseDoc(PAIR))
	const xs = links.map((l) => linkGeom(l)!.pts[0]!.x)
	// Three lines, three places on the face, a step apart and about the middle of
	// the box — which stands at x = 100.
	assert.deepEqual(xs, [82, 100, 118])
	// And they stay apart the whole way: the far end is spread about the same
	// middle, or the lines would cross on the road.
	assert.deepEqual(
		links.map((l) => linkGeom(l)!.tip.x),
		[82, 100, 118]
	)
})

test('a route laid by hand is left alone', () => {
	const links = stack(parseDoc(PAIR))
	// Straight below the box, so the line leaves by the same face as the others and
	// only the point on it is in question.
	links[0]!.hand = [{ x: 100, y: 140 }]
	// The person said where the line goes; a port of ours would move what they laid,
	// so the line leaves the middle of the face — fanned, it would leave at 82.
	assert.equal(linkGeom(links[0]!)!.pts[0]!.x, 100)
})
