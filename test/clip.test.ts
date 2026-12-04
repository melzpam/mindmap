import assert from 'node:assert/strict'
import { test } from 'node:test'
import { copyMarkdown, pasteMarkdown } from '../src/clip.ts'
import { parseDoc, serializeDoc } from '../src/md.ts'
import type { Node } from '../src/types.ts'

/**
 * The clipboard is checked the same way as the format itself: a copy of a piece of
 * the document is markdown, so it can be compared with a string, while a paste can
 * be run back through the parse.
 */

const MAP = `# Map

- Product
  - What we solve
    - The pain
  - For whom
- Launch
`

const FLOW = `## Diagram

\`\`\`mermaid
flowchart TD
  a[Start] --> b{Type}
  b -->|yes| c[Step]
  b -->|no| d[Stop]
\`\`\`
`

const find = (doc: ReturnType<typeof parseDoc>, text: string): Node =>
	doc.blocks.flatMap((b) => b.nodes).find((n) => n.text === text)!

test('a copy of a map branch is a list with its subtree', () => {
	const doc = parseDoc(MAP)
	const b = doc.blocks[0]!
	const md = copyMarkdown([find(doc, 'Product')], b)
	assert.equal(md, '- Product\n  - What we solve\n    - The pain\n  - For whom')
})

test('a copy does not duplicate a node selected together with its ancestor', () => {
	// Otherwise "select all and copy" would give every branch twice:
	// once inside the parent, a second time on its own.
	const doc = parseDoc(MAP)
	const b = doc.blocks[0]!
	const md = copyMarkdown([find(doc, 'Product'), find(doc, 'What we solve'), find(doc, 'The pain')], b)
	assert.equal(md.match(/The pain/g)!.length, 1)
	assert.ok(md.startsWith('- Product'))
})

test('a copy of a piece of a diagram is mermaid with the chosen nodes and edges', () => {
	const doc = parseDoc(FLOW)
	const b = doc.blocks[0]!
	const md = copyMarkdown([find(doc, 'Type'), find(doc, 'Step')], b)
	assert.ok(md.startsWith('```mermaid\nflowchart TD'))
	assert.ok(md.includes('{Type}'))
	assert.ok(md.includes('[Step]'))
	// Start and Stop are not chosen — neither they nor the edges to them are copied.
	assert.ok(!md.includes('Start'))
	assert.ok(!md.includes('Stop'))
})

test('a copy of a diagram does not drag the coordinates along', () => {
	// Otherwise the pasted copy would lie exactly over the original.
	const doc = parseDoc(FLOW)
	const b = doc.blocks[0]!
	b.manual = true
	for (const n of b.nodes) {
		n.mx = 100
		n.my = 200
	}
	assert.ok(!copyMarkdown(b.nodes, b).includes('%% pos'))
})

test('pasting a list into a map node hangs it as children', () => {
	const doc = parseDoc(MAP)
	const b = doc.blocks[0]!
	const target = find(doc, 'Launch')
	const r = pasteMarkdown(doc, '- Channels\n  - The site\n- Metrics\n', { block: b, node: target })

	assert.equal(r.grew, false)
	assert.deepEqual(target.children.map((c) => c.text), ['Channels', 'Metrics'])
	assert.equal(r.select.length, 2)
	// The nesting survived, and the tree is rebuilt: the nodes are visible to the block.
	assert.equal(target.children[0]!.children[0]!.text, 'The site')
	assert.ok(b.nodes.includes(target.children[0]!.children[0]!))
	assert.ok(serializeDoc(doc).includes('- Launch\n  - Channels\n    - The site\n  - Metrics'))
})

test('pasting a diagram appends a block to the end of the document', () => {
	const doc = parseDoc(MAP)
	const before = doc.blocks.length
	const r = pasteMarkdown(doc, FLOW, { block: doc.blocks[0]!, node: find(doc, 'Launch') })

	assert.equal(r.grew, true)
	assert.equal(doc.blocks.length, before + 1)
	// The document is read back after this: the block stood in the text, not beside it.
	const again = parseDoc(serializeDoc(doc))
	assert.equal(again.blocks.length, before + 1)
	assert.ok(again.blocks.some((b) => b.nodes.some((n) => n.text === 'Start')))
})

test('pasting plain text makes nodes rather than one paragraph', () => {
	const doc = parseDoc(MAP)
	const b = doc.blocks[0]!
	const target = find(doc, 'Launch')
	const r = pasteMarkdown(doc, 'Channels\nMetrics\n', { block: b, node: target })

	assert.deepEqual(r.select.map((n) => n.text), ['Channels', 'Metrics'])
	assert.deepEqual(target.children.map((c) => c.text), ['Channels', 'Metrics'])
})

test('an empty paste changes nothing', () => {
	const doc = parseDoc(MAP)
	const before = serializeDoc(doc)
	const r = pasteMarkdown(doc, '   \n\n', { block: doc.blocks[0]!, node: find(doc, 'Launch') })
	assert.deepEqual(r.select, [])
	assert.equal(serializeDoc(doc), before)
})

test('pasting a list with no chosen node lands as a separate block', () => {
	const doc = parseDoc(MAP)
	const r = pasteMarkdown(doc, '- A separate map\n  - A branch\n', { block: null, node: null })
	assert.equal(r.grew, true)
	assert.ok(serializeDoc(doc).includes('- A separate map'))
})

test('a copy of a board node takes the whole block', () => {
	// A card outside its column loses its meaning, so the board is copied.
	const doc = parseDoc(
		'```mermaid\nkanban\n  To do\n    t1[Write]\n  In progress\n    t2[Check]\n```\n'
	)
	const b = doc.blocks[0]!
	const md = copyMarkdown([b.nodes[0]!], b)
	assert.ok(md.includes('Write'))
	assert.ok(md.includes('Check'))
})
