import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BLOCKS, LIMIT, addKind, railSlots, type RailSel } from '../src/rail.ts'

const sel = (p: Partial<RailSel> = {}): RailSel => ({ kind: 'mindmap', hasParent: true, ...p })

const buttons = (s: RailSel | null) => railSlots(s).filter((x) => x !== '|')
/** The lower group: everything after the separator. */
const elements = (s: RailSel | null) => railSlots(s).slice(railSlots(s).indexOf('|') + 1)

test('the block types always stand, even when nothing is selected', () => {
	const s = railSlots(null)
	assert.deepEqual(s, BLOCKS.map((b) => `new:${b}`))
	// Neither a separator nor elements: there is nothing to add inside.
	assert.ok(!s.includes('|'))
})

test('the block types do not move with the selection', () => {
	// A type's button must stand in one place: it is aimed at without looking.
	const head = BLOCKS.map((b) => `new:${b}`)
	for (const s of [sel(), sel({ kind: 'flow' }), sel({ kind: 'gantt' }), null]) {
		assert.deepEqual(railSlots(s).slice(0, head.length), head)
	}
})

test('a map has the child in view, the rest in the fold', () => {
	// The sibling and the parent went under the fold when there came to be ten block
	// types: both have a key, and the rail's limit is not for negotiation.
	assert.deepEqual(elements(sel()), ['add-child', 'add-more'])
})

test('the root of a map has only the child', () => {
	// There is nothing to make a sibling from for a root, and no level above it.
	assert.deepEqual(elements(sel({ hasParent: false })), ['add-child'])
})

test('a diagram has the step and the branch, and no parent at all', () => {
	const e = elements(sel({ kind: 'flow' }))
	assert.deepEqual(e, ['flow-next', 'flow-branch'])
	assert.ok(!e.includes('add-parent'))
})

test('lanes add a card, though they are written as a diagram', () => {
	// board: 'swimlane' stands on a block of kind: 'flow' — that is the very case
	// a check by kind alone gets wrong.
	assert.deepEqual(elements(sel({ kind: 'flow', board: 'swimlane' })), ['board-card'])
	assert.equal(addKind({ kind: 'flow', board: 'swimlane' }), 'card')
})

test('every kind of block adds its own', () => {
	assert.equal(addKind({ kind: 'mindmap' }), 'child')
	assert.equal(addKind({ kind: 'flow' }), 'step')
	assert.equal(addKind({ kind: 'board' }), 'card')
	assert.equal(addKind({ kind: 'board', board: 'journey' }), 'card')
	assert.equal(addKind({ kind: 'gantt' }), 'task')
	assert.equal(addKind({ kind: 'sequence' }), 'actor')
})

test('a board, a Gantt and a sequence have one element button each', () => {
	assert.deepEqual(elements(sel({ kind: 'board', board: 'kanban' })), ['board-card'])
	assert.deepEqual(elements(sel({ kind: 'gantt' })), ['gantt-task'])
	assert.deepEqual(elements(sel({ kind: 'sequence' })), ['seq-actor'])
})

test('under no selection does the rail outgrow the limit', () => {
	// A sweep of all the combinations: the rail is vertical, and an extra button
	// butts not into the window's edge but into the screen's bottom, out of sight.
	const kinds: RailSel['kind'][] = ['mindmap', 'flow', 'board', 'gantt', 'sequence']
	const boards: RailSel['board'][] = [undefined, 'kanban', 'swimlane', 'journey', 'story']
	for (const kind of kinds) {
		for (const board of boards) {
			for (const hasParent of [true, false]) {
				const s = { kind, board, hasParent }
				const b = buttons(s)
				assert.ok(b.length <= LIMIT, `${kind}/${board}/${hasParent}: ${b.length} buttons`)
				assert.equal(new Set(b).size, b.length, `${kind}/${board}: a button repeats`)
			}
		}
	}
})
