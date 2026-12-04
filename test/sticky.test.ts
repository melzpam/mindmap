import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { parseDoc, serializeBlock, serializeDoc, STICKY_H, STICKY_W } from '../src/md.ts'
import {
	sizeByGrip,
	STICKY_GAP,
	STICKY_SIZES,
	STICKY_TRIES,
	stepSize,
	stickySpot,
} from '../src/layout/sticky.ts'
import { FIT_FLOOR } from '../src/layout/fit.ts'
import { PALETTE, PALETTE_NAMES, STICKY_CONTRAST, stickySwatch } from '../src/palette.ts'

const doc = (...lines: string[]) => parseDoc(lines.join('\n'))
const norm = (t: string) => t.trim().replace(/[ \t]+$/gm, '')

const MARK = '> <!-- mm: kind=sticky color=plum at=1240,-320 w=280 -->'

test('a quote with a marker becomes a sticky', () => {
	const d = doc('# t', '', MARK, '> ### Marketing', '> 1. ASO, SEO')
	const b = d.blocks[0]!
	assert.equal(b.kind, 'sticky')
	assert.equal(b.color, 'plum')
	assert.deepEqual(b.at, { x: 1240, y: -320 })
	assert.equal(b.width, 280)
	assert.equal(b.nodes[0]!.text, '### Marketing\n1. ASO, SEO')
	// The name of the block is taken from the heading of the body: by it the sticky is found in ⌘K.
	assert.equal(b.title, 'Marketing')
})

test('a quote with no marker stays a note — that is the protection of old documents', () => {
	// The main test of the whole feature: not a single already written document
	// must change its meaning because stickies have appeared.
	const d = doc('# t', '', '- node', '', '> just a quote', '> a second line')
	assert.equal(d.blocks.length, 1)
	assert.equal(d.blocks[0]!.kind, 'mindmap')
	assert.match(d.blocks[0]!.note ?? '', /just a quote/)
})

test('an mm marker with no kind=sticky does not keep quiet', () => {
	const d = doc('# t', '', '> <!-- mm: color=plum -->', '> text')
	assert.equal(d.blocks.length, 0)
	assert.ok(
		d.warnings.some((w) => w.includes('kind=sticky')),
		d.warnings.join('; ')
	)
})

test('a sticky goes round the circle without losses', () => {
	const src = ['# t', '', MARK, '> ### Marketing', '>', '> 1. ASO, SEO', '>   an indented line'].join('\n')
	const once = serializeDoc(parseDoc(src))
	assert.equal(norm(once), norm(src))
	// An empty line inside the body and an indent are part of the text, not rubbish.
	assert.match(once, /^>$/m)
	assert.match(once, /^>   an indented line$/m)
})

test('a sticky with no place stands in the column, with a place it falls out of it', () => {
	const d = doc('# t', '', '> <!-- mm: kind=sticky -->', '> wherever it is put')
	assert.equal(d.blocks[0]!.at, undefined)
	const e = doc('# t', '', '> <!-- mm: kind=sticky at=10,20 -->', '> a place of its own')
	assert.deepEqual(e.blocks[0]!.at, { x: 10, y: 20 })
})

test('the width is clamped within sensible limits', () => {
	const a = doc('# t', '', '> <!-- mm: kind=sticky w=1 -->', '> narrow')
	assert.equal(a.blocks[0]!.width, STICKY_W.min)
	const b = doc('# t', '', '> <!-- mm: kind=sticky w=9000 -->', '> wide')
	assert.equal(b.blocks[0]!.width, STICKY_W.max)
})

test('crooked values give a remark rather than silence', () => {
	const d = doc(
		'# t',
		'',
		'> <!-- mm: kind=sticky color=unknown at=sideways w=many h=low size=99 bzzz=1 -->',
		'> body'
	)
	const w = d.warnings.join('; ')
	for (const part of ['color=unknown', 'at=sideways', 'w=many', 'h=low', 'size=99', 'bzzz']) {
		assert.ok(w.includes(part), `${part} was not noticed: ${w}`)
	}
	// But the sticky itself came out all the same: one typo does not drop the block.
	assert.equal(d.blocks[0]!.kind, 'sticky')
	assert.equal(d.blocks[0]!.color, '')
})

