import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FIT_FLOOR, FIT_STEPS, FIT_TOP, fitSize, type Size } from '../src/layout/fit.ts'
import { STICKY_SIZES } from '../src/layout/sticky.ts'

/**
 * A fake measurer: it counts how many lines the text takes at this size, by the
 * box's width, and returns the height. It does not repeat the browser's wrapper
 * and must not — what is checked is not that but the descent down the ladder.
 */
const paper = (chars: number, width: number) => {
	const calls: number[] = []
	const height = (s: Size) => {
		calls.push(s.fs)
		// Half the size's width per character — crude, but monotonic, and the picking
		// needs nothing more from a measurement.
		return Math.ceil((chars * s.fs * 0.5) / width) * s.lh
	}
	return { height, calls }
}

test('a short text gets the top step, and there is exactly one measurement', () => {
	const p = paper(6, 240)
	const s = fitSize(240, p.height)
	assert.equal(s.fs, FIT_TOP)
	assert.deepEqual(p.calls, [FIT_TOP])
})

test('the size descends until the text fits the box', () => {
	const p = paper(300, 240)
	const s = fitSize(240, p.height)
	// By the fake measurer's arithmetic 300 characters give 612 pixels at 27,
	// 392 at 21, 288 at 18 and 200 at 15 — the first step that fits is the answer.
	assert.equal(s.fs, 15)
	// Every step is measured from the top down, none twice, and below the one found
	// none is measured: the search stops at the first that fits.
	assert.deepEqual(p.calls, [27, 21, 18, 15])
})

test('below the floor the size does not go, and the floor is not measured', () => {
	const p = paper(4000, 240)
	const s = fitSize(240, p.height)
	assert.deepEqual(s, FIT_FLOOR)
	assert.equal(s.fs, 13)
	// One measurement fewer than there are steps: the floor comes back without one.
	assert.equal(p.calls.length, FIT_STEPS.length - 1)
	assert.ok(!p.calls.includes(FIT_FLOOR.fs))
})

test('text exactly the size of the box counts as fitting', () => {
	// A height of 240 at 240 is "it fits": the limit is inclusive, otherwise text
	// set exactly to size would go a step down for no reason.
	const s = fitSize(240, (step) => (step.fs === FIT_TOP ? 240 : 0))
	assert.equal(s.fs, FIT_TOP)
})

test('the picking steps come from the common scale, top down, none above 27', () => {
	assert.deepEqual(
		FIT_STEPS.map((s) => s.fs),
		[27, 21, 18, 15, 13]
	)
	// Every step is the same size/leading pair as in the scale: the auto-picking
	// invents no sizes of its own, or `size=` and the picked size would diverge.
	for (const s of FIT_STEPS) assert.ok(STICKY_SIZES.some((x) => x.fs === s.fs && x.lh === s.lh), `${s.fs}`)
	// 36 is in the scale, but the picking does not rise to it: only by hand.
	assert.ok(STICKY_SIZES.some((s) => s.fs === 36))
	assert.ok(!FIT_STEPS.some((s) => s.fs === 36))
})
