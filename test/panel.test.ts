import assert from 'node:assert/strict'
import { test } from 'node:test'
import { extraItems, LIMIT, panelSlots, type Sel } from '../src/panel.ts'

const sel = (p: Partial<Sel> = {}): Sel => ({
	kind: 'mindmap',
	count: 1,
	manual: false,
	children: false,
	coarse: false,
	...p,
})

const buttons = (s: Sel) => panelSlots(s).filter((x) => x !== '|')

test('у карты нет форм и цвета, зато есть галочка', () => {
	const s = panelSlots(sel())
	assert.ok(s.includes('check'))
	assert.ok(!s.some((x) => x === 'fold:shape' || x === 'fold:color'))
})

test('у схемы есть форма и цвет, но нет галочки', () => {
	// Галочка — это `- [ ]` в списке, а у схемы списка нет.
	const s = panelSlots(sel({ kind: 'flow' }))
	assert.ok(s.includes('fold:shape') && s.includes('fold:color'))
	assert.ok(!s.includes('check'))
})

test('выравнивание появляется от двух выделенных узлов', () => {
	assert.ok(!panelSlots(sel({ kind: 'flow', count: 1 })).includes('fold:arrange'))
	assert.ok(panelSlots(sel({ kind: 'flow', count: 2 })).includes('fold:arrange'))
})

test('свернуть предлагают только там, где есть что сворачивать', () => {
	assert.ok(!panelSlots(sel({ children: false })).includes('collapse'))
	assert.ok(panelSlots(sel({ children: true })).includes('collapse'))
	// В схеме дерева нет, и сворачивать нечего даже при связях.
	assert.ok(!panelSlots(sel({ kind: 'flow', children: true })).includes('collapse'))
})

test('у Ганта отметки, у journey оценки, и одно другому не мешает', () => {
	const g = panelSlots(sel({ kind: 'gantt' }))
	assert.ok(g.includes('tag:crit') && !g.includes('score:3'))
	const j = panelSlots(sel({ kind: 'board', board: 'journey' }))
	assert.ok(j.includes('score:3') && !j.includes('tag:crit'))
	const k = panelSlots(sel({ kind: 'board', board: 'kanban' }))
	assert.ok(!k.includes('score:3') && !k.includes('tag:crit'))
})

test('пальцу начертание уезжает в свёртку, а на его место встаёт правка', () => {
	const s = panelSlots(sel({ coarse: true }))
	assert.ok(s.includes('edit') && s.includes('fold:text'))
	assert.ok(!s.includes('bold') && !s.includes('italic'))
})

test('ни одна раскладка не длиннее предела', () => {
	// Главное правило: тринадцатый слот — повод свернуть группу, а не
	// расширить панель. Проверяется перебором, а не глазами.
	const kinds: Sel['kind'][] = ['mindmap', 'flow', 'board', 'gantt', 'sequence']
	const boards: Sel['board'][] = [undefined, 'kanban', 'swimlane', 'journey']
	let worst = 0
	for (const kind of kinds) {
		for (const board of boards) {
			for (const count of [1, 2, 5]) {
				for (const manual of [false, true]) {
					for (const children of [false, true]) {
						for (const coarse of [false, true]) {
							const n = buttons({ kind, board, count, manual, children, coarse }).length
							worst = Math.max(worst, n)
						}
					}
				}
			}
		}
	}
	assert.ok(worst <= LIMIT, `самая длинная панель — ${worst} слотов при пределе ${LIMIT}`)
})

test('в «…» всегда есть дублирование, а раскладка — только у ручной схемы', () => {
	assert.deepEqual(extraItems(sel()), ['dup'])
	assert.deepEqual(extraItems(sel({ kind: 'flow' })), ['dup', 'dir'])
	assert.deepEqual(extraItems(sel({ kind: 'flow', manual: true })), ['dup', 'auto', 'dir'])
})
