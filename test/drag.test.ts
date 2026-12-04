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
} from '../src/drag.ts'
import { TOUCH_SLOP } from '../src/gesture.ts'
import type { Cell } from '../src/types.ts'

const DAY = 86_400_000

test('порог: пока нажатие не ушло дальше, это ещё клик', () => {
	const from = { x: 100, y: 100 }
	assert.equal(past(from, { x: 102, y: 102 }, 5), false)
	assert.equal(past(from, { x: 105, y: 100 }, 5), true)
	// Сумма отклонений, а не расстояние: по диагонали порог берётся раньше.
	assert.equal(past(from, { x: 103, y: 103 }, 5), true)
	assert.equal(past(from, { x: 97, y: 97 }, 5), true)
	// Пальцу порог больше: он накрывает дюжину пикселей целиком.
	assert.equal(past(from, { x: 105, y: 100 }, 12), false)
})

test('у пальца на мелкой кнопке холста порог свой, шире обычного', () => {
	assert.equal(dragSlop(false), MOUSE_SLOP)
	assert.equal(dragSlop(true), TOUCH_SLOP)
	assert.equal(dragSlop(true, true), BUTTON_SLOP)
	// Мыши кнопка порога не меняет: по ней она не съезжает.
	assert.equal(dragSlop(false, true), MOUSE_SLOP)
	// Палец, уехавший на «плюсе» на пятнадцать пикселей, — это всё ещё
	// нажатие: оно добавит узел. На самом узле те же пятнадцать — уже перенос.
	const plus = { x: 400, y: 300 }
	const slid = { x: 415, y: 300 }
	assert.equal(past(plus, slid, dragSlop(true, true)), false)
	assert.equal(past(plus, slid, dragSlop(true)), true)
	// Сумма отклонений: по диагонали порог кнопки берётся на 13 + 13.
	assert.equal(past(plus, { x: 412, y: 312 }, dragSlop(true, true)), false)
	assert.equal(past(plus, { x: 413, y: 313 }, dragSlop(true, true)), true)
})

test('какой жест начинает нажатие на узле', () => {
	// Стикер двигается целым листом — он единственный, у кого место есть
	// в файле.
	assert.equal(grabKind({ kind: 'sticky' }), 'sticky')
	// У доски есть ячейки: карточка меняет ячейку, а не координату.
	assert.equal(grabKind({ kind: 'board' }), 'card')
	// Дорожки — это схема, но карточки в ней раскладывает доска.
	assert.equal(grabKind({ kind: 'flow', swimlane: true }), 'card')
	// У Ганта есть время: полоса едет по нему, за правый край — растягивается.
	assert.equal(grabKind({ kind: 'gantt' }), 'bar')
	assert.equal(grabKind({ kind: 'gantt', atRightEdge: true }), 'barResize')
	// У карты есть дерево: узел меняет родителя.
	assert.equal(grabKind({ kind: 'mindmap', hasParent: true }), 'reorder')
	// У схемы есть координаты: узел едет, куда положили.
	assert.equal(grabKind({ kind: 'flow' }), 'move')
})

test('что не тянут вовсе', () => {
	// Корень карты один на блок: менять ему нечего.
	assert.equal(grabKind({ kind: 'mindmap' }), null)
	// Порядок участников sequence, строки таблицы и код задаёт файл.
	assert.equal(grabKind({ kind: 'sequence' }), null)
	assert.equal(grabKind({ kind: 'table' }), null)
	assert.equal(grabKind({ kind: 'code' }), null)
})

test('правый край — только у Ганта, дорожки — важнее схемы', () => {
	// Иначе любой узел схемы, схваченный за правый край, начал бы растягиваться.
	assert.equal(grabKind({ kind: 'flow', atRightEdge: true }), 'move')
	assert.equal(grabKind({ kind: 'sticky', atRightEdge: true }), 'sticky')
	assert.equal(grabKind({ kind: 'flow', swimlane: true, atRightEdge: true }), 'card')
})

