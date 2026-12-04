import assert from 'node:assert/strict'
import { test } from 'node:test'
import { place } from '../src/menu.ts'

const anchor = (x: number, y: number, w = 24, h = 24) => ({ x, y, w, h })
const screen = { w: 1000, h: 800 }
const menu = { w: 180, h: 200 }

test('the menu stands under the anchor', () => {
	assert.deepEqual(place(anchor(100, 100), menu, screen), { x: 100, y: 128 })
})

test('at the bottom edge the menu flips upwards', () => {
	// Under the anchor two hundred pixels no longer fit, above it — they do.
	assert.deepEqual(place(anchor(100, 700), menu, screen), { x: 100, y: 496 })
})

test('at the right edge the menu hugs it rather than sticking out', () => {
	assert.equal(place(anchor(950, 100), menu, screen).x, 1000 - 180 - 8)
})

test('a menu wider than the screen hugs the left edge', () => {
	assert.equal(place(anchor(100, 100), { w: 1200, h: 100 }, screen).x, 8)
})

test('a menu taller than the screen does not go past the top edge', () => {
	// It fits neither below nor above — then at least the start must be visible.
	assert.equal(place(anchor(10, 300), { w: 100, h: 790 }, screen).y, 8)
})
