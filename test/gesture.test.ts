import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DOUBLE_TAP_MS, LONG_PRESS_MS, near, pinchStep, TOUCH_SLOP, type Pt } from '../src/gesture.ts'

/**
 * Щипок — единственное место, где из событий считается арифметика, а не
 * вызывается готовое. Проверяется он здесь целиком: два пальца это просто
 * четыре числа до и четыре после, браузер для этого не нужен.
 */

const pair = (a: [number, number], b: [number, number]): [Pt, Pt] => [
	{ x: a[0], y: a[1] },
	{ x: b[0], y: b[1] },
]

test('щипок: пальцы разъехались вдвое — масштаб вдвое', () => {
	const s = pinchStep(pair([150, 300], [250, 300]), pair([100, 300], [300, 300]))
	assert.equal(s.zoom, 2)
	// Середина не двигалась, значит и панорамы нет.
	assert.equal(s.dx, 0)
	assert.equal(s.dy, 0)
})

test('щипок: пальцы сошлись вдвое — масштаб вдвое меньше', () => {
	const s = pinchStep(pair([100, 300], [300, 300]), pair([150, 300], [250, 300]))
	assert.equal(s.zoom, 0.5)
})

test('щипок: пальцы едут вместе — это панорама, масштаб не трогаем', () => {
	const s = pinchStep(pair([100, 100], [200, 100]), pair([130, 160], [230, 160]))
	assert.equal(s.zoom, 1)
	assert.equal(s.dx, 30)
	assert.equal(s.dy, 60)
})

test('щипок: масштабируем вокруг новой середины между пальцами', () => {
	const s = pinchStep(pair([0, 0], [100, 100]), pair([0, 0], [200, 200]))
	assert.equal(s.cx, 100)
	assert.equal(s.cy, 100)
})

test('щипок: сойдясь в точку, пальцы не дают бесконечный масштаб', () => {
	// Расстояние нулевое в любом из кадров — деление дало бы ∞ или 0.
	assert.equal(pinchStep(pair([10, 10], [10, 10]), pair([0, 0], [100, 0])).zoom, 1)
	assert.equal(pinchStep(pair([0, 0], [100, 0]), pair([10, 10], [10, 10])).zoom, 1)
})

test('щипок: панорама считается и тогда, когда масштаб отброшен', () => {
	// Пальцы слиплись, но жест продолжается: холст должен ехать за ними.
	const s = pinchStep(pair([10, 10], [10, 10]), pair([40, 10], [40, 10]))
	assert.equal(s.zoom, 1)
	assert.equal(s.dx, 30)
})

test('щипок: шаг считается от предыдущего кадра, а не от начала жеста', () => {
	// Два кадра подряд, каждый вдвое: если бы шаг считался от начала, второй
	// вернул бы 4 — и камера, уже увеличенная вдвое, прыгнула бы в восемь раз.
	const a = pair([150, 300], [250, 300])
	const b = pair([100, 300], [300, 300])
	const c = pair([0, 300], [400, 300])
	assert.equal(pinchStep(a, b).zoom, 2)
	assert.equal(pinchStep(b, c).zoom, 2)
})

test('порог: дрожь пальца внутри него, протяжка — снаружи', () => {
	const at = { x: 100, y: 100 }
	assert.ok(near(at, { x: 100 + TOUCH_SLOP, y: 100 - TOUCH_SLOP }, TOUCH_SLOP))
	assert.ok(!near(at, { x: 100 + TOUCH_SLOP + 1, y: 100 }, TOUCH_SLOP))
	assert.ok(!near(at, { x: 100, y: 100 - TOUCH_SLOP - 1 }, TOUCH_SLOP))
})

test('пороги: палец неточнее мыши, а долгое нажатие длиннее двойного тапа', () => {
	// Жесты различаются временем: если долгое нажатие окажется короче окна
	// двойного тапа, второй тап будет не успевать и всё станет долгим.
	assert.ok(TOUCH_SLOP > 5)
	assert.ok(LONG_PRESS_MS > DOUBLE_TAP_MS)
})
