import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
	DOUBLE_TAP_MS,
	LONG_PRESS_MS,
	near,
	pinchStep,
	TOUCH_SLOP,
	wheelStep,
	type Pt,
	type WheelLike,
} from '../src/gesture.ts'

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

/**
 * Колесо. Четыре правила, и каждое — ответ на поломку, которую видно только
 * на чужом железе: мышь вместо тачпада, Firefox вместо Chrome, Windows
 * вместо macOS. Проверять их можно единственным способом — числами.
 */

const wheel = (p: Partial<WheelLike>): WheelLike => ({
	deltaX: 0,
	deltaY: 0,
	deltaMode: 0,
	ctrlKey: false,
	altKey: false,
	metaKey: false,
	shiftKey: false,
	...p,
})

test('колесо: обычная прокрутка — панорама в обратную сторону', () => {
	const s = wheelStep(wheel({ deltaX: 30, deltaY: 50 }))
	assert.deepEqual(s, { dx: -30, dy: -50, zoom: 0 })
})

test('колесо: Ctrl, Alt и Cmd — это масштаб, и панорамы при нём нет', () => {
	for (const mod of ['ctrlKey', 'altKey', 'metaKey'] as const) {
		const s = wheelStep(wheel({ deltaY: 5, deltaX: 7, [mod]: true }))
		assert.equal(s.zoom, -0.05, mod)
		assert.equal(s.dx, 0, mod)
		assert.equal(s.dy, 0, mod)
	}
})

test('колесо: шаг масштаба ограничен — щелчок мыши не отдаляет в разы', () => {
	// Тачпад шлёт единицы и проходит как есть, мышь шлёт сотню за щелчок.
	assert.equal(wheelStep(wheel({ deltaY: 4, ctrlKey: true })).zoom, -0.04)
	const мышь = wheelStep(wheel({ deltaY: 100, ctrlKey: true }))
	assert.equal(мышь.zoom, -0.1)
	// Без предела множитель был бы 0.37 — холст прыгал бы в 2,7 раза.
	assert.ok(Math.exp(мышь.zoom) > 0.9)
	assert.equal(wheelStep(wheel({ deltaY: -100, ctrlKey: true })).zoom, 0.1)
})

test('колесо: строки и страницы приводятся к пикселям', () => {
	// Firefox для мыши шлёт строки: три строки за щелчок, а не сотню пикселей.
	const строки = wheelStep(wheel({ deltaY: 3, deltaMode: 1 }))
	assert.equal(строки.dy, -120)
	const страницы = wheelStep(wheel({ deltaY: 1, deltaMode: 2 }))
	assert.equal(страницы.dy, -800)
})

test('колесо: нечисло в дельте не доходит до камеры', () => {
	// Браузерное событие такого не принесёт — его `deltaY` объявлен `double`,
	// и NaN отвергает сам конструктор. Это договор функции с нашим же кодом:
	// зажим масштаба от NaN не спасает, `min` и `max` пропускают его насквозь.
	for (const плохое of [NaN, Infinity, -Infinity]) {
		const пан = wheelStep(wheel({ deltaX: плохое, deltaY: плохое }))
		assert.ok(Number.isFinite(пан.dx) && Number.isFinite(пан.dy))
		const зум = wheelStep(wheel({ deltaY: плохое, ctrlKey: true }))
		assert.ok(Number.isFinite(зум.zoom))
		assert.ok(Number.isFinite(Math.exp(зум.zoom)))
	}
})

test('колесо: Shift переводит прокрутку вбок, но только если её нет', () => {
	// Windows и Linux шлют вертикаль — переводим мы.
	assert.deepEqual(wheelStep(wheel({ deltaY: 60, shiftKey: true })), { dx: -60, dy: 0, zoom: 0 })
	// macOS перевела сама, и пришла горизонталь — второй раз не трогаем.
	const мак = wheelStep(wheel({ deltaX: 60, deltaY: 0, shiftKey: true }))
	assert.deepEqual(мак, { dx: -60, dy: 0, zoom: 0 })
})

test('колесо: Ctrl сильнее Shift — это всё ещё масштаб', () => {
	const s = wheelStep(wheel({ deltaY: 5, shiftKey: true, ctrlKey: true }))
	assert.equal(s.zoom, -0.05)
	assert.equal(s.dx, 0)
})