test('the heading of the document goes to the sticky, if there is one', () => {
	const d = doc('# t', '', '## The estimate', '', '> <!-- mm: kind=sticky -->', '> a body with no heading')
	assert.equal(d.blocks[0]!.title, 'The estimate')
	assert.ok(d.blocks[0]!.srcTitle >= 0)
})

test('the name of a sticky from a long line is cut short', () => {
	const long = 'word '.repeat(20).trim()
	const d = doc('# t', '', '> <!-- mm: kind=sticky -->', `> ${long}`)
	assert.ok(d.blocks[0]!.title.length <= 41, d.blocks[0]!.title)
	assert.match(d.blocks[0]!.title, /…$/)
})

/*
 * Contrast by WCAG. The formula is written out here anew rather than taken from the
 * palette: to measure a palette by its own arithmetic means checking that it equals
 * itself. Two independent statements of one formula are obliged to meet.
 */
const lum = (hex: string) => {
	const c = [0, 1, 2].map((i) => {
		const s = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255
		return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
	})
	return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!
}

const contrast = (a: string, b: string) => {
	const x = lum(a)
	const y = lum(b)
	return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

test('the paper of a sticky holds a letter in each of the ten colours', () => {
	for (const name of PALETTE_NAMES) {
		const sw = stickySwatch(name)
		const r = contrast(sw.fill, sw.ink)
		assert.ok(r >= STICKY_CONTRAST, `${name}: ${r.toFixed(2)} instead of ${STICKY_CONTRAST}`)
		// The tone is not lost by that: it stays beside the paper as the tone itself —
		// by it the sticky is recognised in the palette of the panel.
		assert.equal(sw.stroke, PALETTE[name]!.stroke)
	}
	// The ink is one for all ten: that is a property of the sheet, not of the colour.
	assert.equal(new Set(PALETTE_NAMES.map((n) => stickySwatch(n).ink)).size, 1)
	// An unknown colour gets the tone by default rather than emptiness.
	assert.equal(stickySwatch('no-such-thing').stroke, stickySwatch(undefined).stroke)
})

test('the threshold holds for a colour that is not in the palette either', () => {
	// White has to be darkened, black to be left as it is, and neither the one
	// nor the other must give a sheet on which the letters cannot be seen.
	for (const hex of ['#ffffff', '#000000', '#ff0000', '#123456']) {
		const sw = stickySwatch(hex)
		const r = contrast(sw.fill, sw.ink)
		assert.ok(r >= STICKY_CONTRAST, `${hex}: ${r.toFixed(2)} instead of ${STICKY_CONTRAST}`)
	}
})

test('an embedded document: the marker is read, the body stays a link', () => {
	const d = doc('# t', '', '> <!-- mm: kind=sticky embed=yes -->', '> [Growth ideas](growth-ideas.md)')
	const b = d.blocks[0]!
	assert.equal(b.embed, true)
	// In the file there is a link, and only it: the contents are substituted when shown.
	assert.equal(b.nodes[0]!.text, '[Growth ideas](growth-ideas.md)')
	// The name is the text of the link, not its source with the brackets.
	assert.equal(b.title, 'Growth ideas')
})

test('an embedded document survives the circle', () => {
	const src = ['# t', '', '> <!-- mm: kind=sticky color=teal embed=yes -->', '> [A plan](a-plan.md)'].join('\n')
	assert.equal(norm(serializeDoc(parseDoc(src))), norm(src))
})

test('embed=no — an ordinary sticky with a link inside', () => {
	const d = doc('# t', '', '> <!-- mm: kind=sticky embed=no -->', '> [A plan](a-plan.md)')
	assert.equal(d.blocks[0]!.embed, false)
	// And the record "embed" itself then writes nothing: a default has no need of a record.
	assert.ok(!serializeBlock(d.blocks[0]!).join('\n').includes('embed'))
	// The word is not struck out of the file by that: the sticky was not edited but
	// written that way by hand — so that is how it will stay.
	assert.ok(serializeDoc(d).includes('embed=no'))
})

test('the height is read and clamped by the same limits as the layout', () => {
	const d = doc('# t', '', '> <!-- mm: kind=sticky w=240 h=300 -->', '> body')
	assert.equal(d.blocks[0]!.height, 300)
	const low = doc('# t', '', '> <!-- mm: kind=sticky h=1 -->', '> body')
	assert.equal(low.blocks[0]!.height, STICKY_H.min)
	// The upper limit is the same one by which the layout cuts the height by the text:
	// a record that the layout would cut down at once would be an untruth in the file.
	const high = doc('# t', '', '> <!-- mm: kind=sticky h=9000 -->', '> body')
	assert.equal(high.blocks[0]!.height, STICKY_H.max)
	// With no record there is no height: the text counts it.
	assert.equal(doc('# t', '', '> <!-- mm: kind=sticky -->', '> body').blocks[0]!.height, undefined)
})

test('a sheet with an embedded document has a ceiling of its own', () => {
	// A preview of a foreign file does not grow to the canvas: the former 400 is enough for it.
	const d = doc('# t', '', '> <!-- mm: kind=sticky embed=yes h=900 -->', '> [A plan](a-plan.md)')
	assert.equal(d.blocks[0]!.height, STICKY_H.embed)
	// The order of the records in the marker is free: `embed=` after `h=` means the
	// same as before it — otherwise the ceiling would depend on how a person typed.
	const back = doc('# t', '', '> <!-- mm: kind=sticky h=900 embed=yes -->', '> [A plan](a-plan.md)')
	assert.equal(back.blocks[0]!.height, STICKY_H.embed)
	// And an ordinary sheet gets the same 900 whole: its ceiling is four times higher.
	const plain = doc('# t', '', '> <!-- mm: kind=sticky h=900 -->', '> body')
	assert.equal(plain.blocks[0]!.height, 900)
	assert.ok(STICKY_H.max > STICKY_H.embed)
})

test('the type size is taken only from the scale', () => {
	for (const { fs } of STICKY_SIZES) {
		const d = doc('# t', '', `> <!-- mm: kind=sticky size=${fs} -->`, '> body')
		assert.equal(d.blocks[0]!.size, fs, `the step ${fs} was not accepted`)
	}
	// Between the steps there is no type size but a typo: 20 looks like 21 and like 18 at once.
	const off = doc('# t', '', '> <!-- mm: kind=sticky size=20 -->', '> body')
	assert.equal(off.blocks[0]!.size, undefined)
	assert.ok(off.warnings.some((w) => w.includes('size=20')), off.warnings.join('; '))
})

test('size=auto — that is the absence of a type size, but the word is not struck out of the file', () => {
	const src = ['# t', '', '> <!-- mm: kind=sticky size=auto -->', '> body'].join('\n')
	const d = parseDoc(src)
	assert.equal(d.blocks[0]!.size, undefined)
	assert.equal(d.warnings.length, 0, d.warnings.join('; '))
	// The block itself was not touched — so it goes back into the file as the line from the file,
	// just like `embed=no`.
	assert.ok(serializeDoc(d).includes('size=auto'))
	// And one assembled anew — with no record: a default has no need of it.
	assert.ok(!serializeBlock(d.blocks[0]!).join('\n').includes('size='))
})

test('the height and the type size go round the circle', () => {
	const src = [
		'# t',
		'',
		'> <!-- mm: kind=sticky color=plum at=10,20 w=240 h=240 size=21 -->',
		'> ### The estimate',
	].join('\n')
	assert.equal(norm(serializeDoc(parseDoc(src))), norm(src))
	// The order of the records is fixed too: the size goes after the place, the type size after the size.
	const b = parseDoc(src).blocks[0]!
	assert.equal(
		serializeBlock(b)[0],
		'> <!-- mm: kind=sticky color=plum at=10,20 w=240 h=240 size=21 -->'
	)
})

test('the type size steps along the scale and stands still past its brims', () => {
	assert.equal(stepSize(18, 1), 21)
	assert.equal(stepSize(18, -1), 15)
	// The brims: the scale ends, the button stays — and spoils nothing.
	assert.equal(stepSize(36, 1), 36)
	assert.equal(stepSize(13, -1), 13)
	// A step of more than one goes by the scale too, not by arithmetic on pixels.
	assert.equal(stepSize(13, 2), 18)
})

test('the step is counted from the nearest step, even if the type size is not from the scale', () => {
	// The type size comes from the screen: a chosen one could stand there and, some day, a
	// foreign one. The nearest to 14 is 13 (a difference of 1 against 1 for 15 — the first
	// in the scale is taken), and "larger" from it is 15.
	assert.equal(stepSize(14, 1), 15)
	assert.equal(stepSize(16, 1), 18)
	assert.equal(stepSize(16, -1), 13)
	// A number beyond the limits does not break the search: the nearest step is the outermost one.
	assert.equal(stepSize(900, -1), 27)
	assert.equal(stepSize(0, 1), 15)
})

test('the width by a step comes exactly onto the floor rather than butting into it by a clamp', () => {
	// The main thing about the step of 48: from the default it leads onto the floor without a miss,
	// and a press of "narrower" at the floor is a real press, not a clamp.
	const steps = (STICKY_W.def - STICKY_W.min) / STICKY_W.step
	assert.equal(steps, 4)
	assert.equal(Number.isInteger(steps), true)
	// And upwards the step lands on the ceiling too: 240 + 48 × 10 = 720.
	assert.equal((STICKY_W.max - STICKY_W.def) % STICKY_W.step, 0)
	// The gap to a neighbour is the same step halved: 24 and 48 are one grid.
	assert.equal(STICKY_W.step, STICKY_GAP * 2)
})

test('the style default of the type size coincides with the floor of the scale', () => {
	// The panel leans on this default: a sheet with no box has no type size in the
	// DOM, and "one step larger" is counted from the floor. If another number
	// appears in style.css, the step will go not from what is seen.
	const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8')
	const m = /--sfs,\s*(\d+)px/.exec(css)
	assert.ok(m, 'the default of --sfs was not found in style.css')
	assert.equal(Number(m![1]), FIT_FLOOR.fs)
})

test('a deleted sheet leaves the file whole, with no empty quote', () => {
	// A sheet used to be deleted by its node, and it has one node which is the whole
	// block: a marker with an empty body was left in the file, and the parsing gave
	// back an empty paper that there was nothing left to select.
	const src = [
		'# t',
		'',
		'> <!-- mm: kind=sticky at=0,0 -->',
		'> The first',
		'',
		'> <!-- mm: kind=sticky at=300,0 -->',
		'> The second',
		'',
	].join('\n')
	const d = parseDoc(src)
	const out = serializeDoc(d, d.blocks[0]!)
	assert.ok(!out.includes('The first'), out)
	assert.ok(out.includes('The second'), out)
	assert.equal((out.match(/kind=sticky/g) ?? []).length, 1)
	// Neither the marker nor an orphaned line of the quote.
	assert.ok(!/^>\s*$/m.test(out), JSON.stringify(out))
	// By a list — that is how the selection of several sheets goes away at once.
	const both = serializeDoc(d, d.blocks)
	assert.ok(!both.includes('kind=sticky'), JSON.stringify(both))
	assert.equal(parseDoc(both).blocks.length, 0)
})

test('the margins of a sheet are a share of the width, with a floor and a ceiling out of their code', () => {
	// The numbers are not ours: `Wjt=.06, Gjt=4, Kjt=20` (section 10 of the teardown). The
	// rule itself is counted by the browser — a margin is a function of the width, and the
	// width already lies in the styles as a variable — so what is checked is the record in
	// style.css and at once the arithmetic at the brims, for whose sake the share was taken.
	const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8')
	const m = /--sticky-pad:\s*clamp\(\s*(\d+)px\s*,\s*calc\(\s*var\(--sw[^)]*\)\s*\*\s*([\d.]+)\s*\)\s*,\s*(\d+)px\s*\)/.exec(css)
	assert.ok(m, 'the rule of the margins was not found in style.css')
	const [lo, k, hi] = [Number(m![1]), Number(m![2]), Number(m![3])]
	assert.deepEqual([lo, k, hi], [4, 0.06, 20])
	const pad = (w: number) => Math.min(hi, Math.max(lo, w * k))
	// The floor of the width is the floor of the margins too: a sheet of 48 pixels is not eaten by them.
	assert.equal(pad(STICKY_W.min), lo)
	// The default is 14.4 pixels: a share, not the former 12 / 14. The comparison
	// is to tenths: 240 × 0.06 in a binary fraction gives 14.399999999999999,
	// and the browser counts out just as much — what rounds here is not the rule but the record.
	assert.equal(pad(STICKY_W.def).toFixed(1), '14.4')
	// The ceiling comes where theirs does — around 333.
	assert.ok(pad(333) < hi)
	assert.equal(pad(334), hi)
	assert.equal(pad(STICKY_W.max), hi)
	// And the margins never eat a sheet whole: even at the floor there is room left
	// for a word — for the sake of that the floor of the width equals 48.
	assert.ok(STICKY_W.min - 2 * pad(STICKY_W.min) >= 40)
})

