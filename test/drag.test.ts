import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
	barDays,
	barEnd,
	BUTTON_SLOP,
	cardSlot,
	cellAt,
	dragSlop,
	dropMode,
	grabKind,
	marquee,
	MOUSE_SLOP,
	past,
	treeModeBySide,
} from '../src/drag.ts'
import { TOUCH_SLOP } from '../src/gesture.ts'
import type { Cell } from '../src/types.ts'

const DAY = 86_400_000

test('the threshold: until the press has gone further, this is still a click', () => {
	const from = { x: 100, y: 100 }
	assert.equal(past(from, { x: 102, y: 102 }, 5), false)
	assert.equal(past(from, { x: 105, y: 100 }, 5), true)
	// The sum of the deviations rather than the distance: diagonally it comes sooner.
	assert.equal(past(from, { x: 103, y: 103 }, 5), true)
	assert.equal(past(from, { x: 97, y: 97 }, 5), true)
	// For a finger the threshold is larger: it covers a dozen pixels entirely.
	assert.equal(past(from, { x: 105, y: 100 }, 12), false)
})

test('a finger on a small canvas button has its own, wider threshold', () => {
	assert.equal(dragSlop(false), MOUSE_SLOP)
	assert.equal(dragSlop(true), TOUCH_SLOP)
	assert.equal(dragSlop(true, true), BUTTON_SLOP)
	// For a mouse the button changes no threshold: it does not slide on one.
	assert.equal(dragSlop(false, true), MOUSE_SLOP)
	// A finger that moved fifteen pixels on the "plus" is still a press: it will
	// add a node. On the node itself the same fifteen are already a drag.
	const plus = { x: 400, y: 300 }
	const slid = { x: 415, y: 300 }
	assert.equal(past(plus, slid, dragSlop(true, true)), false)
	assert.equal(past(plus, slid, dragSlop(true)), true)
	// The sum of the deviations: diagonally the button's threshold comes at 13 + 13.
	assert.equal(past(plus, { x: 412, y: 312 }, dragSlop(true, true)), false)
	assert.equal(past(plus, { x: 413, y: 313 }, dragSlop(true, true)), true)
})

test('which gesture a press on a node starts', () => {
	// A sticky moves as a whole sheet: the gesture changes the block's place.
	assert.equal(grabKind({ kind: 'sticky' }), 'block')
	// A board has cells: a card changes the cell rather than the coordinate.
	assert.equal(grabKind({ kind: 'board' }), 'card')
	// Lanes are a diagram, but the cards in them are laid out by the board.
	assert.equal(grabKind({ kind: 'flow', swimlane: true }), 'card')
	// A Gantt has time: a bar travels along it, by the right edge it stretches.
	assert.equal(grabKind({ kind: 'gantt' }), 'bar')
	assert.equal(grabKind({ kind: 'gantt', atRightEdge: true }), 'barResize')
	// A map has a tree: a node changes its parent.
	assert.equal(grabKind({ kind: 'mindmap', hasParent: true }), 'reorder')
	// A diagram has coordinates: a node travels where it was put.
	assert.equal(grabKind({ kind: 'flow' }), 'move')
})

test("a map's root moves the map, because it is the map", () => {
	// Inside the tree the root has nothing to change — no parent to leave and no
	// sisters to stand between — but the block it stands for has a place on the
	// canvas, and that is what the press takes hold of.
	assert.equal(grabKind({ kind: 'mindmap' }), 'block')
	assert.equal(grabKind({ kind: 'mindmap', hasParent: false }), 'block')
	// A node below the root is still re-parented: one gesture does not eat the other.
	assert.equal(grabKind({ kind: 'mindmap', hasParent: true }), 'reorder')
})

test('what is not dragged at all', () => {
	// The order of sequence participants, a table's rows and code are set by the file.
	assert.equal(grabKind({ kind: 'sequence' }), null)
	assert.equal(grabKind({ kind: 'table' }), null)
	assert.equal(grabKind({ kind: 'code' }), null)
})

test('the right edge belongs to the Gantt only, and lanes beat a diagram', () => {
	// Otherwise any diagram node grabbed by the right edge would start stretching.
	assert.equal(grabKind({ kind: 'flow', atRightEdge: true }), 'move')
	assert.equal(grabKind({ kind: 'sticky', atRightEdge: true }), 'block')
	assert.equal(grabKind({ kind: 'flow', swimlane: true, atRightEdge: true }), 'card')
})

test('a map node: the thirds by height decide what it will become', () => {
	const target = { y: 100, h: 40, hasParent: true }
	assert.equal(dropMode(target, 105), 'before')
	assert.equal(dropMode(target, 120), 'child')
	assert.equal(dropMode(target, 135), 'after')
	// Above the node the share is negative, below it more than one: both cases fall
	// into "before" and "after" by themselves.
	assert.equal(dropMode(target, 40), 'before')
	assert.equal(dropMode(target, 400), 'after')
})

