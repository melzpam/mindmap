import assert from 'node:assert/strict'
import { test } from 'node:test'
import { shiftDeco } from '../src/layout/deco.ts'
import { smoothPath } from '../src/layout/edges.ts'
import type { Deco } from '../src/types.ts'

/*
 * The decorations' offset is the very place where there used to be two mechanisms:
 * the path travelled by a transform on drawing, all the rest by editing the
 * coordinates. So what is checked first of all is that all travel, and alike.
 */

test('decorations of every kind shift by the place of the block', () => {
	const deco: Deco[] = [
		{ kind: 'vline', x: 10, y1: 0, y2: 100 },
		{ kind: 'hline', y: 20, x1: 0, x2: 200 },
		{ kind: 'band', x: 0, y: 30, w: 200, h: 40 },
		{ kind: 'frame', x: 1, y: 2, w: 10, h: 20, label: '' },
		{ kind: 'text', x: 12, y: 24, text: 'Income' },
		{ kind: 'dot', x: 5, y: 6, r: 4 },
		{ kind: 'path', pts: [{ x: 0, y: 0 }, { x: 50, y: 10 }] },
	]
	shiftDeco(deco, 300, 7)

	assert.deepEqual(deco[0], { kind: 'vline', x: 310, y1: 7, y2: 107 })
	assert.deepEqual(deco[1], { kind: 'hline', y: 27, x1: 300, x2: 500 })
	assert.deepEqual(deco[2], { kind: 'band', x: 300, y: 37, w: 200, h: 40 })
	assert.deepEqual(deco[3], { kind: 'frame', x: 301, y: 9, w: 10, h: 20, label: '' })
	assert.deepEqual(deco[4], { kind: 'text', x: 312, y: 31, text: 'Income' })
	assert.deepEqual(deco[5], { kind: 'dot', x: 305, y: 13, r: 4 })
	// The main thing: the path travels by the same numbers as everything else.
	assert.deepEqual(deco[6], { kind: 'path', pts: [{ x: 300, y: 7 }, { x: 350, y: 17 }] })
})

test('the sizes of the decorations do not depend on the offset', () => {
	// Otherwise a Gantt section's band would stretch the more, the lower the block.
	const deco: Deco[] = [{ kind: 'band', x: 0, y: 0, w: 200, h: 40 }]
	shiftDeco(deco, 1000, 1000)
	shiftDeco(deco, -1000, -1000)
	assert.deepEqual(deco[0], { kind: 'band', x: 0, y: 0, w: 200, h: 40 })
})

test('an empty list of decorations shifts without objection', () => {
	const deco: Deco[] = []
	assert.doesNotThrow(() => shiftDeco(deco, 10, 10))
	assert.deepEqual(deco, [])
})

test('the curve passes through every point', () => {
	const d = smoothPath([
		{ x: 0, y: 50 },
		{ x: 100, y: 10 },
		{ x: 200, y: 50 },
	])
	// The start is exactly the first point, the segments' ends are next in order.
	assert.equal(d.startsWith('M0,50'), true, d)
	assert.equal(d.includes('100,10'), true, d)
	assert.equal(d.endsWith('200,50'), true, d)
	assert.equal((d.match(/C/g) ?? []).length, 2, 'two segments for three points')
})

test('the curve does not bulge past the neighbouring values', () => {
	// "3, 5, 3" must not rise above the five: the mood is a trend rather than a
	// reason to draw in a maximum the document does not hold. This rests on both
	// control points of a segment standing at the height of their own ends —
	// which means the curve is vertically monotonic inside a segment.
	const pts = [
		{ x: 0, y: 30 },
		{ x: 100, y: 10 },
		{ x: 200, y: 30 },
	]
	const d = smoothPath(pts)
	const at = (s: string) => {
		const [x, y] = s.split(',')
		return { x: Number(x), y: Number(y) }
	}
	const segs = d.split('C').slice(1)
	assert.equal(segs.length, pts.length - 1)
	segs.forEach((seg, i) => {
		const [c1, c2, end] = seg.trim().split(' ').map(at)
		const from = pts[i]!
		const to = pts[i + 1]!
		assert.equal(c1!.y, from.y, `segment ${i}: the start leaves horizontally`)
		assert.equal(c2!.y, to.y, `segment ${i}: the end arrives horizontally`)
		assert.equal(c1!.x, c2!.x, `segment ${i}: the control points share a vertical`)
		assert.equal(c1!.x, (from.x + to.x) / 2, `segment ${i}: the vertical is in the middle`)
		assert.deepEqual(end, to)
	})
	// A sampling along the curve: no point goes outside the band 10..30.
	const cubic = (a: number, b: number, c: number, e: number, t: number) =>
		(1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t ** 2 * c + t ** 3 * e
	for (let i = 0; i <= 20; i++) {
		const y = cubic(30, 30, 10, 10, i / 20)
		assert.ok(y >= 10 && y <= 30, `the curve went to ${y}`)
	}
})

test('a curve of one point and of none have enough of themselves', () => {
	assert.equal(smoothPath([]), '')
	assert.equal(smoothPath([{ x: 5, y: 7 }]), 'M5,7')
})