// ───────────────────────────── the neighbour from the plus ──────────────────

const SHEET = { x: 0, y: 0, w: 240, h: 240 }
const sq = (n = 240) => ({ w: n, h: n })

test('a neighbour stands across the gap and along the same axis', () => {
	// Four sides — four different places, and not one of them at random: sideways a sheet
	// moves off by its own width plus the gap and holds the top brim, upwards and downwards
	// by its own height plus the gap, and holds the left one.
	const spot = (side: 't' | 'r' | 'b' | 'l') => stickySpot(SHEET, sq(), side, [])
	assert.deepEqual(spot('r'), { x: SHEET.w + STICKY_GAP, y: 0 })
	assert.deepEqual(spot('l'), { x: -(SHEET.w + STICKY_GAP), y: 0 })
	assert.deepEqual(spot('b'), { x: 0, y: SHEET.h + STICKY_GAP })
	assert.deepEqual(spot('t'), { x: 0, y: -(SHEET.h + STICKY_GAP) })
})

test('upwards and leftwards a sheet is laid by its own size, not by a foreign one', () => {
	// The original is stretched by text to 600, the new one will be 240: downwards the gap is
	// counted from the visible brim of the original, and upwards from the height of the new
	// one, otherwise below it a hole of those very 360 pixels of difference would be left.
	const tall = { x: 0, y: 0, w: 600, h: 600 }
	assert.deepEqual(stickySpot(tall, sq(), 'b', []), { x: 0, y: 624 })
	const up = stickySpot(tall, sq(), 't', [])
	assert.deepEqual(up, { x: 0, y: -264 })
	assert.equal(tall.y - (up.y + 240), STICKY_GAP)
	const left = stickySpot(tall, sq(), 'l', [])
	assert.equal(tall.x - (left.x + 240), STICKY_GAP)
})

