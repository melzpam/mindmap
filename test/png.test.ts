import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CANVAS_SAFE, fitScale, PNG_SCALE, pngLadder } from '../src/export.ts'

/*
 * The PNG export ran into the canvas ceiling silently: the browser does not
 * complain about it but gives back an empty picture. The numbers here are from our
 * demo document, measured in the browser on 3 December (docs/tldraw-canvas.md,
 * section 3): the SVG 5368 × 8508, that is 45.7 megapixels, the PNG twice — 182.7.
 */
const DEMO = { w: 5368, h: 8508 }

const px = (n: number, s: number) => Math.floor(n * s)
const fits = (w: number, h: number, s: number, limit = CANVAS_SAFE) =>
	px(w, s) <= limit.side && px(h, s) <= limit.side && px(w, s) * px(h, s) <= limit.area

test('the demo document at double scale goes past the ceiling, at the picked one not', () => {
	// What it was: twice — and three times above the ceiling of the best browsers.
	assert.ok(!fits(DEMO.w, DEMO.h, PNG_SCALE))
	assert.equal(px(DEMO.w, PNG_SCALE) * px(DEMO.h, PNG_SCALE) > 180e6, true)
	// What it became: the picked scale fits both by side and by area.
	const s = fitScale(DEMO.w, DEMO.h, PNG_SCALE)
	assert.ok(fits(DEMO.w, DEMO.h, s))
	// And the area is almost all used: the picking does not over-insure.
	assert.ok(px(DEMO.w, s) * px(DEMO.h, s) > CANVAS_SAFE.area * 0.99)
})

test('the picking runs into whichever obstacle is nearer', () => {
	// A long narrow sheet is limited by the side rather than the area.
	const long = fitScale(400, 30000, 2)
	assert.equal(long, CANVAS_SAFE.side / 30000)
	// A wide and even one — by the area: its side is still in reserve.
	const wide = fitScale(6000, 6000, 2)
	assert.equal(Math.round(wide * 1e6) / 1e6, Math.round((4096 / 6000) * 1e6) / 1e6)
	assert.ok(wide < CANVAS_SAFE.side / 6000)
})

test('a small canvas the picking does not touch', () => {
	// The main thing not to do: spoil the picture for those the ceiling does not hinder.
	assert.equal(fitScale(800, 600, PNG_SCALE), PNG_SCALE)
	assert.equal(pngLadder(800, 600, PNG_SCALE)[0], PNG_SCALE)
})

test('the ladder of scales descends and ends with what any browser holds', () => {
	const ladder = pngLadder(DEMO.w, DEMO.h, PNG_SCALE)
	// The first step is as asked: Chromium accepts our canvas, and there is no
	// reason to spoil its picture for the sake of someone else's ceiling.
	assert.equal(ladder[0], PNG_SCALE)
	// Strictly downwards, without repeats.
	for (let i = 1; i < ladder.length; i++) assert.ok(ladder[i]! < ladder[i - 1]!, String(ladder))
	// The last is the one that fits the limit for certain.
	assert.equal(ladder[ladder.length - 1], fitScale(DEMO.w, DEMO.h, PNG_SCALE))
	assert.ok(fits(DEMO.w, DEMO.h, ladder[ladder.length - 1]!))
	// The middle is one to one: as many pixels as in the SVG itself.
	assert.deepEqual(ladder.slice(0, 2), [2, 1])
})

test('a small canvas has a ladder too — in case of a stubborn browser', () => {
	// A probe can fail even at a modest size: the canvas gives memory,
	// not promises. Then a lower step remains.
	const ladder = pngLadder(800, 600, PNG_SCALE)
	assert.ok(ladder.length >= 2, String(ladder))
	assert.deepEqual(ladder, [2, 1])
})
