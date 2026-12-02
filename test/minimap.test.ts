import assert from 'node:assert/strict'
import { test } from 'node:test'
import { camFor, fit, fitsScreen, rectPath, toBox, union, viewRect } from '../src/minimap.ts'
import type { Camera, Rect } from '../src/types.ts'

const BOX = { w: 180, h: 120 }
const HOST = { w: 1200, h: 800 }
const r = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h })
const cam = (x: number, y: number, z: number): Camera => ({ x, y, z })

test('широкое содержимое вписано по ширине, по высоте остаётся поле', () => {
	const content = r(0, 0, 1000, 100)
	const b = toBox(content, fit(content, BOX))
	assert.equal(Math.round(b.w), 170) // 180 − два поля по 5
	assert.ok(b.h < BOX.h)
	// Середина содержимого совпала с серединой окошка.
	assert.equal(Math.round(b.y + b.h / 2), BOX.h / 2)
})

test('высокое содержимое вписано по высоте', () => {
	const content = r(0, 0, 100, 1000)
	const b = toBox(content, fit(content, BOX))
	assert.equal(Math.round(b.h), 110)
	assert.equal(Math.round(b.x + b.w / 2), BOX.w / 2)
})

test('содержимое не вылезает из окошка, где бы оно ни лежало в мире', () => {
	for (const content of [r(0, 0, 900, 700), r(-4000, 2500, 300, 1800), r(10, 10, 20, 20)]) {
		const b = toBox(content, fit(content, BOX))
		assert.ok(b.x >= -0.001 && b.y >= -0.001, `левый верх: ${JSON.stringify(b)}`)
		assert.ok(b.x + b.w <= BOX.w + 0.001 && b.y + b.h <= BOX.h + 0.001, `правый низ: ${JSON.stringify(b)}`)
	}
})

test('пустое содержимое не даёт NaN и бесконечностей', () => {
	const t = fit(r(100, 100, 0, 0), BOX)
	assert.ok(Number.isFinite(t.k) && t.k > 0)
	assert.ok(Number.isFinite(t.ox) && Number.isFinite(t.oy))
})

test('видимый кусок мира: камера в нуле и зум единица — это сам холст', () => {
	assert.deepEqual(viewRect(cam(0, 0, 1), HOST), { x: 0, y: 0, w: 1200, h: 800 })
})

test('зум вдвое уменьшает видимый кусок вдвое, панорама его сдвигает', () => {
	assert.deepEqual(viewRect(cam(0, 0, 2), HOST), { x: 0, y: 0, w: 600, h: 400 })
	// Холст уехал вправо на 200 — значит мир виден левее на 200/зум.
	assert.deepEqual(viewRect(cam(200, 0, 2), HOST), { x: -100, y: 0, w: 600, h: 400 })
})

test('клик по окошку ставит мировую точку в середину холста', () => {
	const content = r(-300, 120, 2400, 1600)
	const t = fit(content, BOX)
	const p = { x: 640, y: 900 }
	const b = toBox(r(p.x, p.y, 0, 0), t)
	const z = 0.75
	const c = camFor(b.x, b.y, t, HOST, z)
	// Прямой перевод мира в экран: точка обязана попасть в середину.
	assert.ok(Math.abs(p.x * z + c.x - HOST.w / 2) < 1e-6)
	assert.ok(Math.abs(p.y * z + c.y - HOST.h / 2) < 1e-6)
})

test('режим «авто»: миникарта нужна, только когда содержимое не влезло', () => {
	const small = r(0, 0, 800, 400)
	const big = r(0, 0, 8000, 400)
	assert.equal(fitsScreen(small, HOST, 1), true)
	assert.equal(fitsScreen(big, HOST, 1), false)
	// На отъезде камеры большое содержимое влезает — окошко прячется.
	assert.equal(fitsScreen(big, HOST, 0.1), true)
	// Запас: превышение на пять процентов ещё считается «влезло».
	assert.equal(fitsScreen(r(0, 0, 1260, 400), HOST, 1), true)
})

test('общий прямоугольник накрывает все переданные', () => {
	assert.equal(union([]), null)
	assert.deepEqual(union([r(10, 10, 20, 20), r(100, 50, 10, 10)]), { x: 10, y: 10, w: 100, h: 50 })
})

test('схема окошка: по прямоугольнику на узел, и ни один не тоньше пикселя', () => {
	const content = r(0, 0, 4000, 2000)
	const t = fit(content, BOX)
	const d = rectPath([r(0, 0, 100, 40), r(3900, 1960, 100, 40)], t)
	assert.equal(d.match(/M/g)?.length, 2)
	assert.ok(!/NaN|Infinity/.test(d), d)
	// Узел шириной 100 мировых пикселей при таком масштабе тоньше пикселя,
	// но в пути он обязан остаться видимым штрихом.
	for (const m of d.matchAll(/h(-?[\d.]+)v([\d.]+)/g)) {
		assert.ok(Number(m[1]) >= 1, `ширина: ${m[1]}`)
		assert.ok(Number(m[2]) >= 1, `высота: ${m[2]}`)
	}
})
