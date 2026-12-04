import assert from 'node:assert/strict'
import { test } from 'node:test'
import { outlineToMarkdown, parseOutline, toOpml, unxml } from '../src/outline.ts'

const OPML = `<?xml version="1.0"?>
<opml version="2.0">
	<head><title>Outline</title></head>
	<body>
		<outline text="Product">
			<outline text="What we solve"/>
			<outline text="For whom"/>
		</outline>
		<outline text="Development"/>
	</body>
</opml>`

const FREEMIND = `<map version="1.0.1">
	<node TEXT="Map">
		<node TEXT="First">
			<node TEXT="Nested"/>
		</node>
		<node TEXT="Second"/>
	</node>
</map>`

test('OPML is read as a tree', () => {
	const r = parseOutline(OPML)
	assert.equal(r.length, 2)
	assert.equal(r[0]!.text, 'Product')
	assert.deepEqual(r[0]!.kids.map((k) => k.text), ['What we solve', 'For whom'])
	assert.equal(r[1]!.kids.length, 0)
})

test('FreeMind is read by the same pass', () => {
	// The difference between the formats is the tag's name and the attribute's case.
	const r = parseOutline(FREEMIND)
	assert.equal(r.length, 1)
	assert.equal(r[0]!.text, 'Map')
	assert.deepEqual(r[0]!.kids.map((k) => k.text), ['First', 'Second'])
	assert.equal(r[0]!.kids[0]!.kids[0]!.text, 'Nested')
})

test('XML entities are expanded, numeric ones too', () => {
	assert.equal(unxml('a &amp; b &lt;c&gt; &quot;d&quot;'), 'a & b <c> "d"')
	assert.equal(unxml('a line&#10;break'), 'a line\nbreak')
	assert.equal(unxml('&#x41;'), 'A')
	// An unfamiliar entity we do not invent.
	assert.equal(unxml('&nosuch;here'), '&nosuch;here')
})

test('an outline turns into a markdown list', () => {
	assert.equal(
		outlineToMarkdown(parseOutline(OPML), 'Outline'),
		['# Outline', '', '- Product', '  - What we solve', '  - For whom', '- Development', ''].join('\n')
	)
})

test('a line break in a label does not tear the list', () => {
	// In FreeMind a label is sometimes multi-line, while a list item is not.
	const md = outlineToMarkdown(parseOutline('<node TEXT="two&#10;lines"/>'))
	assert.equal(md.split('\n').filter((l) => l.startsWith('-')).length, 1)
	assert.match(md, /- two lines/)
})

test('a node without a label is skipped, the children rise to its place', () => {
	// An item without text is indistinguishable from an empty line and tears the
	// list; but the branch under it is data, and must not be lost to an empty parent.
	const md = outlineToMarkdown(parseOutline('<outline text=""><outline text="orphan"/></outline>'))
	assert.match(md, /^- orphan$/m)
	assert.ok(!md.split('\n').some((l) => l.trim() === '-'), md)
})

test('OPML is assembled back and read by itself', () => {
	const roots = parseOutline(OPML)
	const back = parseOutline(toOpml('Outline', roots))
	assert.deepEqual(back, roots)
})

test('in OPML quotes and angle brackets are escaped', () => {
	const xml = toOpml('t', [{ text: 'a & b <c> "d"', kids: [] }])
	assert.match(xml, /text="a &amp; b &lt;c&gt; &quot;d&quot;"/)
	assert.equal(parseOutline(xml)[0]!.text, 'a & b <c> "d"')
})

test('foreign tags around the tree do not hinder', () => {
	const r = parseOutline('<opml><body><!-- note --><outline text="one"/></body></opml>')
	assert.deepEqual(r.map((n) => n.text), ['one'])
})
