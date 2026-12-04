import assert from 'node:assert/strict'
import { test } from 'node:test'
import { docName, renderBlocks, renderInline, safeHref, stripLink, toggleWrap } from '../src/inline.ts'
import { History } from '../src/history.ts'
import { parseDoc, serializeDoc } from '../src/md.ts'
import { PALETTE, colorFromFill, swatchOf } from '../src/palette.ts'

// ───────────────────────────── a link to a neighbouring document ─────────────

test('a link to a document: a bare .md name is ours, everything else is not', () => {
	assert.equal(docName('Parsing.md'), 'Parsing')
	assert.equal(docName('./Parsing.md'), 'Parsing')
	// Not ours: a scheme, a path, an anchor, a query — none of that leads into the library.
	assert.equal(docName('https://example.com/a.md'), '')
	assert.equal(docName('/docs/a.md'), '')
	assert.equal(docName('a.md#chapter'), '')
	assert.equal(docName('a.html'), '')
	assert.equal(docName('#anchor'), '')
})

test('a link to a document is drawn with no address', () => {
	// A miss of the handler with an address would take the browser off the page
	// together with an unsaved edit; with no address there is nowhere to go.
	const out = renderInline('[to the parsing](Parsing.md)')
	assert.equal(out, '<a class="mm-doc" data-doc="Parsing">to the parsing</a>')
	assert.doesNotMatch(out, /href/)
})

test('a name with a space gets through: %20 in the file, a space in the library', () => {
	// A space inside round brackets tears the link apart — it is seen neither by
	// our markup nor by GitHub — so into the file it goes as %20. Going back, the
	// name of the document has to come out rather than "Project%20launch".
	assert.equal(docName('Project%20launch.md'), 'Project launch')
	assert.equal(
		renderInline('[a branch](Project%20launch.md)'),
		'<a class="mm-doc" data-doc="Project launch">a branch</a>'
	)
	// A lonely per cent is not a sequence: the link stays a link.
	assert.equal(docName('100%.md'), '100%')
})

test('an Obsidian wiki link leads to the same place', () => {
	assert.equal(renderInline('[[Parsing]]'), '<a class="mm-doc" data-doc="Parsing">Parsing</a>')
	assert.equal(renderInline('[[Parsing|here]]'), '<a class="mm-doc" data-doc="Parsing">here</a>')
})

test('an ordinary link stayed ordinary', () => {
	const out = renderInline('[outwards](https://example.com)')
	assert.match(out, /target="_blank"/)
	assert.doesNotMatch(out, /mm-doc/)
})

// ───────────────────────────── the markup in a caption ───────────────────────

test('the markup: the HTML is escaped before anything else', () => {
	// The text of a node comes out of the file and gets into the markup of the
	// page, so this is not cosmetics but a boundary of trust.
	const out = renderInline('<img src=x onerror=alert(1)>')
	assert.match(out, /&lt;img/)
	assert.doesNotMatch(out, /<img/)
})

test('the markup: the strokes', () => {
	assert.equal(renderInline('**bold**'), '<b>bold</b>')
	assert.equal(renderInline('*italic*'), '<i>italic</i>')
	assert.equal(renderInline('`code`'), '<code>code</code>')
	assert.equal(renderInline('~~away~~'), '<s>away</s>')
})

test('the markup: a picture stays a picture and a link a link', () => {
	// The difference is one exclamation mark, and a parsing as a link would eat the tail.
	assert.equal(
		renderInline('![a diagram](https://a.b/x.png)'),
		'<img class="mm-img" src="https://a.b/x.png" alt="a diagram" />'
	)
	assert.match(renderInline('[text](https://a.b)'), /^<a href="https:\/\/a\.b"/)
})

test('the markup: a picture with a foreign scheme of address stays text', () => {
	// The same boundary of trust as at the links: only what leads outwards in the
	// ordinary way gets into the markup.
	assert.equal(renderInline('![x](javascript:alert(1))'), '![x](javascript:alert(1))')
})

test('the markup: inside code the asterisks are not markup', () => {
	assert.equal(renderInline('`a*b*c`'), '<code>a*b*c</code>')
})

test('the links: only safe schemes lead outwards', () => {
	assert.equal(safeHref('https://a.b'), true)
	assert.equal(safeHref('http://a.b'), true)
	assert.equal(safeHref('mailto:a@b'), true)
	assert.equal(safeHref('/inside'), true)
	assert.equal(safeHref('javascript:alert(1)'), false)
	assert.equal(safeHref('data:text/html,x'), false)
	assert.equal(safeHref('  JaVaScRiPt:alert(1)'), false)
})

test('the links: a dangerous one turns into ordinary text rather than a link', () => {
	const out = renderInline('[a click](javascript:alert(1))')
	assert.doesNotMatch(out, /href/)
	assert.match(out, /a click/)
})

test('the links: an ordinary one becomes a link with the window guarded', () => {
	const out = renderInline('[a doc](https://a.b/c)')
	assert.match(out, /<a href="https:\/\/a\.b\/c"/)
	assert.match(out, /rel="noopener noreferrer"/)
})