test('узел карты: трети по высоте решают, кем он станет', () => {
	const target = { y: 100, h: 40, hasParent: true }
	assert.equal(dropMode(target, 105), 'before')
	assert.equal(dropMode(target, 120), 'child')
	assert.equal(dropMode(target, 135), 'after')
	// Выше узла доля отрицательная, ниже — больше единицы: оба случая сами
	// попадают в «перед» и «после».
	assert.equal(dropMode(target, 40), 'before')
	assert.equal(dropMode(target, 400), 'after')
})

test('у корня соседа быть не может: любая зона — «ребёнком»', () => {
	const root = { y: 100, h: 40, hasParent: false }
	assert.equal(dropMode(root, 101), 'child')
	assert.equal(dropMode(root, 120), 'child')
	assert.equal(dropMode(root, 139), 'child')
})

test('узел нулевой высоты не делит ноль на ноль', () => {
	// Высота меньше пикселя считается пикселем, и ответ остаётся внятным:
	// без этого доля была бы NaN, а режим — ни одним из трёх.
	assert.equal(dropMode({ y: 100, h: 0, hasParent: true }, 100), 'before')
	assert.equal(dropMode({ y: 100, h: 0, hasParent: true }, 101), 'after')
})

const cells: Cell[] = [
	{ lane: 0, col: 0, x: 0, y: 0, w: 100, h: 50 },
	{ lane: 0, col: 1, x: 100, y: 0, w: 100, h: 50 },
	{ lane: 1, col: 0, x: 0, y: 50, w: 100, h: 50 },
]

test('ячейка доски под точкой', () => {
	assert.deepEqual(cellAt(cells, 50, 25), cells[0])
	assert.deepEqual(cellAt(cells, 150, 25), cells[1])
	assert.deepEqual(cellAt(cells, 50, 75), cells[2])
	// Мимо всех — «никуда»: карточка останется там, где была.
	assert.equal(cellAt(cells, 500, 500), null)
	assert.equal(cellAt([], 10, 10), null)
})

test('карточка встаёт туда, куда её отпустили по высоте', () => {
	// Считается по серединам соседей, иначе карточка вставала бы
	// на полкарточки выше, чем видно.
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

test('полоса Ганта ходит сутками, а не пикселями', () => {
	assert.equal(barDays(100, 160, 20), 3)
	// Полшага округляется к ближайшему дню: иначе полоса стояла бы между днями.
	assert.equal(barDays(100, 109, 20), 0)
	assert.equal(barDays(100, 112, 20), 1)
	assert.equal(barDays(100, 40, 20), -3)
	// Нерассчитанная шкала не должна давать бесконечность.
	assert.equal(barDays(100, 160, 0), 60)
})

test('короче суток полосы не бывает', () => {
	const start = 0
	assert.equal(barEnd(start, 5 * DAY, -2, DAY), 3 * DAY)
	// Полоса нулевой длины неотличима от вехи, а веха — это другое дело.
	assert.equal(barEnd(start, 5 * DAY, -5, DAY), DAY)
	assert.equal(barEnd(start, 5 * DAY, -50, DAY), DAY)
	assert.equal(barEnd(start, 5 * DAY, 2, DAY), 7 * DAY)
})

test('рамка выделения тянется в любую сторону', () => {
	assert.deepEqual(marquee({ x: 10, y: 10 }, { x: 60, y: 40 }), { x: 10, y: 10, w: 50, h: 30 })
	assert.deepEqual(marquee({ x: 60, y: 40 }, { x: 10, y: 10 }), { x: 10, y: 10, w: 50, h: 30 })
	assert.deepEqual(marquee({ x: 10, y: 40 }, { x: 60, y: 10 }), { x: 10, y: 10, w: 50, h: 30 })
	assert.deepEqual(marquee({ x: 10, y: 10 }, { x: 10, y: 10 }), { x: 10, y: 10, w: 0, h: 0 })
})
