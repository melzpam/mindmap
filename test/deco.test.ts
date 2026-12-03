import assert from 'node:assert/strict'
import { test } from 'node:test'
import { shiftDeco } from '../src/layout/deco.ts'
import { smoothPath } from '../src/layout/edges.ts'
import type { Deco } from '../src/types.ts'

/*
 * Смещение украшений — то самое место, где раньше было два механизма: путь
 * ехал трансформом при отрисовке, все остальные — правкой координат. Поэтому
 * проверяется в первую очередь, что едут все и одинаково.
 */

test('украшения всех видов сдвигаются на место блока', () => {
	const deco: Deco[] = [
		{ kind: 'vline', x: 10, y1: 0, y2: 100 },
		{ kind: 'hline', y: 20, x1: 0, x2: 200 },
		{ kind: 'band', x: 0, y: 30, w: 200, h: 40 },
		{ kind: 'frame', x: 1, y: 2, w: 10, h: 20, label: '' },
		{ kind: 'text', x: 12, y: 24, text: 'Приход' },
		{ kind: 'dot', x: 5, y: 6, r: 4 },
		{ kind: 'path', pts: [{ x: 0, y: 0 }, { x: 50, y: 10 }] },
	]
	shiftDeco(deco, 300, 7)

	assert.deepEqual(deco[0], { kind: 'vline', x: 310, y1: 7, y2: 107 })
	assert.deepEqual(deco[1], { kind: 'hline', y: 27, x1: 300, x2: 500 })
	assert.deepEqual(deco[2], { kind: 'band', x: 300, y: 37, w: 200, h: 40 })
	assert.deepEqual(deco[3], { kind: 'frame', x: 301, y: 9, w: 10, h: 20, label: '' })
	assert.deepEqual(deco[4], { kind: 'text', x: 312, y: 31, text: 'Приход' })
	assert.deepEqual(deco[5], { kind: 'dot', x: 305, y: 13, r: 4 })
	// Главное: путь едет теми же числами, что и всё остальное.
	assert.deepEqual(deco[6], { kind: 'path', pts: [{ x: 300, y: 7 }, { x: 350, y: 17 }] })
})

test('размеры украшений от смещения не зависят', () => {
	// Иначе полоса секции Ганта растягивалась бы тем сильнее, чем ниже блок.
	const deco: Deco[] = [{ kind: 'band', x: 0, y: 0, w: 200, h: 40 }]
	shiftDeco(deco, 1000, 1000)
	shiftDeco(deco, -1000, -1000)
	assert.deepEqual(deco[0], { kind: 'band', x: 0, y: 0, w: 200, h: 40 })
})

test('пустой список украшений сдвигается без возражений', () => {
	const deco: Deco[] = []
	assert.doesNotThrow(() => shiftDeco(deco, 10, 10))
	assert.deepEqual(deco, [])
})

test('кривая проходит через каждую точку', () => {
	const d = smoothPath([
		{ x: 0, y: 50 },
		{ x: 100, y: 10 },
		{ x: 200, y: 50 },
	])
	// Начало — ровно первая точка, концы сегментов — следующие по порядку.
	assert.equal(d.startsWith('M0,50'), true, d)
	assert.equal(d.includes('100,10'), true, d)
	assert.equal(d.endsWith('200,50'), true, d)
	assert.equal((d.match(/C/g) ?? []).length, 2, 'два сегмента на три точки')
})

test('кривая не выгибается за соседние значения', () => {
	// «3, 5, 3» не должно подниматься выше пятёрки: настроение — тренд,
	// а не повод пририсовать максимум, которого в документе нет. Держится
	// это на том, что обе управляющие точки сегмента стоят на высоте своих
	// концов, — значит, кривая по вертикали монотонна внутри сегмента.
	const pts = [
		{ x: 0, y: 30 },
		{ x: 100, y: 10 },
		{ x: 200, y: 30 },
	]
	const d = smoothPath(pts)
	const at = (s: string) => {
		const [x, y] = s.split(',')
		return { x: Number(x), y: Number(y) }
	}
	const segs = d.split('C').slice(1)
	assert.equal(segs.length, pts.length - 1)
	segs.forEach((seg, i) => {
		const [c1, c2, end] = seg.trim().split(' ').map(at)
		const from = pts[i]!
		const to = pts[i + 1]!
		assert.equal(c1!.y, from.y, `сегмент ${i}: начало выходит по горизонтали`)
		assert.equal(c2!.y, to.y, `сегмент ${i}: конец приходит по горизонтали`)
		assert.equal(c1!.x, c2!.x, `сегмент ${i}: управляющие точки на одной вертикали`)
		assert.equal(c1!.x, (from.x + to.x) / 2, `сегмент ${i}: вертикаль посередине`)
		assert.deepEqual(end, to)
	})
	// Выборка по кривой: ни одна точка не выходит за полосу 10..30.
	const cubic = (a: number, b: number, c: number, e: number, t: number) =>
		(1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t ** 2 * c + t ** 3 * e
	for (let i = 0; i <= 20; i++) {
		const y = cubic(30, 30, 10, 10, i / 20)
		assert.ok(y >= 10 && y <= 30, `кривая ушла на ${y}`)
	}
})

test('кривой из одной точки и из ни одной хватает самих себя', () => {
	assert.equal(smoothPath([]), '')
	assert.equal(smoothPath([{ x: 5, y: 7 }]), 'M5,7')
})