test('an occupied place is gone round by a neighbour with a step of the gap and does not stand flush', () => {
	// A foreign sheet stands where the neighbour would appear by itself. The candidate crawls
	// with a step of 24 until it moves off the foreign one by at least the gap: 264 → 576.
	const other = { x: 300, y: 0, w: 240, h: 240 }
	const got = stickySpot(SHEET, sq(), 'r', [other])
	assert.deepEqual(got, { x: 576, y: 0 })
	assert.ok(got.x - (other.x + other.w) >= STICKY_GAP)
	// The step is the gap, so the place is a multiple of it from the first candidate.
	assert.equal((got.x - (SHEET.w + STICKY_GAP)) % STICKY_GAP, 0)
})

test('the row stays even: two are in the way, and the third stands behind them across the gap', () => {
	// That is how a row grows if the "plus" is pressed at the first sheet. The first neighbour
	// stood at 264, the second at 528, and 792 is left for the third — exactly one more
	// step of "the width plus the gap", not "flush against the last one".
	const row = [
		{ x: 264, y: 0, w: 240, h: 240 },
		{ x: 528, y: 0, w: 240, h: 240 },
	]
	const got = stickySpot(SHEET, sq(), 'r', row)
	assert.deepEqual(got, { x: 792, y: 0 })
	assert.equal(got.x - (row[1]!.x + row[1]!.w), STICKY_GAP)
})

