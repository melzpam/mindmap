import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
	docBody,
	docHref,
	findAnchor,
	parseDoc,
	serializeBlock,
	serializeDoc,
	setBlockTitle,
	slug,
} from '../src/md.ts'
import type { Block, Node } from '../src/types.ts'

/**
 * The main property of the format: parsing and writing are the inverse of each other.
 *
 * Checking an output against an output is not enough: a piece the parsing did not
 * recognise at all is kept as it is and the circle closes all the same. So almost
 * every test first compares WHAT WAS PARSED with the source, and only then the circle.
 */

const norm = (t: string) => t.trim().replace(/[ \t]+$/gm, '')

/** Text → document → text → document: the second text must coincide with the first. */
function roundTrip(src: string): string {
	const once = serializeDoc(parseDoc(src))
	const twice = serializeDoc(parseDoc(once))
	assert.equal(norm(twice), norm(once), 'the repeated write diverged from the first')
	return once
}

const kidsOf = (b: Block): Node[] => b.root!.children

/**
 * What the writing itself writes — that is, what the file will get after a block is edited.
 *
 * An untouched block is not rewritten into the file: it comes back as its own lines,
 * and `roundTrip` shows exactly those. So the rules of writing are checked
 * here, at `serializeBlock`, rather than through the circle.
 */
const written = (src: string) => serializeBlock(parseDoc(src).blocks[0]!).join('\n')

test('the circle: the demo document comes back word for word', () => {
	// The main promise: to open a file and save it — and not lose a single character.
	// The demo document gathers everything the writing cannot do: `after a1` at the
	// tasks of a gantt, the alignment of columns, the chains `a --> b --> c`, the
	// identifier of the root of a mermaid map. While the blocks are not edited, nobody rewrites them.
	const md = readFileSync(new URL('../src/example.md', import.meta.url), 'utf8')
	assert.equal(serializeDoc(parseDoc(md)), md)
})

// ───────────────────────────── a map ─────────────────────────────────────────

test('a map: the nesting sets the tree', () => {
	const d = parseDoc(['# t', '', '- a', '  - b', '    - c', '- d'].join('\n'))
	const k = kidsOf(d.blocks[0]!)
	assert.deepEqual(
		k.map((n) => n.text),
		['a', 'd']
	)
	assert.equal(k[0]!.children[0]!.text, 'b')
	assert.equal(k[0]!.children[0]!.children[0]!.text, 'c')
	assert.equal(k[1]!.children.length, 0)
})

test('a map: an indent of any width, as long as it grows', () => {
	for (const pad of ['  ', '   ', '    ', '\t']) {
		const d = parseDoc(`# t\n\n- a\n${pad}- b\n`)
		assert.equal(kidsOf(d.blocks[0]!)[0]!.children[0]!.text, 'b', `an indent of ${JSON.stringify(pad)}`)
	}
})

test('a map: a multi-line node is assembled out of continuation lines', () => {
	// A regression: the scanner of the document broke the block off at the first line
	// with no marker, and the rest of the list went quietly into ordinary text.
	const src = ['# t', '', '- A node', '  the second', '  the third', '- The second one'].join('\n')
	const k = kidsOf(parseDoc(src).blocks[0]!)
	assert.equal(k.length, 2)
	assert.equal(k[0]!.text, 'A node\nthe second\nthe third')
	assert.equal(k[1]!.text, 'The second one')
	assert.equal(norm(roundTrip(src)).includes('  the second'), true)
})

test('a map: the checkboxes are read and written', () => {
	const src = ['# t', '', '- [ ] Open', '- [x] Closed', '- Ordinary'].join('\n')
	const k = kidsOf(parseDoc(src).blocks[0]!)
	assert.deepEqual(
		k.map((n) => n.checked),
		[false, true, undefined]
	)
	assert.deepEqual(
		k.map((n) => n.text),
		['Open', 'Closed', 'Ordinary']
	)
	const out = roundTrip(src)
	assert.match(out, /- \[ \] Open/)
	assert.match(out, /- \[x\] Closed/)
	assert.match(out, /^- Ordinary$/m)
})

test('a map: a child and a continuation line are told apart', () => {
	// A line with a marker is a child, one with no marker is a continuation of the text.
	const d = parseDoc(['# t', '', '- a', '  - a child', '- b', '  a continuation'].join('\n'))
	const k = kidsOf(d.blocks[0]!)
	assert.equal(k[0]!.children.length, 1)
	assert.equal(k[1]!.children.length, 0)
	assert.equal(k[1]!.text, 'b\na continuation')
})

// ───────────────────────────── flowchart ─────────────────────────────────────

const flow = (body: string) => `# t\n\n\`\`\`mermaid\n${body}\n\`\`\`\n`

test('a diagram: the shapes of the nodes', () => {
	const src = flow(
		['flowchart TD', '  a[rect] --> b{diamond}', '  b --> c([stadium])', '  c --> d[/input/]', '  d --> e((circle))', '  e --> f{{hexagon}}'].join('\n')
	)
	const b = parseDoc(src).blocks[0]!
	assert.deepEqual(
		b.nodes.map((n) => n.shape),
		['rect', 'diamond', 'stadium', 'parallelogram', 'circle', 'hexagon']
	)
	roundTrip(src)
})

test('a diagram: the labels of the edges in both forms', () => {
	const b = parseDoc(flow(['flowchart TD', '  a -->|yes| b', '  a -- no --> c'].join('\n'))).blocks[0]!
	assert.deepEqual(
		b.edges.map((e) => e.label),
		['yes', 'no']
	)
})

