import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BLOCKS, LIMIT, addKind, railSlots, type RailSel } from '../src/rail.ts'

const sel = (p: Partial<RailSel> = {}): RailSel => ({ kind: 'mindmap', hasParent: true, ...p })

const buttons = (s: RailSel | null) => railSlots(s).filter((x) => x !== '|')
/** The lower group: everything after the LAST separator — the connector has one of
 * its own between the blocks and the elements. */
const elements = (s: RailSel | null) => railSlots(s).slice(railSlots(s).lastIndexOf('|') + 1)
/** The blocks and the connector: what stands whatever is selected. */
const ALWAYS = [...BLOCKS.map((b) => `new:${b}`), '|', 'link-tool']

test('the block types and the connector stand, even when nothing is selected', () => {
	const s = railSlots(null)
	assert.deepEqual(s, ALWAYS)
	// A picture is a block type like the rest: it is added to the canvas, and the
	// button for it must not come and go with the selection.
	assert.ok(s.includes('new:image'))
	// No elements, and so no second separator: there is nothing to add inside.
	assert.equal(s.filter((x) => x === '|').length, 1)
})

test('the block types and the connector do not move with the selection', () => {
	// A type's button must stand in one place: it is aimed at without looking. The
	// connector too — it is the one thing here that needs no selection at all.
	for (const s of [sel(), sel({ kind: 'flow' }), sel({ kind: 'gantt' }), null]) {
		assert.deepEqual(railSlots(s).slice(0, ALWAYS.length), ALWAYS)
	}
})

test('a link is of neither group, so it stands between them', () => {
	// Not a type of block and not an element of the selected one: a link belongs to
	// two objects at once. A group of its own is the whole statement.
	const s = railSlots(sel())
	assert.equal(s[BLOCKS.length], '|')
	assert.equal(s[BLOCKS.length + 1], 'link-tool')
	assert.equal(s[BLOCKS.length + 2], '|')
	assert.ok(!elements(sel()).includes('link-tool'))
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
	assert.equal(addKind({ kind: 'cards' }), 'card')
})

test('a panel of cards adds a card, where a child had nowhere to go', () => {
	// The fall-through used to call it a child: the button stood on the rail and
	// did nothing, because a card has no level below it.
	assert.equal(addKind({ kind: 'cards' }), 'card')
	assert.deepEqual(elements(sel({ kind: 'cards' })), ['board-card'])
})

test('a board, a Gantt and a sequence have one element button each', () => {
	assert.deepEqual(elements(sel({ kind: 'board', board: 'kanban' })), ['board-card'])
	assert.deepEqual(elements(sel({ kind: 'gantt' })), ['gantt-task'])
	assert.deepEqual(elements(sel({ kind: 'sequence' })), ['seq-actor'])
})

test('under no selection does the rail outgrow the limit', () => {
	// A sweep of all the combinations: the rail is vertical, and an extra button
	// butts not into the window's edge but into the screen's bottom, out of sight.
	const kinds: RailSel['kind'][] = ['mindmap', 'flow', 'board', 'gantt', 'sequence', 'cards']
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