test('a jammed axis does not cancel a sheet: after all the attempts it stands all the same', () => {
	// A band in which there is no free place at all. The sheet appears
	// at the last place checked: a press with no answer would be worse.
	const wall = [{ x: 250, y: -2000, w: 4000, h: 4000 }]
	const got = stickySpot(SHEET, sq(), 'r', wall)
	assert.equal(STICKY_TRIES, 45)
	assert.deepEqual(got, { x: SHEET.w + STICKY_GAP + STICKY_GAP * (STICKY_TRIES - 1), y: 0 })
})

test('the step of the grid holds the numbers of a sheet, not the other way round', () => {
	// The step of section 8 of the teardown: 24 was chosen not by eye but as the common
	// divisor of what is already on the canvas. The number lives in `view.ts` — it drags
	// the DOM along with it and is not imported into the test, so it is read as text, like
	// the margins in `style.css` above.
	const src = readFileSync(new URL('../src/view.ts', import.meta.url), 'utf8')
	const m = /export const GRID = (\d+)/.exec(src)
	assert.ok(m, 'the step of the grid was not found in view.ts')
	const grid = Number(m![1])
	// The gap to a neighbour is the step of the grid: the neighbour from the "plus" stands on a point by itself.
	assert.equal(grid, STICKY_GAP)
	// And the whole width of a sheet is a multiple of the step — from the floor to the ceiling,
	// together with the step of the buttons "narrower / wider": 240 = 10 × 24, 48 = 2 × 24, 720 = 30 × 24.
	for (const n of [STICKY_W.min, STICKY_W.def, STICKY_W.max, STICKY_W.step]) {
		assert.equal(n % grid, 0, String(n))
	}
	// The place of a neighbour is "the width plus the gap", and it is on the grid too.
	assert.equal((STICKY_W.def + STICKY_GAP) % grid, 0)
	// The former 26 held nothing: the former size of a sheet, 260, lay on them,
	// the present 240 does not. A check so that the number is not brought back in silence.
	assert.notEqual(grid, 26)
})

