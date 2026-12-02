import assert from 'node:assert/strict'
import { test } from 'node:test'
import { place } from '../src/menu.ts'

const anchor = (x: number, y: number, w = 24, h = 24) => ({ x, y, w, h })
const screen = { w: 1000, h: 800 }
const menu = { w: 180, h: 200 }

test('меню встаёт под якорем', () => {
	assert.deepEqual(place(anchor(100, 100), menu, screen), { x: 100, y: 128 })
})

test('у нижнего края меню откидывается вверх', () => {
	// Под якорем двести пикселей уже не помещаются, над ним — помещаются.
	assert.deepEqual(place(anchor(100, 700), menu, screen), { x: 100, y: 496 })
})

test('у правого края меню прижимается к нему, а не вылезает', () => {
	assert.equal(place(anchor(950, 100), menu, screen).x, 1000 - 180 - 8)
})

test('меню шире экрана прижимается к левому краю', () => {
	assert.equal(place(anchor(100, 100), { w: 1200, h: 100 }, screen).x, 8)
})

test('меню выше экрана не уезжает за верхний край', () => {
	// Ни снизу, ни сверху не помещается — тогда хотя бы начало должно быть видно.
	assert.equal(place(anchor(10, 300), { w: 100, h: 790 }, screen).y, 8)
})