test('the links: the parsing back into the text and the address', () => {
	assert.deepEqual(stripLink('[a name](https://a.b)'), { text: 'a name', href: 'https://a.b' })
	assert.equal(stripLink('simply text'), null)
	assert.equal(stripLink('[not](a link) with a tail'), null)
})

test('the wrapping: a second attempt takes the markup off', () => {
	assert.equal(toggleWrap('a word', '**'), '**a word**')
	assert.equal(toggleWrap('**a word**', '**'), 'a word')
	assert.equal(toggleWrap('  a word  ', '**'), '**a word**', 'the spaces at the brims have to be cut')
	assert.equal(toggleWrap('~~a word~~', '~~'), 'a word')
	// Inside it is empty — there is nothing to take off: wrapping is safer than
	// leaving a node with no text, one like that is not accepted at a save anyway.
	assert.equal(toggleWrap('****', '**'), '********')
})

// ───────────────────────────── the palette ───────────────────────────────────

test('the palette: the name of a colour goes into the file and back', () => {
	for (const name of Object.keys(PALETTE)) {
		const sw = swatchOf(name)!
		assert.equal(colorFromFill(sw.fill, sw.stroke), name, `the colour ${name} was not recognised back`)
	}
})

test('the palette: an arbitrary hex is kept as it is', () => {
	const sw = swatchOf('#123456')!
	assert.equal(sw.stroke, '#123456')
	assert.equal(colorFromFill(sw.fill, sw.stroke), '#123456')
})

test('the palette: the fill is translucent, the stroke at full strength', () => {
	// One colour does not give 3:1 against the light and the dark paper at once,
	// so the fill is mixed with the one underneath it.
	for (const sw of Object.values(PALETTE)) {
		assert.equal(sw.fill.length, 9, `the fill ${sw.fill} with no transparency`)
		assert.equal(sw.stroke.length, 7, `the stroke ${sw.stroke} with transparency`)
	}
})

// ───────────────────────────── the history ───────────────────────────────────

test('the history: an undo brings the past text back', () => {
	const h = new History()
	const doc = parseDoc('# t\n\n- a\n')
	h.push(doc)
	doc.blocks[0]!.root!.children[0]!.text = 'b'
	const back = h.undo(doc)!.doc
	assert.equal(back.blocks[0]!.root!.children[0]!.text, 'a')
	assert.equal(h.canRedo, true)
	const fwd = h.redo(back)!.doc
	assert.equal(fwd.blocks[0]!.root!.children[0]!.text, 'b')
})

test('the history: identical snapshots do not pile up', () => {
	const h = new History()
	const doc = parseDoc('# t\n\n- a\n')
	h.push(doc)
	h.push(doc)
	h.push(doc)
	assert.equal(h.canUndo, true)
	h.undo(doc)
	assert.equal(h.canUndo, false, 'empty steps littered the history')
})

test('the history: edits of one text that go in a row are one step', () => {
	const h = new History()
	const doc = parseDoc('# t\n\n- a\n')
	const node = doc.blocks[0]!.root!.children[0]!
	h.push(doc, 'text:1')
	node.text = 'ab'
	h.push(doc, 'text:1')
	node.text = 'abc'
	h.push(doc, 'text:1')
	h.undo(doc)
	assert.equal(h.canUndo, false, 'the typing broke into several steps')
})

test('the history: a snapshot is the markdown itself', () => {
	// The source of truth is the text of the file, so a rollback cannot diverge from it.
	const h = new History()
	const doc = parseDoc('# t\n\n- a\n  - b\n')
	h.push(doc)
	doc.blocks[0]!.root!.children[0]!.children.length = 0
	const back = h.undo(doc)!.doc
	assert.equal(serializeDoc(back).includes('  - b'), true)
})

test('the history: a step carries the text of a library document too', () => {
	// An edit of a window sheet goes into another file, and the canvas is the same
	// to the letter: a step by the snapshot alone would be dropped as a repeat, and
	// the undo would have nothing to bring the document back by.
	const h = new History()
	const doc = parseDoc('# t\n\n> <!-- mm: kind=sticky embed=yes -->\n> [A doc](a-doc.md)\n')
	h.push(doc, undefined, { id: 'd1', before: '# A doc\n\nwas', after: '# A doc\n\nbecame' })
	assert.equal(h.canUndo, true, 'the step fell away although the document had changed')
	const back = h.undo(doc)!
	assert.equal(back.lib?.before, '# A doc\n\nwas')
	// The redo carries the same document: the other side of the step.
	const fwd = h.redo(back.doc)!
	assert.equal(fwd.lib?.after, '# A doc\n\nbecame')
})

test('the history: a step with a document does not merge with a neighbour', () => {
	// Two edits of one sheet in a row are two writings into a file, and one step
	// would bring back only the half of them.
	const h = new History()
	const doc = parseDoc('# t\n\n- a\n')
	h.push(doc, 'text:1', { id: 'd1', before: 'one', after: 'two' })
	h.push(doc, 'text:1', { id: 'd1', before: 'two', after: 'three' })
	assert.equal(h.undo(doc)!.lib?.before, 'two')
	assert.equal(h.undo(doc)!.lib?.before, 'one')
})

