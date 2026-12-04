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
 * The pinch is the only place where arithmetic is computed from events rather
 * than something ready being called. It is checked here in full: two fingers are
 * just four numbers before and four after, no browser is needed for that.
 */

const pair = (a: [number, number], b: [number, number]): [Pt, Pt] => [
	{ x: a[0], y: a[1] },
	{ x: b[0], y: b[1] },
]

test('pinch: the fingers moved twice as far apart — the scale is twice', () => {
	const s = pinchStep(pair([150, 300], [250, 300]), pair([100, 300], [300, 300]))
	assert.equal(s.zoom, 2)
	// The middle did not move, so there is no pan either.
	assert.equal(s.dx, 0)
	assert.equal(s.dy, 0)
})

test('pinch: the fingers came twice as close — the scale is half', () => {
	const s = pinchStep(pair([100, 300], [300, 300]), pair([150, 300], [250, 300]))
	assert.equal(s.zoom, 0.5)
})

test('pinch: the fingers travel together — a pan, the scale is untouched', () => {
	const s = pinchStep(pair([100, 100], [200, 100]), pair([130, 160], [230, 160]))
	assert.equal(s.zoom, 1)
	assert.equal(s.dx, 30)
	assert.equal(s.dy, 60)
})

test('pinch: we scale around the new middle between the fingers', () => {
	const s = pinchStep(pair([0, 0], [100, 100]), pair([0, 0], [200, 200]))
	assert.equal(s.cx, 100)
	assert.equal(s.cy, 100)
})

test('pinch: meeting in a point, the fingers give no infinite scale', () => {
	// The distance is zero in one of the frames — the division would give ∞ or 0.
	assert.equal(pinchStep(pair([10, 10], [10, 10]), pair([0, 0], [100, 0])).zoom, 1)
	assert.equal(pinchStep(pair([0, 0], [100, 0]), pair([10, 10], [10, 10])).zoom, 1)
})

test('pinch: the pan is computed even when the scale is discarded', () => {
	// The fingers stuck together, but the gesture goes on: the canvas must follow.
	const s = pinchStep(pair([10, 10], [10, 10]), pair([40, 10], [40, 10]))
	assert.equal(s.zoom, 1)
	assert.equal(s.dx, 30)
})

test('pinch: the step is counted from the previous frame, not from the start', () => {
	// Two frames in a row, each twice: if the step were counted from the start, the
	// second would give 4 — and the camera, already doubled, would jump eightfold.
	const a = pair([150, 300], [250, 300])
	const b = pair([100, 300], [300, 300])
	const c = pair([0, 300], [400, 300])
	assert.equal(pinchStep(a, b).zoom, 2)
	assert.equal(pinchStep(b, c).zoom, 2)
})

test('the threshold: the tremor of a finger inside it, a drag outside', () => {
	const at = { x: 100, y: 100 }
	assert.ok(near(at, { x: 100 + TOUCH_SLOP, y: 100 - TOUCH_SLOP }, TOUCH_SLOP))
	assert.ok(!near(at, { x: 100 + TOUCH_SLOP + 1, y: 100 }, TOUCH_SLOP))
	assert.ok(!near(at, { x: 100, y: 100 - TOUCH_SLOP - 1 }, TOUCH_SLOP))
})

test('thresholds: a finger is less precise than a mouse, and a long press is longer than a double tap', () => {
	// The gestures differ by time: if a long press turns out shorter than the double
	// tap's window, the second tap will not make it and everything will become long.
	assert.ok(TOUCH_SLOP > 5)
	assert.ok(LONG_PRESS_MS > DOUBLE_TAP_MS)
})

/**
 * The wheel. Four rules, and each is an answer to a breakage visible only on
 * someone else's hardware: a mouse instead of a trackpad, Firefox instead of
 * Chrome, Windows instead of macOS. There is one way to check them — by numbers.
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

test('wheel: an ordinary scroll is a pan the other way', () => {
	const s = wheelStep(wheel({ deltaX: 30, deltaY: 50 }))
	assert.deepEqual(s, { dx: -30, dy: -50, zoom: 0 })
})

test('wheel: Ctrl, Alt and Cmd are the scale, and there is no pan with it', () => {
	for (const mod of ['ctrlKey', 'altKey', 'metaKey'] as const) {
		const s = wheelStep(wheel({ deltaY: 5, deltaX: 7, [mod]: true }))
		assert.equal(s.zoom, -0.05, mod)
		assert.equal(s.dx, 0, mod)
		assert.equal(s.dy, 0, mod)
	}
})

test('wheel: the scale step is limited — a mouse click does not zoom out manifold', () => {
	// A trackpad sends units and passes as it is, a mouse sends a hundred per click.
	assert.equal(wheelStep(wheel({ deltaY: 4, ctrlKey: true })).zoom, -0.04)
	const mouse = wheelStep(wheel({ deltaY: 100, ctrlKey: true }))
	assert.equal(mouse.zoom, -0.1)
	// Without the limit the multiplier would be 0.37 — the canvas would jump 2.7 times.
	assert.ok(Math.exp(mouse.zoom) > 0.9)
	assert.equal(wheelStep(wheel({ deltaY: -100, ctrlKey: true })).zoom, 0.1)
})

test('wheel: lines and pages are brought to pixels', () => {
	// Firefox sends lines for a mouse: three lines per click, not a hundred pixels.
	const lines = wheelStep(wheel({ deltaY: 3, deltaMode: 1 }))
	assert.equal(lines.dy, -120)
	const pages = wheelStep(wheel({ deltaY: 1, deltaMode: 2 }))
	assert.equal(pages.dy, -800)
})

test('wheel: a non-number in the delta does not reach the camera', () => {
	// A browser event will not bring such a thing — its `deltaY` is declared `double`,
	// and NaN is rejected by the constructor itself. This is the function's contract
	// with our own code: clamping does not save from NaN, `min` and `max` let it through.
	for (const bad of [NaN, Infinity, -Infinity]) {
		const pan = wheelStep(wheel({ deltaX: bad, deltaY: bad }))
		assert.ok(Number.isFinite(pan.dx) && Number.isFinite(pan.dy))
		const zoom = wheelStep(wheel({ deltaY: bad, ctrlKey: true }))
		assert.ok(Number.isFinite(zoom.zoom))
		assert.ok(Number.isFinite(Math.exp(zoom.zoom)))
	}
})

test('wheel: Shift turns the scroll sideways, but only if there is none', () => {
	// Windows and Linux send the vertical — we turn it.
	assert.deepEqual(wheelStep(wheel({ deltaY: 60, shiftKey: true })), { dx: -60, dy: 0, zoom: 0 })
	// macOS turned it itself, and the horizontal came — we do not touch it twice.
	const mac = wheelStep(wheel({ deltaX: 60, deltaY: 0, shiftKey: true }))
	assert.deepEqual(mac, { dx: -60, dy: 0, zoom: 0 })
})

test('wheel: Ctrl beats Shift — this is still the scale', () => {
	const s = wheelStep(wheel({ deltaY: 5, shiftKey: true, ctrlKey: true }))
	assert.equal(s.zoom, -0.05)
	assert.equal(s.dx, 0)
})
