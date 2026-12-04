import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EDGE, edgePull, edgeRate, edgeStep } from '../src/edge.ts'

/*
 * The canvas in a window of 1440 × 900 with the documents panel on the left: the
 * selection's edge runs along the canvas's edge, that is at 240 rather than zero.
 */
const host = { x: 240, y: 0, w: 1200, h: 900 }
const mid = { x: host.x + host.w / 2, y: host.y + host.h / 2 }
/** Full speed: the delay and the ramp are behind, the frame exactly 60 Hz. */
const full = (pull: { x: number; y: number }, rect = host) => edgeStep(pull, 1000, EDGE.frame, rect)

test('the band is counted from the canvas edge, in the middle there is no pull', () => {
	assert.deepEqual(edgePull(mid, host), { x: 0, y: 0 })
	// The left edge: on it the full pull to the right, at the band's border zero.
	assert.equal(edgePull({ x: 240, y: mid.y }, host).x, 1)
	assert.equal(edgePull({ x: 244, y: mid.y }, host).x, 0.5)
	assert.equal(edgePull({ x: 248, y: mid.y }, host).x, 0)
	// The documents panel takes the band 0…240, and inside it the canvas does not
	// travel: before the scrolling at the edge these 8 pixels were its, and so stay.
	assert.equal(edgePull({ x: 236, y: mid.y }, host).x, 1)
	// The right and bottom edges pull into the minus: the contents left and up.
	assert.equal(edgePull({ x: 1440, y: mid.y }, host).x, -1)
	assert.equal(edgePull({ x: 1436, y: mid.y }, host).x, -0.5)
	assert.equal(edgePull({ x: mid.x, y: 900 }, host).y, -1)
	assert.equal(edgePull({ x: mid.x, y: 0 }, host).y, 1)
})

test('under a finger the band is wider: 12 pixels instead of 8', () => {
	assert.equal(edgePull({ x: 246, y: mid.y }, host, true).x, 0.5)
	assert.equal(edgePull({ x: 251, y: mid.y }, host).x, 0)
	assert.ok(edgePull({ x: 251, y: mid.y }, host, true).x > 0)
	assert.equal(edgePull({ x: 252, y: mid.y }, host, true).x, 0)
})

test('for the first 200 ms at the edge the canvas stands, then ramps up cubically', () => {
	assert.equal(edgeRate(0), 0)
	assert.equal(edgeRate(199), 0)
	assert.equal(edgeRate(EDGE.delay), 0)
	// The middle of the ramp is not half the speed but an eighth: easeInCubic.
	assert.equal(edgeRate(300), 0.125)
	assert.equal(edgeRate(EDGE.delay + EDGE.ramp), 1)
	assert.equal(edgeRate(5000), 1)
	// While the ramp is zero there is no step at all — even at the very edge.
	assert.deepEqual(edgeStep({ x: 1, y: 0 }, 100, EDGE.frame, host), { dx: 0, dy: 0 })
})

test('at full speed — 25 pixels per 60 Hz frame, half as much nearer the band', () => {
	assert.equal(full({ x: 1, y: 0 }).dx, 25)
	assert.equal(full({ x: -1, y: 0 }).dx, -25)
	assert.equal(full({ x: 0, y: 0.5 }).dy, 12.5)
	// A corner pulls along both axes at once, and exactly diagonally.
	const corner = edgePull({ x: host.x, y: host.y }, host)
	const d = full(corner)
	assert.deepEqual(d, { dx: 25, dy: 25 })
})

test('the frame rate changes nothing: in a second the same distance is covered', () => {
	// 120 Hz — twice as often and half as long a step. Without this correction the
	// canvas on such a display would travel twice as fast.
	assert.equal(edgeStep({ x: 1, y: 0 }, 1000, EDGE.frame / 2, host).dx, 12.5)
	const hz60 = full({ x: 1, y: 0 }).dx * 60
	const hz120 = edgeStep({ x: 1, y: 0 }, 1000, EDGE.frame / 2, host).dx * 120
	assert.equal(hz60, hz120)
	assert.equal(Math.round(hz60), 1500)
})

test('a folded tab does not work off the missed seconds in one leap', () => {
	const jump = edgeStep({ x: 1, y: 0 }, 1000, 5000, host).dx
	assert.equal(jump, EDGE.speed * EDGE.jump)
	assert.ok(jump < 5000 / EDGE.frame)
	// Time does not go backwards either: a negative `elapsed` is simply zero.
	assert.equal(edgeStep({ x: 1, y: 0 }, 1000, -50, host).dx, 0)
})

test('on a phone the same pixels are further, and the canvas travels slower', () => {
	const phone = { x: 0, y: 0, w: 375, h: 812 }
	assert.equal(full({ x: 1, y: 0 }, phone).dx, EDGE.speed * EDGE.slow)
	// A laptop of 1600 × 900 does not count as a phone, although by height it is
	// also under a thousand: we look at the larger side.
	assert.equal(full({ x: 1, y: 0 }, { x: 0, y: 0, w: 1600, h: 900 }).dx, EDGE.speed)
})