test('a diagram: a dashed edge with a label is not lost', () => {
	// A regression: the form `-. text .->` was not caught by any pattern,
	// and the edge disappeared entirely.
	const src = flow(['flowchart TD', '  a --> b', '  b -.rollback.-> a'].join('\n'))
	const b = parseDoc(src).blocks[0]!
	assert.equal(b.edges.length, 2)
	assert.equal(b.edges[1]!.style, 'dashed')
	assert.equal(b.edges[1]!.label, 'rollback')
	assert.match(roundTrip(src), /rollback/)
})

test('a diagram: the names of the nodes survive a save', () => {
	// A regression: the names were regenerated, and the diffs became unreadable.
	const out = roundTrip(flow(['flowchart TD', '  start([Start]) --> check{Ready?}'].join('\n')))
	assert.match(out, /\bstart\(\[Start\]\)/)
	assert.match(out, /\bcheck\{Ready\?\}/)
})

test('a diagram: the colour is written with a style directive and read back', () => {
	const src = flow(['flowchart TD', '  a[one] --> b[two]', '  style a fill:#7c8f6f33,stroke:#7c8f6f'].join('\n'))
	const b = parseDoc(src).blocks[0]!
	assert.equal(b.nodes[0]!.color, 'sage')
	assert.equal(b.nodes[1]!.color, undefined)
	assert.match(roundTrip(src), /style a fill:#7c8f6f33,stroke:#7c8f6f/)
})

test('a diagram: manual positions travel through a mermaid comment', () => {
	const src = flow(['flowchart TD', '  a[one] --> b[two]', '  %% pos a 10 20', '  %% pos b 30 40'].join('\n'))
	const b = parseDoc(src).blocks[0]!
	assert.equal(b.manual, true)
	assert.deepEqual([b.nodes[0]!.mx, b.nodes[0]!.my], [10, 20])
	assert.match(roundTrip(src), /%% pos a 10 20/)
})

// ───────────────────────── the bend points of an edge ────────────────────────

const bent = (...extra: string[]) =>
	flow(['flowchart TD', '  a[one] --> b[two]', '  %% pos a 10 20', '  %% pos b 30 200', ...extra].join('\n'))

test('a diagram: the route of an edge travels through a mermaid comment', () => {
	const src = bent('  %% bend a b 120 60 120 140')
	const e = parseDoc(src).blocks[0]!.edges[0]!
	assert.deepEqual(e.hand, [
		{ x: 120, y: 60 },
		{ x: 120, y: 140 },
	])
	assert.match(roundTrip(src), /%% bend a b 120 60 120 140/)
})

test('a diagram: an edge with no route writes no line', () => {
	// An empty route and the absence of a route are one and the same; a line about it
	// in the file would be a difference with no difference.
	assert.ok(!/%% bend/.test(roundTrip(bent())))
})

test('a diagram: an edge with no points gets no route field', () => {
	assert.equal(parseDoc(bent()).blocks[0]!.edges[0]!.hand, undefined)
})

test('a diagram: two edges of one pair do not confuse their routes', () => {
	// The number is needed exactly here: without it both lines would go to the first edge.
	const src = flow(
		[
			'flowchart TD',
			'  a[one] --> b[two]',
			'  a --> b',
			'  %% pos a 10 20',
			'  %% pos b 30 200',
			'  %% bend a b 60 100',
			'  %% bend a b #2 -40 100',
		].join('\n')
	)
	const es = parseDoc(src).blocks[0]!.edges
	assert.equal(es.length, 2)
	assert.deepEqual(es[0]!.hand, [{ x: 60, y: 100 }])
	assert.deepEqual(es[1]!.hand, [{ x: -40, y: 100 }])
	const out = roundTrip(src)
	assert.match(out, /%% bend a b 60 100/)
	assert.match(out, /%% bend a b #2 -40 100/)
})

test('a diagram: the number is written only from the second edge of a pair', () => {
	// At the first one the number is not written, and that is not saving space: a line with "#1"
	// at a single edge would make one look for a second.
	const out = roundTrip(bent('  %% bend a b 60 100'))
	assert.ok(!/#1/.test(out), out)
})

test('a diagram: a route on an automatic diagram is not written, but is not lost either', () => {
	// `%% bend` with no `%% pos` is a route around a diagram that does not exist:
	// the layout is counted by the algorithm, and it lays points of its own. So the writing
	// does not write such a line. But it does not disappear from the file either: the block
	// was not edited, so there is nothing to lose in it.
	const src = flow(['flowchart TD', '  a[one] --> b[two]', '  %% bend a b 60 100'].join('\n'))
	const d = parseDoc(src)
	assert.equal(d.blocks[0]!.manual, false)
	assert.ok(!/%% bend/.test(written(src)), written(src))
	assert.match(roundTrip(src), /%% bend a b 60 100/)
})

test('a diagram: fractional and negative coordinates of a route are rounded', () => {
	const src = bent('  %% bend a b -12.6 100.4')
	assert.deepEqual(parseDoc(src).blocks[0]!.edges[0]!.hand, [{ x: -12.6, y: 100.4 }])
	assert.match(written(src), /%% bend a b -13 100/)
	// What rounds is the writing, not the opening of a file: in an untouched diagram a fraction
	// stays as it was written by hand.
	assert.match(roundTrip(src), /%% bend a b -12\.6 100\.4/)
})

test('a diagram: half a point is not a point', () => {
	// An odd tail is a line spoilt by hand; a pair with no second number
	// is not a point, and there is nowhere to read a whole number instead of it.
	const e = parseDoc(bent('  %% bend a b 60 100 999')).blocks[0]!.edges[0]!
	assert.deepEqual(e.hand, [{ x: 60, y: 100 }])
})

test('a diagram: a line break in a label travels as <br/>', () => {
	const src = flow(['flowchart TD', '  a[The first<br/>The second] --> b[One]'].join('\n'))
	assert.equal(parseDoc(src).blocks[0]!.nodes[0]!.text, 'The first\nThe second')
	assert.match(roundTrip(src), /<br\/>/)
})

test('a diagram: a subgraph is read as lanes', () => {
	const src = flow(
		['flowchart LR', '  subgraph Client', '    a[A request]', '  end', '  subgraph Warehouse', '    b[Picking]', '  end', '  a --> b'].join('\n')
	)
	const b = parseDoc(src).blocks[0]!
	assert.deepEqual(b.lanes, ['Client', 'Warehouse'])
	assert.equal(b.board, 'swimlane')
	assert.deepEqual(
		b.nodes.map((n) => n.lane),
		[0, 1]
	)
	assert.match(roundTrip(src), /subgraph Client/)
})

// ───────────────────────────── the remaining types ───────────────────────────

test('sequence: the participants, the messages and the dashes', () => {
	const src = flow(['sequenceDiagram', '  participant U as Client', '  participant A as API', '  U ->> A: A request', '  A -->> U: An answer'].join('\n'))
	const b = parseDoc(src).blocks[0]!
	assert.equal(b.kind, 'sequence')
	assert.deepEqual(
		b.nodes.map((n) => n.text),
		['Client', 'API']
	)
	assert.deepEqual(
		b.edges.map((e) => e.style),
		['solid', 'dashed']
	)
	roundTrip(src)
})

test('sequence: a record with no spaces is read the same as one with spaces', () => {
	// A regression: the name of a participant greedily ate the first dash of the arrow, and in
	// `B-->>A:` the participant became "B-". Mermaid does not demand spaces.
	const b = parseDoc(flow(['sequenceDiagram', '  A->>B: A request', '  B-->>A: An answer'].join('\n')))
		.blocks[0]!
	assert.deepEqual(
		b.nodes.map((n) => n.text),
		['A', 'B']
	)
	assert.deepEqual(
		b.edges.map((e) => e.style),
		['solid', 'dashed']
	)
})

test('sequence: a dash inside the name of a participant is kept', () => {
	const b = parseDoc(flow(['sequenceDiagram', '  web-app ->> api-v2: A request'].join('\n')))
		.blocks[0]!
	assert.deepEqual(
		b.nodes.map((n) => n.key),
		['web-app', 'api-v2']
	)
})

test('sequence: several edges between one pair are distinguishable', () => {
	// A regression: the uid was built out of the pair of nodes, a repeated pair wiped out the first.
	const b = parseDoc(flow(['sequenceDiagram', '  A ->> B: one', '  A ->> B: two'].join('\n'))).blocks[0]!
	assert.equal(b.edges.length, 2)
	assert.notEqual(b.edges[0]!.uid, b.edges[1]!.uid)
})

test('gantt: the dates, the durations and after', () => {
	const src = flow(
		['gantt', '  title A plan', '  dateFormat YYYY-MM-DD', '  section One', '  The first :a1, 2026-01-06, 14d', '  The second :after a1, 10d'].join('\n')
	)
	const b = parseDoc(src).blocks[0]!
	assert.equal(b.kind, 'gantt')
	assert.equal(b.caption, 'A plan')
	const [t1, t2] = b.nodes
	assert.equal(new Date(t1!.ganttStart!).toISOString().slice(0, 10), '2026-01-06')
	assert.equal((t1!.ganttEnd! - t1!.ganttStart!) / 86400000, 14)
	// `after` is resolved into a definite date — and that is what goes into the file.
	assert.equal(t2!.ganttStart, t1!.ganttEnd)
	roundTrip(src)
})

test('gantt: the marks set the colour', () => {
	const b = parseDoc(flow(['gantt', '  dateFormat YYYY-MM-DD', '  A :crit, x1, 2026-01-01, 1d'].join('\n'))).blocks[0]!
	assert.deepEqual(b.nodes[0]!.ganttTags, ['crit'])
	assert.equal(b.nodes[0]!.color, 'clay')
})

test('kanban: the columns and the cards', () => {
	const src = flow(['kanban', '  To do', '    k1[One]', '    k2[Two]', '  Done', '    k3[Three]'].join('\n'))
	const b = parseDoc(src).blocks[0]!
	assert.equal(b.board, 'kanban')
	assert.deepEqual(b.columns, ['To do', 'Done'])
	assert.deepEqual(
		b.nodes.map((n) => n.col),
		[0, 0, 1]
	)
	roundTrip(src)
})

test('journey: the steps, the scores and the sections', () => {
	const src = flow(['journey', '  title A path', '  section The start', '    Arrived: 3: A guest', '    Understood: 5: A guest'].join('\n'))
	const b = parseDoc(src).blocks[0]!
	assert.equal(b.board, 'journey')
	assert.deepEqual(
		b.nodes.map((n) => n.score),
		[3, 5]
	)
	roundTrip(src)
})

test('mermaid mindmap: the indents set the tree', () => {
	const src = flow(['mindmap', '  root((The root))', '    A branch', '      A leaf'].join('\n'))
	const b = parseDoc(src).blocks[0]!
	assert.equal(b.kind, 'mindmap')
	assert.equal(b.syntax, 'mermaid')
	assert.equal(b.root!.text, 'The root')
	assert.equal(b.root!.children[0]!.children[0]!.text, 'A leaf')
	roundTrip(src)
})

// ───────────────────────────── the whole document ────────────────────────────

test('a document: the kinds of the blocks are determined and kept', () => {
	const src = [
		'# Everything at once',
		'',
		'## A map',
		'',
		'- One',
		'  - Two',
		'',
		'## A diagram',
		'',
		'```mermaid',
		'flowchart TD',
		'  a[One] --> b[Two]',
		'```',
		'',
		'## Time',
		'',
		'```mermaid',
		'sequenceDiagram',
		'  A ->> B: hello',
		'```',
		'',
	].join('\n')
	const kinds = (t: string) => parseDoc(t).blocks.map((b) => b.board ?? b.kind)
	assert.deepEqual(kinds(src), ['mindmap', 'flow', 'sequence'])
	assert.deepEqual(kinds(roundTrip(src)), ['mindmap', 'flow', 'sequence'])
})

test('a document: text outside the diagrams is kept word for word', () => {
	const src = ['# A heading', '', 'An ordinary paragraph which is not a diagram.', '', '- A node', '', '> A quote after it.', ''].join('\n')
	const out = roundTrip(src)
	assert.match(out, /An ordinary paragraph which is not a diagram\./)
	assert.match(out, /> A quote after it\./)
})

test('a document: placeholder nodes do not get into the file', () => {
	// A regression: the placeholders of long edges leaked into markdown as `n80(())`.
	const src = flow(['flowchart TD', '  a --> b', '  b --> c', '  a --> c'].join('\n'))
	const doc = parseDoc(src)
	// The placeholders appear only in the layout, but the writing must not know them.
	const out = serializeDoc(doc)
	assert.doesNotMatch(out, /\(\(\)\)/)
	roundTrip(src)
})

test('an empty document does not drop the parsing', () => {
	for (const src of ['', '\n\n', '# Only a heading\n']) {
		assert.doesNotThrow(() => serializeDoc(parseDoc(src)))
	}
})

test('deleting a block carries its heading away too', () => {
	const src = ['# A doc', '', '## The first', '', '- An idea', '', '## The second', '', '- Another', ''].join('\n')
	const doc = parseDoc(src)
	assert.equal(doc.blocks.length, 2)
	const out = serializeDoc(doc, doc.blocks[0]!)
	assert.ok(!out.includes('## The first'), 'the heading of the deleted block stayed')
	assert.ok(!out.includes('An idea'), 'the body of the deleted block stayed')
	assert.ok(out.includes('## The second') && out.includes('Another'), 'the neighbouring block suffered')
})

test('renaming a block edits the line of the heading', () => {
	const doc = parseDoc(['## The old one', '', '- An idea', ''].join('\n'))
	setBlockTitle(doc, doc.blocks[0]!, 'The new one')
	const out = serializeDoc(doc)
	assert.ok(out.includes('## The new one') && !out.includes('## The old one'))
	assert.equal(parseDoc(out).blocks[0]!.title, 'The new one')
})

test('a block with no heading gets one from renaming', () => {
	// A list at the start of a file has no heading: the name is taken from the document
	// or thought up. Then a line has to be inserted, and the borders moved.
	const doc = parseDoc(['- An idea', '', '## A diagram', '', '```mermaid', 'flowchart TD', '  a[A step]', '```', ''].join('\n'))
	assert.equal(doc.blocks[0]!.srcTitle, -1)
	setBlockTitle(doc, doc.blocks[0]!, 'A map of ideas')
	const out = serializeDoc(doc)
	const back = parseDoc(out)
	assert.deepEqual(
		back.blocks.map((b) => b.title),
		['A map of ideas', 'A diagram']
	)
	assert.ok(out.includes('a[A step]'), 'the diagram drifted along with the shift of the borders')
})

test('the anchor of a heading is made as in GitHub', () => {
	assert.equal(slug('Publishing algorithm'), 'publishing-algorithm')
	assert.equal(slug('Lanes: approving a request'), 'lanes-approving-a-request')
	assert.equal(slug('  Two   spaces  '), 'two---spaces')
	// Letters outside Latin are kept rather than thrown away: the headings of a
	// document in any language have to stay reachable by an anchor.
	assert.equal(slug('Алгоритм публикации'), 'алгоритм-публикации')
})

test('the address of a document in a link is its name, and a slug where a name will not do', () => {
	// A space breaks a link in round brackets, so in the address it is %20 — and the
	// name itself stays readable, which is the whole point of addressing by name.
	assert.equal(docHref('Ideas of growth'), 'Ideas%20of%20growth.md')
	assert.equal(docBody('Ideas of growth'), '[Ideas of growth](Ideas%20of%20growth.md)')
	// A name that cannot be a file name — a colon, a slash, a hash, a question mark —
	// goes into the address as a slug, and the document is still found by it.
	assert.equal(docHref('Launch: a plan'), 'launch-a-plan.md')
	// A slug drops such a sign rather than turning it into a hyphen — only a space
	// becomes one, as at an anchor of a heading.
	assert.equal(docHref('Before/after'), 'beforeafter.md')
	// A name of punctuation alone has nothing to make an address out of: its slug is
	// empty, and `.md` is not a name. It is left as it is, and the sheet says honestly
	// that there is no document at such a link.
	assert.equal(docHref('???'), '???.md')
})

test('an internal link finds a diagram, and with a name a node too', () => {
	const doc = parseDoc(
		['# A doc', '', '## Parsing a request', '', '```mermaid', 'flowchart LR', '  in[Request] --> parse[Parsing]', '```', ''].join('\n')
	)
	assert.equal(findAnchor(doc, '#parsing-a-request')?.block.title, 'Parsing a request')
	assert.equal(findAnchor(doc, '#parsing-a-request')?.node, null)
	assert.equal(findAnchor(doc, '#parsing-a-request--parse')?.node?.text, 'Parsing')
	// The name of a node is good by its text too: the keys are not always there in the file.
	assert.equal(findAnchor(doc, '#parsing-a-request--request')?.node?.text, 'Request')
	assert.equal(findAnchor(doc, '#no-such-thing'), null)
})

// ───────────────────────────── the notes ─────────────────────────────────────

test('prose after a block becomes its note', () => {
	const src = ['# t', '', '- An idea', '  - A branch', '', 'This is a remark about the map.', ''].join('\n')
	const d = parseDoc(src)
	assert.equal(d.blocks.length, 1)
	assert.equal(d.blocks[0]!.note, 'This is a remark about the map.')
})

test('prose after a heading goes to the next block', () => {
	// After a heading the text introduces what follows it rather than finishing
	// what came before: that is how any document reads.
	const src = ['# t', '', '- The first', '', '## The second', '', 'An introductory paragraph.', '', '- An item'].join('\n')
	const b = parseDoc(src).blocks
	assert.equal(b.length, 2)
	assert.equal(b[0]!.note, undefined)
	assert.equal(b[1]!.note, 'An introductory paragraph.')
})

test('a note does not change the text of the document', () => {
	// The main property: a note writes nothing into the file. The lines stay where
	// they lay, and come out by the common walk of the document.
	const src = ['# t', '', '- An idea', '', 'A paragraph in between.', '', '## A second map', '', 'And one more paragraph.', '', '- An item', ''].join('\n')
	assert.equal(norm(roundTrip(src)), norm(src))
	const b = parseDoc(src).blocks
	assert.deepEqual(b.map((x) => x.note), ['A paragraph in between.', 'And one more paragraph.'])
})

test('a note is what the canvas does not draw yet', () => {
	// The border is movable and that is normal: a note is the spare path for everything
	// that became neither a node nor a diagram. The canvas has learned to draw a table and
	// code, and they have left the notes; a paragraph stayed.
	const d = parseDoc(['# t', '', '- An idea', '', 'Just a paragraph.', '', '```sh', 'git tag v1.0.0', '```', ''].join('\n'))
	assert.deepEqual(d.blocks.map((b) => b.kind), ['mindmap', 'code'])
	assert.equal(d.blocks[0]!.note, 'Just a paragraph.')
	assert.equal(d.blocks[1]!.note, undefined)
})

test('prose before and after one block gathers into one note', () => {
	const src = ['# t', '', '## A diagram', '', 'Before.', '', '- An item', '', 'After.', ''].join('\n')
	assert.equal(parseDoc(src).blocks[0]!.note, 'Before.\n\nAfter.')
})

test('a block with no prose has no note at all', () => {
	// An empty line is not a note, and there must be no field: otherwise a dot at the
	// heading will appear where there is nothing to read.
	assert.equal(parseDoc(['# t', '', '- An idea', '', ''].join('\n')).blocks[0]!.note, undefined)
})

test('prose with not a single block does not go anywhere', () => {
	const src = ['# t', '', 'Just text, and not a single diagram.', ''].join('\n')
	const d = parseDoc(src)
	assert.equal(d.blocks.length, 0)
	assert.equal(norm(serializeDoc(d)), norm(src))
})

// ───────────────────────── the colour of a branch of a map ───────────────────

test('a map: the colour of a branch travels in a magic comment and is inherited by the subtree', () => {
	// An item of a list has no attributes, so the carrier is an HTML comment
	// with a namespace, like the "magic comments" of markmap:
	// in GitHub and Obsidian it is invisible, for us it is data.
	const src = ['# t', '', '- An idea <!-- mm: color=sage -->', '  - A branch', '- Another'].join('\n')
	const k = kidsOf(parseDoc(src).blocks[0]!)
	assert.equal(k[0]!.text, 'An idea')
	assert.equal(k[0]!.color, 'sage')
	// The colour stands on one node: the inheritance is counted by the view, not by the file —
	// otherwise the marker would be duplicated on every line of the subtree.
	assert.equal(k[0]!.children[0]!.color, undefined)
	assert.equal(k[1]!.color, undefined)
	assert.match(roundTrip(src), /- An idea <!-- mm: color=sage -->/)
})

test('a map: the colour gets along with a checkbox and with a continuation of an item', () => {
	const src = ['# t', '', '- [x] To do <!-- mm: color=clay -->', '  the second line'].join('\n')
	const n = kidsOf(parseDoc(src).blocks[0]!)[0]!
	assert.equal(n.text, 'To do\nthe second line')
	assert.equal(n.checked, true)
	assert.equal(n.color, 'clay')
	// The marker stays on the first line: a continuation is the text of the item.
	// The writing aligns it under its own indent, the source keeps its own.
	assert.match(written(src), /- \[x\] To do <!-- mm: color=clay -->\n {6}the second line/)
	assert.match(roundTrip(src), /- \[x\] To do <!-- mm: color=clay -->\n {2}the second line/)
})

test('a map: a node with no colour writes no marker', () => {
	assert.ok(!/<!-- mm:/.test(roundTrip(['# t', '', '- An idea', '  - A branch'].join('\n'))))
})

test('a map: an arbitrary colour survives the circle too', () => {
	const src = ['# t', '', '- An idea <!-- mm: color=#a84f32 -->'].join('\n')
	assert.equal(kidsOf(parseDoc(src).blocks[0]!)[0]!.color, '#a84f32')
	assert.match(roundTrip(src), /<!-- mm: color=#a84f32 -->/)
})

test('a map: the dashed line of a branch travels in the same marker', () => {
	const src = ['# t', '', '- An idea', '  - A guess <!-- mm: line=dash -->', '  - A fact'].join('\n')
	const b = parseDoc(src).blocks[0]!
	const kid = kidsOf(b)[0]!
	const wire = (name: string) => b.edges.find((e) => e.to.text === name)!.style
	assert.equal(kid.children[0]!.text, 'A guess')
	assert.equal(wire('A guess'), 'dashed')
	// A solid one is the default, and it has no marker.
	assert.equal(wire('A fact'), 'solid')
	const out = roundTrip(src)
	assert.match(out, /- A guess <!-- mm: line=dash -->/)
	assert.match(out, /- A fact$/m)
})

test('a map: the colour and the line travel in one marker, not in two', () => {
	const src = ['# t', '', '- Risks <!-- mm: color=clay line=thick -->'].join('\n')
	const b = parseDoc(src).blocks[0]!
	const n = kidsOf(b)[0]!
	assert.equal(n.text, 'Risks')
	assert.equal(n.color, 'clay')
	assert.equal(b.edges.find((e) => e.to === n)!.style, 'thick')
	assert.match(roundTrip(src), /- Risks <!-- mm: color=clay line=thick -->/)
})

// ───────────────────────────── a table ───────────────────────────────────────

const table = (...rows: string[]) => `# t\n\n${rows.join('\n')}\n`

test('a table: the rows and the columns become cells', () => {
	const d = parseDoc(table('| What | Why |', '|---|---|', '| one | two |'))
	const b = d.blocks[0]!
	assert.equal(b.kind, 'table')
	assert.equal(b.nodes.length, 4)
	assert.deepEqual(
		b.nodes.map((n) => [n.lane, n.col, n.text]),
		[
			[0, 0, 'What'],
			[0, 1, 'Why'],
			[1, 0, 'one'],
			[1, 1, 'two'],
		]
	)
})

test('a table: the separator is kept as it was', () => {
	// In it the alignment of the columns is written down, and to rewrite it with dashes
	// of our own would mean losing `:---:`.
	const src = table('| a | b | c |', '|:---|:---:|---:|', '| 1 | 2 | 3 |')
	assert.deepEqual(parseDoc(src).blocks[0]!.columns, [':---', ':---:', '---:'])
	// An untouched table comes back as its own line, an edited one as a record;
	// the alignment holds in both.
	assert.match(roundTrip(src), /\|:---\|:---:\|---:\|/)
	assert.match(written(src), /\| :--- \| :---: \| ---: \|/)
})

test('a table: the circle does not change the contents', () => {
	const src = table('| What | Why |', '| --- | --- |', '| one | two |', '| three | four |')
	const out = roundTrip(src)
	for (const word of ['What', 'Why', 'one', 'two', 'three', 'four']) {
		assert.match(out, new RegExp(word))
	}
	assert.equal(parseDoc(out).blocks[0]!.nodes.length, 6)
})

test('a table: a pipe inside a cell does not divide it', () => {
	const d = parseDoc(table('| an expression |', '|---|', '| a \\| b |'))
	assert.equal(d.blocks[0]!.nodes[1]!.text, 'a | b')
	assert.match(roundTrip(table('| an expression |', '|---|', '| a \\| b |')), /a \\\| b/)
})

test('a table: with no separator it is not a table but prose', () => {
	// Otherwise any line with a pipe would turn into a block.
	const d = parseDoc(table('| just text |', 'and one more line'))
	assert.equal(d.blocks.length, 0)
})

test('a table: empty cells are not lost', () => {
	const src = table('| a | b |', '|---|---|', '| 1 |  |')
	const b = parseDoc(src).blocks[0]!
	assert.equal(b.nodes.length, 4)
	assert.equal(b.nodes[3]!.text, '')
	assert.equal(norm(roundTrip(src)), norm(roundTrip(roundTrip(src))))
})

// ───────────────────────────── a code block ──────────────────────────────────

const fence = (...body: string[]) => `# t\n\n${body.join('\n')}\n`

test('code: a fence that is not mermaid becomes a code block', () => {
	const d = parseDoc(fence('```ts', 'const a = 1', '```'))
	const b = d.blocks[0]!
	assert.equal(b.kind, 'code')
	assert.equal(b.lang, 'ts')
	assert.equal(b.nodes.length, 1)
	assert.equal(b.nodes[0]!.text, 'const a = 1')
})

test('code: the spaces and the empty lines are kept word for word', () => {
	// In code every space matters, so there is nothing to trim or collapse.
	const src = fence('```py', 'def f():', '    return [', '', '        1,', '    ]', '```')
	assert.equal(norm(roundTrip(src)), norm(src))
	assert.equal(parseDoc(src).blocks[0]!.nodes[0]!.text, 'def f():\n    return [\n\n        1,\n    ]')
})

test('code: the language comes back into place, and its absence too', () => {
	assert.match(roundTrip(fence('```rust', 'fn main() {}', '```')), /```rust/)
	const bare = roundTrip(fence('```', 'just text', '```'))
	assert.match(bare, /```\njust text\n```/)
})

test('code: the markup inside stays text', () => {
	// `*an asterisk*` in code is an asterisk, not italics; the parsing does not touch it.
	const src = fence('```js', "const s = '**bold**'", '```')
	assert.equal(parseDoc(src).blocks[0]!.nodes[0]!.text, "const s = '**bold**'")
	assert.equal(norm(roundTrip(src)), norm(src))
})

test('code: mermaid is still a diagram, not code', () => {
	const d = parseDoc(fence('```mermaid', 'flowchart TD', '  a --> b', '```'))
	assert.equal(d.blocks[0]!.kind, 'flow')
})

test('code: an empty fence does not fall over', () => {
	const d = parseDoc(fence('```sh', '```'))
	assert.equal(d.blocks[0]!.kind, 'code')
	assert.equal(d.blocks[0]!.nodes[0]!.text, '')
})

// ───────────────────────── the remarks of the parsing ───────────────────────

test('a marker of a branch that was not understood does not vanish in silence', () => {
	const d = parseDoc(['# t', '', '- An idea <!-- mm: colour=sage -->'].join('\n'))
	assert.equal(d.warnings.length, 1)
	assert.match(d.warnings[0]!, /colour/)
})

test('an unfit value of a line is a remark too', () => {
	const d = parseDoc(['# t', '', '- An idea <!-- mm: line=wavy -->'].join('\n'))
	assert.match(d.warnings[0]!, /wavy/)
})

test('a property with no equals sign', () => {
	const d = parseDoc(['# t', '', '- An idea <!-- mm: thick -->'].join('\n'))
	assert.match(d.warnings[0]!, /key=value/)
})

test('a spoilt %% pos line is remarked upon', () => {
	const src = flow(['flowchart TD', '  a --> b', '  %% pos a ten 20'].join('\n'))
	assert.equal(parseDoc(src).warnings.length, 1)
	assert.match(parseDoc(src).warnings[0]!, /%% pos a/)
})

test('correct markers give no remarks', () => {
	const ok = [
		'# t',
		'',
		'- An idea <!-- mm: color=clay line=dash -->',
		'',
		'```mermaid',
		'flowchart TD',
		'  a --> b',
		'  %% pos a 10 20',
		'  %% pos b 30 40',
		'  %% bend a b 15 25',
		'```',
	].join('\n')
	assert.deepEqual(parseDoc(ok).warnings, [])
})

test('one and the same remark is not repeated', () => {
	// Twenty lines with one typo are one typo.
	const d = parseDoc(['# t', '', '- One <!-- mm: colour=a -->', '- Two <!-- mm: colour=b -->'].join('\n'))
	assert.equal(d.warnings.length, 1)
})

// ───────────────────────── the view out of the document ─────────────────────

const front = (...body: string[]) => `---\n${body.join('\n')}\n---\n\n# t\n\n- An idea\n`

test('a document may set the view', () => {
	const d = parseDoc(front('mm:', '  theme: classic', '  grow: v'))
	assert.deepEqual(d.view, { theme: 'classic', grow: 'v' })
	assert.deepEqual(d.warnings, [])
})

test('the opening block does not become a note', () => {
	// Otherwise the settings of the view would hang as a dot at the first diagram.
	const d = parseDoc(front('mm:', '  theme: classic'))
	assert.equal(d.blocks[0]!.note, undefined)
})

test('the opening block stays in the file', () => {
	const src = front('mm:', '  theme: branch')
	assert.match(roundTrip(src), /mm:\n {2}theme: branch/)
})

test('foreign keys in the opening block are not ours and are not touched', () => {
	const d = parseDoc(front('title: About everything', 'mm:', '  skin: light'))
	assert.deepEqual(d.view, { skin: 'light' })
	assert.deepEqual(d.warnings, [])
})

test('an unfit value of the view is a remark, not a quiet skip', () => {
	const d = parseDoc(front('mm:', '  theme: striped'))
	assert.deepEqual(d.view, {})
	assert.match(d.warnings[0]!, /striped/)
})

test('an unfamiliar setting of the view is a remark too, in any alphabet', () => {
	// The key is deliberately not in Latin letters: a document may be written in any
	// language, and the parsing promises a remark for an unfamiliar word in any alphabet.
	assert.match(parseDoc(front('mm:', '  шрифт: крупный')).warnings[0]!, /шрифт/)
})

/*
 * The document's heading on the canvas.
 *
 * `title: canvas` moves the `#` heading and the words under it out of the crumb
 * and onto the picture. The condition without which it must not be done: a
 * document that did not ask for it does not change by one letter — the lead
 * stays the note of the block it introduces, as it has always been.
 */

const LEAD = [
	'# Company Brain',
	'',
	'How data reaches a person.',
	'',
	'## The person',
	'',
	'- Who asks',
	'',
]

test('the words under the heading become the lead where the heading is on the canvas', () => {
	const d = parseDoc(['---', 'mm:', '  title: canvas', '---', '', ...LEAD].join('\n'))
	assert.deepEqual(d.view, { title: 'canvas' })
	assert.equal(d.title, 'Company Brain')
	assert.equal(d.lead, 'How data reaches a person.')
	// And they are no longer the note of the block they introduce: the words are
	// drawn once, and twice would be an echo.
	assert.equal(d.blocks[0]!.note, undefined)
})

test('without the key the same words stay what they have always been', () => {
	// Before a `##` of somebody else's they vanish, as prose before a heading always
	// has: relating it to what starts after that heading would be a lie.
	const d = parseDoc(LEAD.join('\n'))
	assert.equal(d.lead, undefined)
	assert.equal(d.blocks[0]!.note, undefined)
	// And straight above a list they are that list's note, as they always have been.
	const n = parseDoc(['# t', '', 'How data reaches a person.', '', '- An idea'].join('\n'))
	assert.equal(n.lead, undefined)
	assert.equal(n.blocks[0]!.note, 'How data reaches a person.')
})

test('the lead ends where the picture begins', () => {
	// A list may follow the heading with no `##` of its own, and the prose after
	// that list is a remark on it rather than the document's lead.
	const d = parseDoc(
		['---', 'mm:', '  title: canvas', '---', '', '# t', '', 'The lead.', '', '- An idea', '', 'A remark.'].join(
			'\n'
		)
	)
	assert.equal(d.lead, 'The lead.')
	assert.equal(d.blocks[0]!.note, 'A remark.')
	// The lead itself is NOT also the note: it is drawn once.
	assert.ok(!d.blocks[0]!.note!.includes('The lead'))
})

test('the heading on the canvas changes not a letter of the file', () => {
	const src = ['---', 'mm:', '  title: canvas', '---', '', ...LEAD].join('\n')
	assert.equal(roundTrip(src), src)
})

test('a foreign title in the opening block is not ours', () => {
	// `title:` unindented is somebody else's front matter — a static site's, say.
	// Ours lives under `mm:` and the two do not meet.
	const d = parseDoc(front('title: About everything', 'mm:', '  title: canvas'))
	assert.deepEqual(d.view, { title: 'canvas' })
	assert.deepEqual(d.warnings, [])
})

test('an unfit place for the heading is a remark', () => {
	const d = parseDoc(front('mm:', '  title: sideways'))
	assert.deepEqual(d.view, {})
	assert.match(d.warnings[0]!, /sideways/)
})

test('an unclosed opening block does not count as a block', () => {
	// Otherwise the very first line `---` would eat the whole document.
	const d = parseDoc(['---', 'mm:', '  theme: classic', '', '# t', '', '- An idea'].join('\n'))
	assert.deepEqual(d.view, {})
	assert.equal(d.blocks.length, 1)
})

/*
 * The place of a block that is not a sheet.
 *
 * A sheet says where it stands inside its own marker, on the first line of the
 * quote. A map and a diagram have no such line — the first line of a list or of a
 * fence is already the person's text — so the place stands above the block, alone
 * on a line, in the shape `kind=links` has had from the start.
 */

test('a place above a map is read, kept and written back', () => {
	const src = ['# t', '', '## Ideas', '<!-- mm: at=120,-40 -->', '', '- Growth', '  - Ads'].join('\n')
	const d = parseDoc(src)
	const b = d.blocks[0]!
	assert.equal(b.kind, 'mindmap')
	assert.deepEqual(b.at, { x: 120, y: -40 })
	// The marker line belongs to the block now: the block writes it back itself.
	assert.equal(serializeBlock(b)[0], '<!-- mm: at=120,-40 -->')
	assert.equal(norm(roundTrip(src)), norm(src))
})

test('a place moves to the block below, whatever the block is', () => {
	for (const body of [['- Growth'], ['```mermaid', 'flowchart TD', '  A[Q1]', '```'], ['| a | b |', '|---|---|', '| 1 | 2 |']]) {
		const d = parseDoc(['# t', '', '## B', '<!-- mm: at=80,12 -->', '', ...body].join('\n'))
		assert.deepEqual(d.blocks[0]!.at, { x: 80, y: 12 }, body[0])
	}
})

test('a dragged map writes its place where there was none', () => {
	const d = parseDoc(['# t', '', '## Ideas', '', '- Growth'].join('\n'))
	const b = d.blocks[0]!
	assert.equal(b.at, undefined)
	// What a drag does: the block is given a place, and the write must carry it.
	b.at = { x: 300.4, y: -17.8 }
	// Rounded: a place is written in whole pixels, as a sheet's is.
	assert.deepEqual(serializeBlock(b), ['<!-- mm: at=300,-18 -->', '', '- Growth'])
	const back = parseDoc(serializeDoc(d))
	assert.deepEqual(back.blocks[0]!.at, { x: 300, y: -18 })
})

test('a sheet keeps writing its place in its own marker', () => {
	const src = ['# t', '', '> <!-- mm: kind=sticky at=40,60 -->', '> A note'].join('\n')
	const d = parseDoc(src)
	assert.deepEqual(d.blocks[0]!.at, { x: 40, y: 60 })
	// No second marker above the quote: one object, one place, one line that says it.
	assert.equal(serializeBlock(d.blocks[0]!)[0], '> <!-- mm: kind=sticky at=40,60 -->')
	assert.equal(norm(roundTrip(src)), norm(src))
})

test('a place above nothing is a remark, and the line stays', () => {
	const src = ['# t', '', '## Ideas', '<!-- mm: at=10,10 -->'].join('\n')
	const d = parseDoc(src)
	assert.match(d.warnings[0]!, /stands above nothing/)
	// Nobody owns the line, so the write copies it over untouched.
	assert.equal(norm(serializeDoc(d)), norm(src))
})

test('an unfit place and an unknown property of a block each earn a word', () => {
	// Through a space it would be two properties: a marker splits on spaces, and the
	// second half would earn a word of its own. Here the whole value is one token.
	const bad = parseDoc(['# t', '', '<!-- mm: at=1;2 -->', '', '- Growth'].join('\n'))
	assert.match(bad.warnings[0]!, /a place is written as at=x,y/)
	assert.equal(bad.blocks[0]!.at, undefined)
	const odd = parseDoc(['# t', '', '<!-- mm: colour=plum -->', '', '- Growth'].join('\n'))
	assert.match(odd.warnings[0]!, /I do not know such a property of a block/)
})

test('a links block is not taken for a place', () => {
	const src = ['# t', '', '## Ideas', '', '- Growth', '', '<!-- mm: kind=links -->', '', '- [a](#ideas) --> [b](#ideas--growth)'].join('\n')
	const d = parseDoc(src)
	assert.equal(d.blocks[1]!.kind, 'links')
	assert.equal(d.blocks[1]!.at, undefined)
	assert.deepEqual(d.warnings, [])
	assert.equal(norm(roundTrip(src)), norm(src))
})
