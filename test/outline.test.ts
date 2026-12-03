import assert from 'node:assert/strict'
import { test } from 'node:test'
import { outlineToMarkdown, parseOutline, toOpml, unxml } from '../src/outline.ts'

const OPML = `<?xml version="1.0"?>
<opml version="2.0">
	<head><title>План</title></head>
	<body>
		<outline text="Продукт">
			<outline text="Что решаем"/>
			<outline text="Для кого"/>
		</outline>
		<outline text="Разработка"/>
	</body>
</opml>`

const FREEMIND = `<map version="1.0.1">
	<node TEXT="Карта">
		<node TEXT="Первая">
			<node TEXT="Вложенная"/>
		</node>
		<node TEXT="Вторая"/>
	</node>
</map>`

test('OPML читается деревом', () => {
	const r = parseOutline(OPML)
	assert.equal(r.length, 2)
	assert.equal(r[0]!.text, 'Продукт')
	assert.deepEqual(r[0]!.kids.map((k) => k.text), ['Что решаем', 'Для кого'])
	assert.equal(r[1]!.kids.length, 0)
})

test('FreeMind читается тем же проходом', () => {
	// Разница между форматами — имя тега и регистр атрибута, больше ничего.
	const r = parseOutline(FREEMIND)
	assert.equal(r.length, 1)
	assert.equal(r[0]!.text, 'Карта')
	assert.deepEqual(r[0]!.kids.map((k) => k.text), ['Первая', 'Вторая'])
	assert.equal(r[0]!.kids[0]!.kids[0]!.text, 'Вложенная')
})

test('сущности XML разворачиваются, числовые тоже', () => {
	assert.equal(unxml('a &amp; b &lt;c&gt; &quot;d&quot;'), 'a & b <c> "d"')
	assert.equal(unxml('перенос&#10;строки'), 'перенос\nстроки')
	assert.equal(unxml('&#x41;'), 'A')
	// Незнакомую сущность не выдумываем.
	assert.equal(unxml('&такой;нет'), '&такой;нет')
})

test('план превращается в список markdown', () => {
	assert.equal(
		outlineToMarkdown(parseOutline(OPML), 'План'),
		['# План', '', '- Продукт', '  - Что решаем', '  - Для кого', '- Разработка', ''].join('\n')
	)
})

test('перенос строки в подписи не рвёт список', () => {
	// В FreeMind подпись бывает многострочной, а пункт списка — нет.
	const md = outlineToMarkdown(parseOutline('<node TEXT="две&#10;строки"/>'))
	assert.equal(md.split('\n').filter((l) => l.startsWith('-')).length, 1)
	assert.match(md, /- две строки/)
})

test('узел без подписи пропускается, а дети поднимаются на его место', () => {
	// Пункт без текста неотличим от пустой строки и рвёт список; но ветвь
	// под ним — данные, и терять её из-за пустого родителя нельзя.
	const md = outlineToMarkdown(parseOutline('<outline text=""><outline text="сирота"/></outline>'))
	assert.match(md, /^- сирота$/m)
	assert.ok(!md.split('\n').some((l) => l.trim() === '-'), md)
})

test('OPML собирается обратно и читается собой же', () => {
	const roots = parseOutline(OPML)
	const back = parseOutline(toOpml('План', roots))
	assert.deepEqual(back, roots)
})

test('в OPML экранируются кавычки и угловые скобки', () => {
	const xml = toOpml('t', [{ text: 'a & b <c> "d"', kids: [] }])
	assert.match(xml, /text="a &amp; b &lt;c&gt; &quot;d&quot;"/)
	assert.equal(parseOutline(xml)[0]!.text, 'a & b <c> "d"')
})

test('чужие теги вокруг дерева не мешают', () => {
	const r = parseOutline('<opml><body><!-- note --><outline text="раз"/></body></opml>')
	assert.deepEqual(r.map((n) => n.text), ['раз'])
})
