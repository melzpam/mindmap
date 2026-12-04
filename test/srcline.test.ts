import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseDoc } from '../src/md.ts'

/*
 * `srcLine` — the line of the file a node was declared on. By it the source
 * editor puts its strip on the row the canvas is standing on, so what is checked
 * here is the arithmetic of the shift: a list starts at its own first line, the
 * body of a fence one line after the opening ```, a sheet one line after its
 * marker.
 */

const lineOf = (md: string, text: string) => {
	const n = parseDoc(md)
		.blocks.flatMap((b) => b.nodes)
		.find((x) => x.text === text)
	assert.ok(n, `no node "${text}"`)
	return n.srcLine
}

const at = (md: string, i: number) => md.split('\n')[i]

test('a list: the line is the item itself', () => {
	const md = '# Plan\n\n- Risks\n  - The dates\n- Money\n'
	assert.equal(lineOf(md, 'Risks'), 2)
	assert.equal(lineOf(md, 'The dates'), 3)
	assert.equal(lineOf(md, 'Money'), 4)
	// And the numbers really point at those rows, not merely at each other.
	assert.equal(at(md, lineOf(md, 'The dates')!), '  - The dates')
})

test('a list: the marker and the checkbox do not shift the line', () => {
	const md = '# Plan\n\n- [x] Done <!-- mm: color=moss -->\n- Next\n'
	assert.equal(lineOf(md, 'Done'), 2)
	assert.equal(lineOf(md, 'Next'), 3)
})

test('a map in mermaid: the fence shifts it by one', () => {
	const md = ['# t', '', '```mermaid', 'mindmap', '  Root', '    First', '    Second', '```'].join('\n')
	assert.equal(lineOf(md, 'Root'), 4)
	assert.equal(lineOf(md, 'First'), 5)
	assert.equal(lineOf(md, 'Second'), 6)
	assert.equal(at(md, lineOf(md, 'Second')!), '    Second')
})

test('a diagram: a node belongs to the line it is first named on', () => {
	const md = [
		'# t',
		'',
		'```mermaid',
		'flowchart TD',
		'  a([Start]) --> b[Step]',
		'  b --> c{Fork}',
		'  c -->|yes| a',
		'```',
	].join('\n')
	assert.equal(lineOf(md, 'Start'), 4)
	// `b` is named twice; the line is the first, where it is declared in full.
	assert.equal(lineOf(md, 'Step'), 4)
	assert.equal(lineOf(md, 'Fork'), 5)
})

test('a sheet: the line is the first of the body, not the marker', () => {
	const md = ['# t', '', '> <!-- mm: kind=sticky at=0,0 w=240 -->', '> ### Marketing', '> 1. ASO', ''].join('\n')
	const b = parseDoc(md).blocks[0]!
	assert.equal(b.srcStart, 2)
	assert.equal(b.nodes[0]!.srcLine, 3)
	assert.equal(at(md, 3), '> ### Marketing')
})

test('where a node has no line of its own there is none, and the editor falls back', () => {
	// A table's cell and a Gantt's bar really have no line to themselves — a row of
	// the table is one line for several cells. The editor then takes the block's
	// heading, and that is checked here: the heading is where it says it is.
	const md = ['# t', '', '## Numbers', '', '| a | b |', '| --- | --- |', '| 1 | 2 |', ''].join('\n')
	const b = parseDoc(md).blocks[0]!
	assert.equal(b.kind, 'table')
	assert.ok(b.nodes.every((n) => n.srcLine === undefined))
	assert.equal(b.srcTitle, 2)
	assert.equal(at(md, b.srcTitle), '## Numbers')
})
