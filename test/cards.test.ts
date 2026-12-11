import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cardRoom, cardRows, layoutCards } from '../src/layout/cards.ts'
import { parseDoc, serializeBlock, serializeDoc } from '../src/md.ts'
import type { Block } from '../src/types.ts'

const doc = (...lines: string[]) => parseDoc(lines.join('\n'))
const MARK = '<!-- mm: kind=cards -->'

/*
 * A panel of cards is a list under a marker, and that is the whole of its syntax.
 * So the tests are about the two things that could go wrong in it: that an
 * ordinary list goes on being a map, and that everything the panel is told lives
 * through a write and a read.
 */

test('a list under the marker becomes a panel, a list without it stays a map', () => {
	const d = doc('# t', '', MARK, '', '- **One**', '  the body', '- Two')
	const b = d.blocks[0]!
	assert.equal(b.kind, 'cards')
	assert.equal(b.nodes.length, 2)
	// The bold lead is the heading, what follows it the body — one text, two lines.
	assert.equal(b.nodes[0]!.text, 'One\nthe body')
	assert.equal(b.nodes[1]!.text, 'Two')

	const plain = doc('# t', '', '- One', '- Two')
	assert.equal(plain.blocks[0]!.kind, 'mindmap')
})

test('a numbered list is prose until a marker says otherwise', () => {
	// The protection of documents already written: a list of steps in somebody's
	// notes must not become a diagram because panels have appeared.
	const d = doc('# t', '', '- node', '', '1. first', '2. second')
	assert.equal(d.blocks.length, 1)
	assert.equal(d.blocks[0]!.kind, 'mindmap')
	assert.match(d.blocks[0]!.note ?? '', /first/)
})

test('numbers give badges, and a change of list gives a new row', () => {
	const d = doc('# t', '', MARK, '', '1. One', '2. Two', '', '- Three', '- Four')
	const b = d.blocks[0]!
	assert.deepEqual(
		b.nodes.map((n) => [n.lane, n.badge]),
		[[0, 1], [0, 2], [1, undefined], [1, undefined]]
	)
})

test('the dash form of a heading is read, and the canonical one is written', () => {
	const d = doc('# t', '', MARK, '', '- **Routing** — which aggregates answer')
	const b = d.blocks[0]!
	assert.equal(b.nodes[0]!.text, 'Routing\nwhich aggregates answer')
	// Untouched, the block gives its own lines back — that is the document's walk,
	// and the round trip below checks it. `serializeBlock` always writes anew, and
	// what it writes is the canonical form: the heading bold, the body under it.
	b.nodes[0]!.text = 'Routing\nwhich aggregates answer the question'
	assert.deepEqual(serializeBlock(b), [
		MARK,
		'',
		'- **Routing**',
		'  which aggregates answer the question',
	])
})

test('a card of one line is written without the asterisks', () => {
	const d = doc('# t', '', MARK, '', '- Dashboards')
	const b = d.blocks[0]!
	b.nodes[0]!.text = 'Dashboards and other systems'
	assert.deepEqual(serializeBlock(b), [MARK, '', '- Dashboards and other systems'])
})

test('the marker carries the tone, the width and the place in one line', () => {
	const d = doc('# t', '', '<!-- mm: kind=cards color=mustard w=1264 at=40,80 -->', '', '- One')
	const b = d.blocks[0]!
	assert.equal(b.color, 'mustard')
	assert.equal(b.width, 1264)
	assert.deepEqual(b.at, { x: 40, y: 80 })
	b.nodes[0]!.text = 'Another'
	assert.equal(serializeBlock(b)[0], '<!-- mm: kind=cards color=mustard w=1264 at=40,80 -->')
})

test('a card keeps its own tone and its dashed outline', () => {
	const d = doc('# t', '', MARK, '', '- One <!-- mm: color=clay line=dash -->')
	const n = d.blocks[0]!.nodes[0]!
	assert.equal(n.color, 'clay')
	assert.equal(n.dash, true)
	d.blocks[0]!.nodes[0]!.text = 'Two'
	assert.deepEqual(serializeBlock(d.blocks[0]!), [MARK, '', '- Two <!-- mm: color=clay line=dash -->'])
})

test('the paragraph between the marker and the list is the panel sub-title', () => {
	const d = doc('# t', '', MARK, '', 'one door and one control point', '', '- One')
	const b = d.blocks[0]!
	assert.equal(b.caption, 'one door and one control point')
	// And it is not the note: a note hangs by the heading as a dot.
	assert.equal(b.note, undefined)
	b.nodes[0]!.text = 'Two'
	assert.deepEqual(serializeBlock(b), [MARK, '', 'one door and one control point', '', '- Two'])
})

test('a document with a panel comes back out of the writing word for word', () => {
	const src = [
		'# Company Brain',
		'',
		'## The gateway',
		'',
		'<!-- mm: kind=cards color=mustard -->',
		'',
		'one door and one control point',
		'',
		'1. **Reading the request**',
		'   who asks, and what for',
		'2. **Routing**',
		'   which aggregates answer',
		'',
		'- **The journal** — who asked',
		'- Dashboards <!-- mm: line=dash -->',
		'',
	].join('\n')
	assert.equal(serializeDoc(parseDoc(src)), src)
})

test('an unknown kind in a marker is a remark, not a breakage', () => {
	const d = doc('# t', '', '<!-- mm: kind=panel -->', '', '- One')
	assert.equal(d.blocks[0]!.kind, 'mindmap')
	assert.match(d.warnings.join(' '), /kind=panel/)
})

/* ── the layout ──────────────────────────────────────────────────────────── */

const panel = (rows: number[], width?: number): Block => {
	const d = doc('# t', '', MARK, '', '- One')
	const b = d.blocks[0]!
	b.width = width
	b.nodes = []
	rows.forEach((count, lane) => {
		for (let i = 0; i < count; i++) {
			b.nodes.push({ ...d.blocks[0]!.nodes[0]!, lane, w: 0, h: 40 + lane * 10 })
		}
	})
	return b
}

test('a row of two cards divides the room of a row of five', () => {
	const b = panel([5, 2])
	const rows = cardRows(b)
	assert.equal(rows.length, 2)
	assert.equal(rows[0]!.w, 240)
	// 5 × 240 + 4 × 16 = 1264; two cards share it with one gap between them.
	assert.equal(cardRoom(b), 1264)
	assert.equal(rows[1]!.w, (1264 - 16) / 2)
})

test('a row longer than five cards wraps instead of running off the sheet', () => {
	const rows = cardRows(panel([10]))
	assert.equal(rows.length, 2)
	assert.deepEqual(rows.map((r) => r.cards.length), [5, 5])
})

test('the cards of one row share a height, and the frame holds them all', () => {
	const b = panel([2])
	b.nodes[1]!.h = 90
	const r = layoutCards(b)
	assert.equal(b.nodes[0]!.h, 90)
	assert.equal(b.nodes[0]!.y, b.nodes[1]!.y)
	const frame = b.deco.find((d) => d.kind === 'frame')!
	assert.equal(frame.kind === 'frame' && frame.h, r.h)
	assert.equal(r.h, 90 + 16 * 2)
})

test('the width given by hand is the room the cards divide', () => {
	const rows = cardRows(panel([4], 1000))
	assert.equal(rows[0]!.w, (1000 - 16 * 3) / 4)
})
