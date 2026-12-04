import assert from 'node:assert/strict'
import { test } from 'node:test'
import { History } from '../src/history.ts'
import { parseDoc } from '../src/md.ts'

/**
 * The steps back are shown as a list, and a step has no label of its own: what
 * the row says is counted from two neighbouring snapshots. So what is tested is
 * exactly that — the reading of a step, not the undo itself.
 */

test('a step is named by the line it changed, without the markup', () => {
	const h = new History()
	const doc = parseDoc('# Plan\n\n- Risks\n')
	h.push(doc)
	const next = parseDoc('# Plan\n\n- Risks and the dates\n')

	const steps = h.steps(next)
	assert.equal(steps.length, 1)
	assert.equal(steps[0]!.back, 1)
	// The bullet is taken off: a row of a menu is read, not parsed.
	assert.equal(steps[0]!.line, 'Risks and the dates')
})

test('the newest step comes first, and `back` is the number of undos to it', () => {
	const h = new History()
	h.push(parseDoc('# Plan\n\n- One\n'))
	h.push(parseDoc('# Plan\n\n- Two\n'))
	h.push(parseDoc('# Plan\n\n- Three\n'))

	const steps = h.steps(parseDoc('# Plan\n\n- Four\n'))
	assert.deepEqual(
		steps.map((s) => [s.back, s.line]),
		[
			[1, 'Four'],
			[2, 'Three'],
			[3, 'Two'],
		]
	)
})

test('a marker alone is not a name: the count of lines is', () => {
	const h = new History()
	h.push(parseDoc('# Plan\n'))
	// A sheet put down and not yet typed into: everything new in the file is the
	// marker and the empty body, and neither says anything to a person.
	const next = parseDoc('# Plan\n\n> <!-- mm: kind=sticky at=0,0 w=240 -->\n>\n')

	assert.match(h.steps(next)[0]!.line, /lines more$/)
})

test('a long line is cut, and the cut is visible', () => {
	const h = new History()
	h.push(parseDoc('# Plan\n'))
	const long = 'a'.repeat(80)
	const line = h.steps(parseDoc(`# Plan\n\n- ${long}\n`))[0]!.line

	assert.equal(line.length, 44)
	assert.ok(line.endsWith('…'))
})

test('there is nothing to show before the first edit', () => {
	const h = new History()
	assert.deepEqual(h.steps(parseDoc('# Plan\n')), [])
})

test('the list is no longer than it was asked for', () => {
	const h = new History()
	for (let i = 0; i < 20; i++) h.push(parseDoc(`# Plan\n\n- ${i}\n`))
	assert.equal(h.steps(parseDoc('# Plan\n\n- end\n')).length, 8)
	assert.equal(h.steps(parseDoc('# Plan\n\n- end\n'), 3).length, 3)
})
