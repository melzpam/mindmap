import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseDoc, serializeDoc, STICKY_H } from '../src/md.ts'
import { renderBlocks, safeHref, safeSrc } from '../src/inline.ts'
import { panelSlots, type Sel } from '../src/panel.ts'

/*
 * A picture as an object on the canvas. It is a sticky with the paper taken off
 * it, so what is tested here is exactly the difference between the two: the value
 * in the marker, the ceiling on the height, the address the markup lets through,
 * and the panel that has lost what the paper had.
 */

// A real `data:` row, only short: eight bytes of a webp header are enough for
// every rule here, and a whole picture in a test would say nothing more.
const PIC = 'data:image/webp;base64,UklGRgoAAABXRUJQ'

const doc = (...lines: string[]) => parseDoc(lines.join('\n'))
const sel = (over: Partial<Sel>): Sel => ({ kind: 'sticky', count: 1, manual: false, coarse: false, ...over })

test('kind=image is a sticky, and it is marked as a picture', () => {
	const d = doc('# t', '', `> <!-- mm: kind=image at=120,-40 w=360 h=240 -->`, `> ![A whiteboard](${PIC})`)
	const b = d.blocks[0]!
	assert.equal(b.kind, 'sticky')
	assert.equal(b.picture, true)
	assert.deepEqual(b.at, { x: 120, y: -40 })
	assert.equal(b.width, 360)
	assert.equal(b.height, 240)
	// The name is the alt: the row itself is base64 and would say nothing.
	assert.equal(b.title, 'A whiteboard')
	assert.deepEqual(d.warnings, [])
})

test('a picture goes round the circle without losses', () => {
	const src = ['# t', '', '> <!-- mm: kind=image at=120,-40 w=360 h=240 -->', `> ![A whiteboard](${PIC})`].join('\n')
	assert.equal(serializeDoc(parseDoc(src)).trim(), src.trim())
})

test('a picture without an alt still has a name', () => {
	const d = doc('# t', '', '> <!-- mm: kind=image at=0,0 w=200 h=200 -->', `> ![](${PIC})`)
	assert.equal(d.blocks[0]!.title, 'A picture')
})

test("the sheet's ceiling does not apply to a picture", () => {
	const tall = (kind: string) =>
		doc('# t', '', `> <!-- mm: kind=${kind} at=0,0 w=400 h=2400 -->`, '> body').blocks[0]!.height
	// A sheet is cut down because text that does not fit goes on growing; a picture
	// has a size of its own and is left with it.
	assert.equal(tall('sticky'), STICKY_H.max)
	assert.equal(tall('image'), 2400)
	// Its own ceiling is still there: four screens of one object is not a canvas.
	const huge = doc('# t', '', '> <!-- mm: kind=image at=0,0 w=400 h=99999 -->', '> body')
	assert.equal(huge.blocks[0]!.height, STICKY_H.picture)
	assert.ok(STICKY_H.picture > STICKY_H.max)
})

test('a picture lying in the file gets into the markup; a page does not', () => {
	assert.ok(safeSrc(PIC))
	assert.ok(safeSrc('https://example.com/a.png'))
	// The whole point of naming the type: a `data:` row may be a page too.
	assert.ok(!safeSrc('data:text/html;base64,PHNjcmlwdD4='))
	assert.ok(!safeSrc('data:image/svg+xml;base64,PHN2Zz4='))
	assert.ok(!safeSrc('javascript:alert(1)'))
	// A link's address is not widened by this: an address there is read by a person.
	assert.ok(!safeHref(PIC))
})

test("a picture's body is rendered as a picture rather than as a row of text", () => {
	const html = renderBlocks(`![A whiteboard](${PIC})`)
	assert.match(html, /<img class="mm-img" src="data:image\/webp;base64,/)
	assert.match(html, /alt="A whiteboard"/)
	// And a page in the same place stays text: the row is left as it was written.
	assert.ok(!renderBlocks('![x](data:text/html;base64,PHA+)').includes('<img'))
})

test('the panel of a picture has lost what the paper had', () => {
	const pic = panelSlots(sel({ picture: true }))
	const sheet = panelSlots(sel({}))
	for (const gone of ['edit', 'fold:color', 'size', 'size-', 'size+', 'fold:doc', 'narrower', 'wider']) {
		assert.ok(sheet.includes(gone), `the sheet has ${gone}`)
		assert.ok(!pic.includes(gone), `a picture has no ${gone}`)
	}
	// What is left is what the object has and the paper never gave it.
	assert.deepEqual(pic, ['dup', 'del'])
})
