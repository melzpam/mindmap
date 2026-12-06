import assert from 'node:assert/strict'
import { test } from 'node:test'
import { camFor, fit, fitsScreen, keepSeen, outOfSight, rectPath, toBox, viewRect } from '../src/minimap.ts'
import type { Camera, Rect } from '../src/types.ts'

const BOX = { w: 180, h: 120 }
const HOST = { w: 1200, h: 800 }
const r = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h })
const cam = (x: number, y: number, z: number): Camera => ({ x, y, z })

test('wide contents are fitted by width, by height a margin remains', () => {
	const content = r(0, 0, 1000, 100)
	const b = toBox(content, fit(content, BOX))
	assert.equal(Math.round(b.w), 170) // 180 − two margins of 5
	assert.ok(b.h < BOX.h)
	// The middle of the contents coincided with the middle of the window.
	assert.equal(Math.round(b.y + b.h / 2), BOX.h / 2)
})

test('tall contents are fitted by height', () => {
	const content = r(0, 0, 100, 1000)
	const b = toBox(content, fit(content, BOX))
	assert.equal(Math.round(b.h), 110)
	assert.equal(Math.round(b.x + b.w / 2), BOX.w / 2)
})

test('the contents do not stick out of the window, wherever they lie', () => {
	for (const content of [r(0, 0, 900, 700), r(-4000, 2500, 300, 1800), r(10, 10, 20, 20)]) {
		const b = toBox(content, fit(content, BOX))
		assert.ok(b.x >= -0.001 && b.y >= -0.001, `top left: ${JSON.stringify(b)}`)
		assert.ok(b.x + b.w <= BOX.w + 0.001 && b.y + b.h <= BOX.h + 0.001, `bottom right: ${JSON.stringify(b)}`)
	}
})

test('empty contents give neither NaN nor infinities', () => {
	const t = fit(r(100, 100, 0, 0), BOX)
	assert.ok(Number.isFinite(t.k) && t.k > 0)
	assert.ok(Number.isFinite(t.ox) && Number.isFinite(t.oy))
})

test('the visible piece of the world: camera at zero, zoom one — the canvas itself', () => {
	assert.deepEqual(viewRect(cam(0, 0, 1), HOST), { x: 0, y: 0, w: 1200, h: 800 })
})

test('a double zoom halves the visible piece, a pan shifts it', () => {
	assert.deepEqual(viewRect(cam(0, 0, 2), HOST), { x: 0, y: 0, w: 600, h: 400 })
	// The canvas moved right by 200 — so the world is seen 200/zoom further left.
	assert.deepEqual(viewRect(cam(200, 0, 2), HOST), { x: -100, y: 0, w: 600, h: 400 })
})

test('a click on the window puts the world point in the middle of the canvas', () => {
	const content = r(-300, 120, 2400, 1600)
	const t = fit(content, BOX)
	const p = { x: 640, y: 900 }
	const b = toBox(r(p.x, p.y, 0, 0), t)
	const z = 0.75
	const c = camFor(b.x, b.y, t, HOST, z)
	// A direct translation of world into screen: the point must land in the middle.
	assert.ok(Math.abs(p.x * z + c.x - HOST.w / 2) < 1e-6)
	assert.ok(Math.abs(p.y * z + c.y - HOST.h / 2) < 1e-6)
})

test('the "auto" mode: the minimap is needed only when the contents do not fit', () => {
	const small = r(0, 0, 800, 400)
	const big = r(0, 0, 8000, 400)
	assert.equal(fitsScreen(small, HOST, 1), true)
	assert.equal(fitsScreen(big, HOST, 1), false)
	// With the camera moved away large contents fit — the window hides.
	assert.equal(fitsScreen(big, HOST, 0.1), true)
	// A reserve: an excess of five per cent still counts as "it fits".
	assert.equal(fitsScreen(r(0, 0, 1260, 400), HOST, 1), true)
})

test('the diagram in the window: a rectangle per node, none thinner than a pixel', () => {
	const content = r(0, 0, 4000, 2000)
	const t = fit(content, BOX)
	const d = rectPath([r(0, 0, 100, 40), r(3900, 1960, 100, 40)], t)
	assert.equal(d.match(/M/g)?.length, 2)
	assert.ok(!/NaN|Infinity/.test(d), d)
	// A node 100 world pixels wide is thinner than a pixel at such a scale,
	// but in the path it must stay a visible stroke.
	for (const m of d.matchAll(/h(-?[\d.]+)v([\d.]+)/g)) {
		assert.ok(Number(m[1]) >= 1, `width: ${m[1]}`)
		assert.ok(Number(m[2]) >= 1, `height: ${m[2]}`)
	}
})