// ───────────────────────────── the highlight and the sizes ───────────────────

test('==highlighted== becomes a marker', () => {
	assert.equal(renderInline('before ==important== after'), 'before <mark>important</mark> after')
})

test('a single = does not become a marker', () => {
	assert.equal(renderInline('a = b'), 'a = b')
	assert.equal(renderInline('x == y'), 'x == y')
})

test('a picture as a tag takes the sizes, and only them', () => {
	const out = renderInline('<img src="https://e.com/a.png" width="120" height="80" alt="A logo">')
	assert.match(out, /src="https:\/\/e\.com\/a\.png"/)
	assert.match(out, /width="120"/)
	assert.match(out, /height="80"/)
	assert.match(out, /alt="A logo"/)
})

test('at a picture as a tag the foreign attributes are thrown away', () => {
	// We let the single tag through for the sake of the sizes — so exactly four
	// attributes have to be let through, otherwise it is a hole into the page.
	const out = renderInline('<img src="/a.png" onerror="alert(1)" style="position:fixed">')
	assert.ok(!out.includes('onerror'), out)
	assert.ok(!out.includes('style'), out)
})

test('at a picture as a tag the size is only a number', () => {
	const out = renderInline('<img src="/a.png" width="100%" height="8x">')
	assert.ok(!out.includes('width'), out)
	assert.ok(!out.includes('height'), out)
})

test('a picture as a tag with a foreign scheme stays text', () => {
	const out = renderInline('<img src="javascript:alert(1)">')
	assert.ok(!out.includes('<img'), out)
})

// ───────────────────────────── the block markup ──────────────────────────────

test('the blocks: a heading, a list, a paragraph', () => {
	const h = renderBlocks('### Marketing\n- one\n- two\n\na paragraph')
	assert.match(h, /<div class="mm-h" data-l="3">Marketing<\/div>/)
	assert.match(h, /<ul><li>one<\/li><li>two<\/li><\/ul>/)
	assert.match(h, /<div class="mm-p">a paragraph<\/div>/)
})

test('consecutive lines are one paragraph with breaks, not a paragraph a line', () => {
	// The difference is visible to the eye: between paragraphs there is a gap,
	// between the lines of one only the leading. While every line was a
	// paragraph, a sheet displayed at a step of 40 where editing the same text
	// ran at 36.
	assert.equal(
		renderBlocks('Hello\nhow are you?\n1'),
		'<div class="mm-p">Hello<br>how are you?<br>1</div>'
	)
})

test('a blank line ends the paragraph', () => {
	assert.equal(renderBlocks('one\n\ntwo'), '<div class="mm-p">one</div><div class="mm-p">two</div>')
})

test('a nested list lies INSIDE its own item', () => {
	// The main property: the second level is a child of the item rather than its
	// neighbour. A neighbour would look the same while a list has no numbering,
	// and would diverge at the very first `<ol>`.
	const h = renderBlocks('1. one\n2. two\n   1. nested\n3. three')
	assert.match(h, /<li>two<ol start="1"><li>nested<\/li><\/ol><\/li>/)
	// The nested one closed together with its item, and only then came "three".
	assert.match(h, /<\/ol><\/li><li>three<\/li><\/ol>$/)
})

test('the numbering begins with the number that is written', () => {
	assert.match(renderBlocks('5. the fifth'), /<ol start="5">/)
})

test('the same indent with another marker is another list', () => {
	const h = renderBlocks('- a bullet\n1. a number')
	assert.match(h, /<\/ul><ol start="1">/)
})

test('the markup inside an item stays inline', () => {
	assert.match(renderBlocks('- **boldly** and `code`'), /<li><b>boldly<\/b> and <code>code<\/code><\/li>/)
})

test('an indented line continues the item rather than beginning a paragraph', () => {
	const h = renderBlocks('- an item\n  a continuation')
	assert.match(h, /<div class="mm-cont">a continuation<\/div>/)
	assert.ok(!h.includes('mm-p'), h)
})

test('the tags in the text of a sticky do not get through to the page', () => {
	// The body of a sticky gets into the markup of the page, and the path here is
	// the same as at the caption of a node: first the escaping, then our own tags.
	const h = renderBlocks('- <img src=x onerror=alert(1)>')
	assert.ok(!h.includes('<img'), h)
	assert.match(h, /&lt;img/)
})

test('an empty text gives empty markup', () => {
	assert.equal(renderBlocks(''), '')
	assert.equal(renderBlocks('\n\n'), '')
})

test('all the tags of the lists are closed', () => {
	const h = renderBlocks('- a\n  - b\n    - c\n- d')
	const open = (h.match(/<ul>/g) ?? []).length
	const close = (h.match(/<\/ul>/g) ?? []).length
	assert.equal(open, close)
	assert.equal((h.match(/<li>/g) ?? []).length, (h.match(/<\/li>/g) ?? []).length)
})
