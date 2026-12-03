import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BLOCKS, LIMIT, addKind, railSlots, type RailSel } from '../src/rail.ts'

const sel = (p: Partial<RailSel> = {}): RailSel => ({ kind: 'mindmap', hasParent: true, ...p })

const buttons = (s: RailSel | null) => railSlots(s).filter((x) => x !== '|')
/** Нижняя группа: всё после разделителя. */
const elements = (s: RailSel | null) => railSlots(s).slice(railSlots(s).indexOf('|') + 1)

test('типы блоков стоят всегда, даже когда ничего не выделено', () => {
	const s = railSlots(null)
	assert.deepEqual(s, BLOCKS.map((b) => `new:${b}`))
	// Ни разделителя, ни элементов: добавлять внутрь нечего.
	assert.ok(!s.includes('|'))
})

test('типы блоков не двигаются от выделения', () => {
	// Кнопка типа обязана стоять на одном месте: в неё целятся не глядя.
	const head = BLOCKS.map((b) => `new:${b}`)
	for (const s of [sel(), sel({ kind: 'flow' }), sel({ kind: 'gantt' }), null]) {
		assert.deepEqual(railSlots(s).slice(0, head.length), head)
	}
})

test('у карты на виду ребёнок, остальное в свёртке', () => {
	// Сосед и родитель ушли под свёртку, когда типов блока стало десять:
	// у обоих есть клавиша, а предел рельса — не предмет переговоров.
	assert.deepEqual(elements(sel()), ['add-child', 'add-more'])
})

test('у корня карты есть только ребёнок', () => {
	// Соседа корню не из чего сделать, и уровня над ним нет: он один в блоке.
	assert.deepEqual(elements(sel({ hasParent: false })), ['add-child'])
})

test('у схемы шаг и ветка, и никакого родителя', () => {
	const e = elements(sel({ kind: 'flow' }))
	assert.deepEqual(e, ['flow-next', 'flow-branch'])
	assert.ok(!e.includes('add-parent'))
})

test('дорожки добавляют карточку, хоть и записаны схемой', () => {
	// board: 'swimlane' стоит на блоке kind: 'flow' — это тот самый случай,
	// на котором ошибается проверка по одному лишь kind.
	assert.deepEqual(elements(sel({ kind: 'flow', board: 'swimlane' })), ['board-card'])
	assert.equal(addKind({ kind: 'flow', board: 'swimlane' }), 'card')
})

test('каждый род блока добавляет своё', () => {
	assert.equal(addKind({ kind: 'mindmap' }), 'child')
	assert.equal(addKind({ kind: 'flow' }), 'step')
	assert.equal(addKind({ kind: 'board' }), 'card')
	assert.equal(addKind({ kind: 'board', board: 'journey' }), 'card')
	assert.equal(addKind({ kind: 'gantt' }), 'task')
	assert.equal(addKind({ kind: 'sequence' }), 'actor')
})

test('у доски, Ганта и sequence ровно по одной кнопке элемента', () => {
	assert.deepEqual(elements(sel({ kind: 'board', board: 'kanban' })), ['board-card'])
	assert.deepEqual(elements(sel({ kind: 'gantt' })), ['gantt-task'])
	assert.deepEqual(elements(sel({ kind: 'sequence' })), ['seq-actor'])
})

test('ни при каком выделении рельс не перерастает предел', () => {
	// Перебор всех сочетаний: рельс вертикальный, и лишняя кнопка упирается
	// не в край окна, а в нижний край экрана, где её уже не видно.
	const kinds: RailSel['kind'][] = ['mindmap', 'flow', 'board', 'gantt', 'sequence']
	const boards: RailSel['board'][] = [undefined, 'kanban', 'swimlane', 'journey', 'story']
	for (const kind of kinds) {
		for (const board of boards) {
			for (const hasParent of [true, false]) {
				const s = { kind, board, hasParent }
				const b = buttons(s)
				assert.ok(b.length <= LIMIT, `${kind}/${board}/${hasParent}: ${b.length} кнопок`)
				assert.equal(new Set(b).size, b.length, `${kind}/${board}: кнопка повторяется`)
			}
		}
	}
})