test('the way back appears when not a node is on the screen', () => {
	const view = r(0, 0, 1000, 800)
	// An empty document has nowhere to go back to, so there is nothing to show.
	assert.equal(outOfSight([], view), false)
	assert.equal(outOfSight([r(100, 100, 50, 40)], view), false)
	// Touching the edge by a single pixel is being on the screen.
	assert.equal(outOfSight([r(-49, 100, 50, 40)], view), false)
	assert.equal(outOfSight([r(-50, 100, 50, 40)], view), true)
	assert.equal(outOfSight([r(2000, 100, 50, 40), r(0, -900, 50, 40)], view), true)
	// One node left of all of them is enough for the screen not to be empty.
	assert.equal(outOfSight([r(2000, 100, 50, 40), r(10, 10, 5, 5)], view), false)
})

test('the way back follows the camera', () => {
	const node = r(0, 0, 200, 100)
	assert.equal(outOfSight([node], viewRect(cam(0, 0, 1), HOST)), false)
	// Panned off to the right by more than a screen: the node is behind the edge.
	assert.equal(outOfSight([node], viewRect(cam(-2000, 0, 1), HOST)), true)
	// A sheet wider than the screen is in sight even with the screen inside it:
	// the question is an overlap, not whether the node fits.
	assert.equal(outOfSight([r(-5000, -5000, 10000, 10000)], viewRect(cam(-2000, 0, 1), HOST)), false)
})

test('the canvas narrows and what is seen stays seen', () => {
	const from = { w: 1200, h: 800 }
	// The editor's window takes 420 of the width.
	const to = { w: 780, h: 800 }
	const was = cam(0, 0, 1)
	const now = keepSeen(was, from, to)
	// The same strip of the world is on the screen: narrower canvas, smaller scale.
	assert.equal(Math.round((to.w / now.z) * 1000) / 1000, Math.round((from.w / was.z) * 1000) / 1000)
	// And the middle of the view is the same point of the world.
	const mid = (c: Camera, s: { w: number; h: number }) => ({ x: (s.w / 2 - c.x) / c.z, y: (s.h / 2 - c.y) / c.z })
	assert.deepEqual(mid(now, to), mid(was, from))
})

test('the window closed returns the camera where the opening found it', () => {
	const wide = { w: 1200, h: 800 }
	const narrow = { w: 780, h: 800 }
	const was = cam(-340, 120, 0.7)
	const back = keepSeen(keepSeen(was, wide, narrow), narrow, wide)
	for (const k of ['x', 'y', 'z'] as const) {
		assert.ok(Math.abs(back[k] - was[k]) < 1e-9, `${k}: ${back[k]} instead of ${was[k]}`)
	}
})

test('a canvas with no width leaves the camera alone', () => {
	const was = cam(-340, 120, 0.7)
	// The editor on a phone covers the canvas whole — there is nothing to keep in
	// sight, and the ratio would be a division by zero.
	assert.deepEqual(keepSeen(was, { w: 375, h: 812 }, { w: 0, h: 812 }), was)
	assert.deepEqual(keepSeen(was, { w: 0, h: 812 }, { w: 375, h: 812 }), was)
})

test('a squeezed canvas takes the scale below the floor of the zoom', () => {
	// A hundredfold squeeze takes the scale to 0.01 — below the 0.08 the wheel and
	// the buttons stop at. Nobody chose this scale, it follows the canvas, and a
	// scale stopped at the floor would not come back from it.
	const now = keepSeen(cam(0, 0, 1), { w: 1200, h: 800 }, { w: 12, h: 800 })
	assert.equal(now.z, 0.01)
	assert.equal((12 / 2 - now.x) / now.z, 1200 / 2)
	// And it does come back, to the scale and to the place it started from.
	const back = keepSeen(now, { w: 12, h: 800 }, { w: 1200, h: 800 })
	assert.equal(back.z, 1)
	assert.equal(back.x, 0)
	assert.equal(back.y, 0)
})