/*
 * Size by a corner (the teardown, section 8): one corner is pulled, the opposite one
 * stands, the proportions are free, the floor is 48 × 48. The sheet is taken on the grid: 120, 96 — points of the step of 24.
 */
const sheet = { x: 120, y: 96, w: 240, h: 240 }
const lim = { wMin: STICKY_W.min, wMax: STICKY_W.max, hMin: STICKY_H.min, hMax: STICKY_H.max }

test('a corner of a sheet leads two sides, the opposite corner stands', () => {
	// The bottom right by +100, +40. The proportions are not held: a square for a sheet
	// is a default, not a rule.
	assert.deepEqual(sizeByGrip(sheet, 'br', { x: 460, y: 376 }, lim), { x: 120, y: 96, w: 340, h: 280 })
	// The top left: the left and the top brims are movable, the other two stand.
	const tl = sizeByGrip(sheet, 'tl', { x: 72, y: 120 }, lim)
	assert.deepEqual(tl, { x: 72, y: 120, w: 288, h: 216 })
	assert.equal(tl.x + tl.w, sheet.x + sheet.w)
	assert.equal(tl.y + tl.h, sheet.y + sheet.h)
	// The top right leads the top and the right: the left brim and the bottom are in place.
	const tr = sizeByGrip(sheet, 'tr', { x: 456, y: 48 }, lim)
	assert.deepEqual(tr, { x: 120, y: 48, w: 336, h: 288 })
	// The bottom left — mirrored.
	const bl = sizeByGrip(sheet, 'bl', { x: 24, y: 408 }, lim)
	assert.deepEqual(bl, { x: 24, y: 96, w: 336, h: 312 })
})

test('the floor of 48 × 48: a corner led past the opposite one does not drag the sheet along', () => {
	// We pull the bottom right far to the left and up: the box stood on the floor, and the
	// top left corner did not shift — exactly this was measured at theirs.
	assert.deepEqual(sizeByGrip(sheet, 'br', { x: -500, y: -500 }, lim), { x: 120, y: 96, w: 48, h: 48 })
	// And the other way round: the floor holds the bottom right corner still.
	const tl = sizeByGrip(sheet, 'tl', { x: 1000, y: 1000 }, lim)
	assert.deepEqual(tl, { x: 312, y: 288, w: 48, h: 48 })
	assert.equal(tl.x + tl.w, sheet.x + sheet.w)
	assert.equal(tl.y + tl.h, sheet.y + sheet.h)
	assert.equal(lim.wMin, 48)
	assert.equal(lim.hMin, 48)
})

