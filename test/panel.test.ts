import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { LIMIT, panelSlots, type Sel } from '../src/panel.ts'

const sel = (p: Partial<Sel> = {}): Sel => ({
	kind: 'mindmap',
	count: 1,
	manual: false,
	coarse: false,
	...p,
})

const buttons = (s: Sel) => panelSlots(s).filter((x) => x !== '|')

test('a map has no shapes, but has the tick and the colour', () => {
	// A map node's shape is set by the tree, while the colour is the branch's colour:
	// it goes into the file as a marker by a list item and is inherited by the subtree.
	const s = panelSlots(sel())
	assert.ok(s.includes('check'))
	assert.ok(s.includes('fold:color'))
	assert.ok(!s.includes('fold:shape'))
})

test('a diagram has the shape and the colour, but no tick', () => {
	// The tick is `- [ ]` in a list, and a diagram has no list.
	const s = panelSlots(sel({ kind: 'flow' }))
	assert.ok(s.includes('fold:shape') && s.includes('fold:color'))
	assert.ok(!s.includes('check'))
})

test('alignment appears from two selected nodes', () => {
	assert.ok(!panelSlots(sel({ kind: 'flow', count: 1 })).includes('fold:arrange'))
	assert.ok(panelSlots(sel({ kind: 'flow', count: 2 })).includes('fold:arrange'))
})

test('no block has the branch fold on the panel', () => {
	// A minus beside a plus read as a pair with it — "add and remove" — while on a
	// folded node the mark became a second plus just like it. The folding is done by
	// the circle on the node itself: it also shows how many nodes are hidden.
	const kinds: Sel['kind'][] = ['mindmap', 'flow', 'board', 'gantt', 'sequence', 'table']
	for (const kind of kinds) assert.ok(!panelSlots(sel({ kind })).includes('collapse'))
	// By a word the fold stayed named — in the "…".
	assert.ok(panelSlots(sel()).includes('fold:extra'))
})

test('a Gantt has marks, a journey scores, and one does not hinder the other', () => {
	const g = panelSlots(sel({ kind: 'gantt' }))
	assert.ok(g.includes('tag:crit') && !g.includes('score:3'))
	const j = panelSlots(sel({ kind: 'board', board: 'journey' }))
	assert.ok(j.includes('score:3') && !j.includes('tag:crit'))
	const k = panelSlots(sel({ kind: 'board', board: 'kanban' }))
	assert.ok(!k.includes('score:3') && !k.includes('tag:crit'))
})

test('for a finger the styling goes into the fold, and editing takes its place', () => {
	const s = panelSlots(sel({ coarse: true }))
	assert.ok(s.includes('edit') && s.includes('fold:text'))
	assert.ok(!s.includes('bold') && !s.includes('italic'))
})

test('a sheet has the size by steps, the duplicate in view, nothing of a node', () => {
	const s = panelSlots(sel({ kind: 'sticky' }))
	// The size is three slots in a row: smaller, current, larger.
	assert.deepEqual(
		s.filter((x) => x.startsWith('size')),
		['size-', 'size', 'size+']
	)
	// The duplicate for a sheet is on the panel, not in the "…": it has no "…" fold.
	assert.ok(s.includes('dup') && !s.includes('fold:extra'))
	// The width stayed, the paper colour stayed, while the styling, the ticks and the
	// shapes are properties of a node, which a sheet of paper does not have.
	assert.ok(s.includes('narrower') && s.includes('wider') && s.includes('fold:color'))
	for (const no of ['bold', 'italic', 'check', 'fold:shape', 'add', 'link']) {
		assert.ok(!s.includes(no), no)
	}
})

test('no composition is longer than the limit', () => {
	// The main rule: a thirteenth slot is a reason to fold a group rather than to
	// widen the panel. Checked by a sweep rather than by eye.
	const kinds: Sel['kind'][] = ['mindmap', 'flow', 'board', 'gantt', 'sequence', 'table', 'code', 'sticky']
	const boards: Sel['board'][] = [undefined, 'kanban', 'swimlane', 'journey']
	let worst = 0
	for (const kind of kinds) {
		for (const board of boards) {
			for (const count of [1, 2, 5]) {
				for (const manual of [false, true]) {
					for (const coarse of [false, true]) {
						const n = buttons({ kind, board, count, manual, coarse }).length
						worst = Math.max(worst, n)
					}
				}
			}
		}
	}
	assert.ok(worst <= LIMIT, `the longest panel is ${worst} slots against a limit of ${LIMIT}`)
})

test('every slot has something to be drawn with', () => {
	// This is how a loss was found: the composition gave `dup`, while in `app.ts`
	// there was no branch for it, and the panel drew emptiness in its place — the
	// composition was checked, the drawing was not, and they met only on the canvas.
	// Here they meet in a test: the slots' names are data, while `app.ts` is read as
	// text, because it draws into a DOM the test does not have.
	const src = readFileSync(new URL('../src/app.ts', import.meta.url), 'utf8')
	const kinds: Sel['kind'][] = ['mindmap', 'flow', 'board', 'gantt', 'sequence', 'table', 'code', 'sticky']
	const boards: Sel['board'][] = [undefined, 'kanban', 'swimlane', 'journey']
	const ids = new Set<string>()
	for (const kind of kinds) {
		for (const board of boards) {
			for (const count of [1, 3]) {
				for (const coarse of [false, true]) {
					for (const id of panelSlots({ kind, board, count, manual: false, coarse })) ids.add(id)
				}
			}
		}
	}
	// The separator draws itself, the slot groups go by prefix, the rest are
	// obliged to have a branch of their own.
	for (const id of ids) {
		if (id === '|' || /^(tag|score|fold):/.test(id)) continue
		assert.ok(src.includes(`case '${id}':`), `slot ${id} has nothing to draw it with`)
	}
	// And the check itself must check something: notably more than zero slots.
	assert.ok(ids.size > 15, String(ids.size))
})