test('a root cannot have a sibling: any zone means "as a child"', () => {
	const root = { y: 100, h: 40, hasParent: false }
	assert.equal(dropMode(root, 101), 'child')
	assert.equal(dropMode(root, 120), 'child')
	assert.equal(dropMode(root, 139), 'child')
})

test('a node of zero height does not divide nought by nought', () => {
	// A height of less than a pixel counts as a pixel, and the answer stays sensible:
	// without this the share would be NaN, and the mode none of the three.
	assert.equal(dropMode({ y: 100, h: 0, hasParent: true }, 100), 'before')
	assert.equal(dropMode({ y: 100, h: 0, hasParent: true }, 101), 'after')
})

const cells: Cell[] = [
	{ lane: 0, col: 0, x: 0, y: 0, w: 100, h: 50 },
	{ lane: 0, col: 1, x: 100, y: 0, w: 100, h: 50 },
	{ lane: 1, col: 0, x: 0, y: 50, w: 100, h: 50 },
]

test('the board cell under the point', () => {
	assert.deepEqual(cellAt(cells, 50, 25), cells[0])
	assert.deepEqual(cellAt(cells, 150, 25), cells[1])
	assert.deepEqual(cellAt(cells, 50, 75), cells[2])
	// Past them all — "nowhere": the card will stay where it was.
	assert.equal(cellAt(cells, 500, 500), null)
	assert.equal(cellAt([], 10, 10), null)
})

test('a card stands where it was let go by height', () => {
	// Counted by the neighbours' middles, otherwise a card would stand
	// half a card higher than it is seen.
	const peers = [
		{ y: 0, h: 20 },
		{ y: 30, h: 20 },
		{ y: 60, h: 20 },
	]
	assert.equal(cardSlot(peers, 5), 0)
	assert.equal(cardSlot(peers, 25), 1)
	assert.equal(cardSlot(peers, 45), 2)
	assert.equal(cardSlot(peers, 100), 3)
	assert.equal(cardSlot([], 50), 0)
})

test('a Gantt bar walks by days rather than pixels', () => {
	assert.equal(barDays(100, 160, 20), 3)
	// Half a step rounds to the nearest day: or a bar would stand between days.
	assert.equal(barDays(100, 109, 20), 0)
	assert.equal(barDays(100, 112, 20), 1)
	assert.equal(barDays(100, 40, 20), -3)
	// An uncomputed scale must not give infinity.
	assert.equal(barDays(100, 160, 0), 60)
})

test('shorter than a day a bar is not', () => {
	const start = 0
	assert.equal(barEnd(start, 5 * DAY, -2, DAY), 3 * DAY)
	// A bar of zero length is indistinguishable from a milestone, and that is another matter.
	assert.equal(barEnd(start, 5 * DAY, -5, DAY), DAY)
	assert.equal(barEnd(start, 5 * DAY, -50, DAY), DAY)
	assert.equal(barEnd(start, 5 * DAY, 2, DAY), 7 * DAY)
})

test('the selection frame drags in any direction', () => {
	assert.deepEqual(marquee({ x: 10, y: 10 }, { x: 60, y: 40 }), { x: 10, y: 10, w: 50, h: 30 })
	assert.deepEqual(marquee({ x: 60, y: 40 }, { x: 10, y: 10 }), { x: 10, y: 10, w: 50, h: 30 })
	assert.deepEqual(marquee({ x: 10, y: 40 }, { x: 60, y: 10 }), { x: 10, y: 10, w: 50, h: 30 })
	assert.deepEqual(marquee({ x: 10, y: 10 }, { x: 10, y: 10 }), { x: 10, y: 10, w: 0, h: 0 })
})

test("a map's plus means a child on one side and a node above on the other", () => {
	// A branch growing to the right has its parent on the left, so the left point is
	// the one that wedges a node in and the right one makes a child.
	const right = { side: 1, hasParent: true }
	assert.equal(treeModeBySide('l', right, false), 'before')
	assert.equal(treeModeBySide('r', right, false), 'child')
	// The left half of a two-sided tree is the mirror of it: there the parent is on
	// the right.
	const left = { side: -1, hasParent: true }
	assert.equal(treeModeBySide('r', left, false), 'before')
	assert.equal(treeModeBySide('l', left, false), 'child')
	// A vertical tree is the same thing turned: the parent is above a node that
	// grows downwards.
	assert.equal(treeModeBySide('t', right, true), 'before')
	assert.equal(treeModeBySide('b', right, true), 'child')
	assert.equal(treeModeBySide('b', left, true), 'before')
	// The root has nothing above it: both of its points keep meaning a child.
	const root = { side: 1, hasParent: false }
	assert.equal(treeModeBySide('l', root, false), 'child')
	assert.equal(treeModeBySide('r', root, false), 'child')
})