test('the ceiling of the size is the same as of the format: a sheet does not grow past the limits', () => {
	const big = sizeByGrip(sheet, 'br', { x: 9000, y: 9000 }, lim)
	assert.deepEqual(big, { x: 120, y: 96, w: STICKY_W.max, h: STICKY_H.max })
	// For a sheet with an embedded document the height is four times lower — and the handle
	// knows about it the same limit by which the layout stops the growth.
	const embed = sizeByGrip(sheet, 'br', { x: 9000, y: 9000 }, { ...lim, hMax: STICKY_H.embed })
	assert.equal(embed.h, STICKY_H.embed)
	assert.equal(embed.h, 400)
})

test('a fraction of the zoom does not shift a brim that was not touched', () => {
	// A world point on a zoom comes out fractional. The side is rounded, and the movable
	// edge is counted from the still one — so the right brim stays exactly
	// at 360 rather than driving off by a tenth of a pixel.
	const tl = sizeByGrip(sheet, 'tl', { x: 71.6, y: 119.4 }, lim)
	// What is rounded is the side, not the point: 288.4 and 216.6 give 288 and 217, and from
	// them the movable edge stands at 72 and 119 — where it meets the still one.
	assert.deepEqual(tl, { x: 72, y: 119, w: 288, h: 217 })
	assert.equal(tl.x + tl.w, 360)
	assert.equal(tl.y + tl.h, 336)
	assert.ok(Number.isInteger(tl.w) && Number.isInteger(tl.h))
})

test('a brim leads one side, the second is not computed at all', () => {
	// The right brim is led rightwards and downwards as well — downwards the hand
	// went by accident, and that must not touch the height.
	assert.deepEqual(sizeByGrip(sheet, 'r', { x: 460, y: 999 }, lim), { x: 120, y: 96, w: 340, h: 240 })
	// The left one: the width grows leftwards, the right brim stands at 360.
	const l = sizeByGrip(sheet, 'l', { x: 72, y: 0 }, lim)
	assert.deepEqual(l, { x: 72, y: 96, w: 288, h: 240 })
	assert.equal(l.x + l.w, sheet.x + sheet.w)
	// The bottom and the top are the same thing along the other axis.
	assert.deepEqual(sizeByGrip(sheet, 'b', { x: -999, y: 376 }, lim), { x: 120, y: 96, w: 240, h: 280 })
	const t = sizeByGrip(sheet, 't', { x: 999, y: 120 }, lim)
	assert.deepEqual(t, { x: 120, y: 120, w: 240, h: 216 })
	assert.equal(t.y + t.h, sheet.y + sheet.h)
})

test('a brim has the same floor and ceiling as a corner', () => {
	// A brim led past the opposite one stands on the floor, and the sheet does
	// not travel: the fixed side holds the place.
	const l = sizeByGrip(sheet, 'l', { x: 9000, y: 0 }, lim)
	assert.deepEqual(l, { x: 312, y: 96, w: STICKY_W.min, h: 240 })
	assert.equal(l.x + l.w, sheet.x + sheet.w)
	assert.deepEqual(sizeByGrip(sheet, 'b', { x: 0, y: 9000 }, lim), {
		x: 120,
		y: 96,
		w: 240,
		h: STICKY_H.max,
	})
})

test('the preview of a neighbour and the creation itself take the place by one function', () => {
	// `app.ts` cannot be imported without the DOM, so it is read as text — by the same
	// trick by which the step of the grid is verified.
	const src = readFileSync(new URL('../src/app.ts', import.meta.url), 'utf8')
	// The rule of the place is one for the two: `stickySpot` is called from exactly one place.
	// For the showing and the press to diverge there would have to be a second call — and there is none.
	assert.equal(src.match(/stickySpot\(/g)?.length, 1)
	// And that place is `nextSheet`: the declaration plus two references, the showing and the creation.
	assert.match(src, /function nextSheet\(/)
	assert.equal(src.match(/\bnextSheet\(/g)?.length, 3)
})
