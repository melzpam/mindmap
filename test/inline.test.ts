import assert from 'node:assert/strict'
import { test } from 'node:test'
import { docName, escapeHtml, renderBlocks, renderInline, safeHref, stripLink, toggleWrap } from '../src/inline.ts'
import { History } from '../src/history.ts'
import { parseDoc, serializeDoc } from '../src/md.ts'
import { PALETTE, colorFromFill, swatchOf } from '../src/palette.ts'

// ───────────────────────── ссылка на соседний документ ──────────────────────

test('ссылка на документ: голое имя .md — свой, всё остальное чужое', () => {
	assert.equal(docName('Разбор.md'), 'Разбор')
	assert.equal(docName('./Разбор.md'), 'Разбор')
	// Чужое: схема, путь, якорь, запрос — всё это ведёт не в библиотеку.
	assert.equal(docName('https://example.com/a.md'), '')
	assert.equal(docName('/docs/a.md'), '')
	assert.equal(docName('a.md#глава'), '')
	assert.equal(docName('a.html'), '')
	assert.equal(docName('#якорь'), '')
})

test('ссылка на документ рисуется без адреса', () => {
	// Промах обработчика с адресом увёл бы браузер со страницы вместе
	// с несохранённой правкой; без адреса уходить некуда.
	const out = renderInline('[к разбору](Разбор.md)')
	assert.equal(out, '<a class="mm-doc" data-doc="Разбор">к разбору</a>')
	assert.doesNotMatch(out, /href/)
})

test('имя с пробелом доезжает: в файле %20, в библиотеке пробел', () => {
	// Пробел внутри круглых скобок разрывает ссылку — её не видит ни наша
	// разметка, ни GitHub, — поэтому в файл он уходит как %20. Обратно должно
	// получаться имя документа, а не «Запуск%20проекта».
	assert.equal(docName('Запуск%20проекта.md'), 'Запуск проекта')
	assert.equal(
		renderInline('[ветка](Запуск%20проекта.md)'),
		'<a class="mm-doc" data-doc="Запуск проекта">ветка</a>'
	)
	// Одинокий процент — не последовательность: ссылка остаётся ссылкой.
	assert.equal(docName('100%.md'), '100%')
})

test('вики-ссылка Obsidian ведёт туда же', () => {
	assert.equal(renderInline('[[Разбор]]'), '<a class="mm-doc" data-doc="Разбор">Разбор</a>')
	assert.equal(renderInline('[[Разбор|сюда]]'), '<a class="mm-doc" data-doc="Разбор">сюда</a>')
})

test('обычная ссылка осталась обычной', () => {
	const out = renderInline('[наружу](https://example.com)')
	assert.match(out, /target="_blank"/)
	assert.doesNotMatch(out, /mm-doc/)
})

// ───────────────────────────── разметка в подписи ────────────────────────────

test('разметка: HTML экранируется раньше всего', () => {
	// Текст узла приходит из файла и попадает в разметку страницы,
	// поэтому это не косметика, а граница доверия.
	const out = renderInline('<img src=x onerror=alert(1)>')
	assert.match(out, /&lt;img/)
	assert.doesNotMatch(out, /<img/)
})

test('разметка: начертания', () => {
	assert.equal(renderInline('**жирный**'), '<b>жирный</b>')
	assert.equal(renderInline('*курсив*'), '<i>курсив</i>')
	assert.equal(renderInline('`код`'), '<code>код</code>')
	assert.equal(renderInline('~~долой~~'), '<s>долой</s>')
})

test('разметка: картинка остаётся картинкой, а ссылка ссылкой', () => {
	// Отличие в одном восклицательном знаке, и разбор ссылкой съедал бы хвост.
	assert.equal(
		renderInline('![схема](https://a.b/x.png)'),
		'<img class="mm-img" src="https://a.b/x.png" alt="схема" />'
	)
	assert.match(renderInline('[текст](https://a.b)'), /^<a href="https:\/\/a\.b"/)
})

test('разметка: картинка с чужой схемой адреса остаётся текстом', () => {
	// Та же граница доверия, что и у ссылок: в разметку попадает только то,
	// что ведёт наружу обычным способом.
	assert.equal(renderInline('![x](javascript:alert(1))'), '![x](javascript:alert(1))')
})

test('разметка: внутри кода звёздочки не разметка', () => {
	assert.equal(renderInline('`a*b*c`'), '<code>a*b*c</code>')
})

test('ссылки: наружу ведут только безопасные схемы', () => {
	assert.equal(safeHref('https://a.b'), true)
	assert.equal(safeHref('http://a.b'), true)
	assert.equal(safeHref('mailto:a@b'), true)
	assert.equal(safeHref('/внутри'), true)
	assert.equal(safeHref('javascript:alert(1)'), false)
	assert.equal(safeHref('data:text/html,x'), false)
	assert.equal(safeHref('  JaVaScRiPt:alert(1)'), false)
})

test('ссылки: опасная превращается в обычный текст, а не в ссылку', () => {
	const out = renderInline('[клик](javascript:alert(1))')
	assert.doesNotMatch(out, /href/)
	assert.match(out, /клик/)
})

test('ссылки: обычная становится ссылкой с защитой окна', () => {
	const out = renderInline('[док](https://a.b/c)')
	assert.match(out, /<a href="https:\/\/a\.b\/c"/)
	assert.match(out, /rel="noopener noreferrer"/)
})

test('ссылки: разбор обратно в текст и адрес', () => {
	assert.deepEqual(stripLink('[имя](https://a.b)'), { text: 'имя', href: 'https://a.b' })
	assert.equal(stripLink('просто текст'), null)
	assert.equal(stripLink('[не](ссылка) с хвостом'), null)
})

test('обёртка: вторая попытка снимает разметку', () => {
	assert.equal(toggleWrap('слово', '**'), '**слово**')
	assert.equal(toggleWrap('**слово**', '**'), 'слово')
	assert.equal(toggleWrap('  слово  ', '**'), '**слово**', 'пробелы по краям должны срезаться')
	assert.equal(toggleWrap('~~слово~~', '~~'), 'слово')
	// Внутри пусто — снимать нечего: обернуть безопаснее, чем оставить узел
	// без текста, такой всё равно не примется при сохранении правки.
	assert.equal(toggleWrap('****', '**'), '********')
})

// ───────────────────────────── палитра ───────────────────────────────────────

test('палитра: имя цвета ходит в файл и обратно', () => {
	for (const name of Object.keys(PALETTE)) {
		const sw = swatchOf(name)!
		assert.equal(colorFromFill(sw.fill, sw.stroke), name, `цвет ${name} не узнался обратно`)
	}
})

test('палитра: произвольный hex сохраняется как есть', () => {
	const sw = swatchOf('#123456')!
	assert.equal(sw.stroke, '#123456')
	assert.equal(colorFromFill(sw.fill, sw.stroke), '#123456')
})

test('палитра: заливка полупрозрачна, обводка в полную силу', () => {
	// Один цвет не даёт 3:1 против светлой и тёмной бумаги сразу, поэтому
	// заливка смешивается с той, что под ней.
	for (const sw of Object.values(PALETTE)) {
		assert.equal(sw.fill.length, 9, `заливка ${sw.fill} без прозрачности`)
		assert.equal(sw.stroke.length, 7, `обводка ${sw.stroke} с прозрачностью`)
	}
})

// ───────────────────────────── история ──────────────────────────────────────

test('история: отмена возвращает прошлый текст', () => {
	const h = new History()
	const doc = parseDoc('# t\n\n- a\n')
	h.push(doc)
	doc.blocks[0]!.root!.children[0]!.text = 'б'
	const back = h.undo(doc)!
	assert.equal(back.blocks[0]!.root!.children[0]!.text, 'a')
	assert.equal(h.canRedo, true)
	const fwd = h.redo(back)!
	assert.equal(fwd.blocks[0]!.root!.children[0]!.text, 'б')
})

test('история: одинаковые снимки не копятся', () => {
	const h = new History()
	const doc = parseDoc('# t\n\n- a\n')
	h.push(doc)
	h.push(doc)
	h.push(doc)
	assert.equal(h.canUndo, true)
	h.undo(doc)
	assert.equal(h.canUndo, false, 'пустые шаги засорили историю')
})

test('история: подряд идущие правки одного текста — один шаг', () => {
	const h = new History()
	const doc = parseDoc('# t\n\n- a\n')
	const node = doc.blocks[0]!.root!.children[0]!
	h.push(doc, 'text:1')
	node.text = 'ab'
	h.push(doc, 'text:1')
	node.text = 'abc'
	h.push(doc, 'text:1')
	h.undo(doc)
	assert.equal(h.canUndo, false, 'набор текста разбился на несколько шагов')
})

test('история: снимок — это сам markdown', () => {
	// Источник правды — текст файла, поэтому откат не может с ним разойтись.
	const h = new History()
	const doc = parseDoc('# t\n\n- a\n  - b\n')
	h.push(doc)
	doc.blocks[0]!.root!.children[0]!.children.length = 0
	const back = h.undo(doc)!
	assert.equal(serializeDoc(back).includes('  - b'), true)
})

// ───────────────────────── выделение и размеры ───────────────────────────────

test('==выделенный== становится маркером', () => {
	assert.equal(renderInline('до ==важное== после'), 'до <mark>важное</mark> после')
})

test('одиночное = маркером не становится', () => {
	assert.equal(renderInline('a = b'), 'a = b')
	assert.equal(renderInline('x == y'), 'x == y')
})

test('картинка тегом берёт размеры, и только их', () => {
	const out = renderInline('<img src="https://e.com/a.png" width="120" height="80" alt="Лого">')
	assert.match(out, /src="https:\/\/e\.com\/a\.png"/)
	assert.match(out, /width="120"/)
	assert.match(out, /height="80"/)
	assert.match(out, /alt="Лого"/)
})

test('у картинки тегом чужие атрибуты отбрасываются', () => {
	// Пропускаем единственный тег ради размеров — значит, пропускать надо
	// ровно четыре атрибута, иначе это дыра в страницу.
	const out = renderInline('<img src="/a.png" onerror="alert(1)" style="position:fixed">')
	assert.ok(!out.includes('onerror'), out)
	assert.ok(!out.includes('style'), out)
})

test('у картинки тегом размер только числом', () => {
	const out = renderInline('<img src="/a.png" width="100%" height="8x">')
	assert.ok(!out.includes('width'), out)
	assert.ok(!out.includes('height'), out)
})

test('картинка тегом с чужой схемой остаётся текстом', () => {
	const out = renderInline('<img src="javascript:alert(1)">')
	assert.ok(!out.includes('<img'), out)
})

// ───────────────────────────── блочная разметка ──────────────────────────────

test('блоки: заголовок, список, абзац', () => {
	const h = renderBlocks('### Маркетинг\n- раз\n- два\n\nабзац')
	assert.match(h, /<div class="mm-h" data-l="3">Маркетинг<\/div>/)
	assert.match(h, /<ul><li>раз<\/li><li>два<\/li><\/ul>/)
	assert.match(h, /<div class="mm-p">абзац<\/div>/)
})

test('вложенный список лежит ВНУТРИ своего пункта', () => {
	// Главное свойство: второй уровень — ребёнок пункта, а не его сосед.
	// Сосед выглядел бы так же, пока у списка нет нумерации, и разошёлся бы
	// на первом же `<ol>`.
	const h = renderBlocks('1. раз\n2. два\n   1. вложенный\n3. три')
	assert.match(h, /<li>два<ol start="1"><li>вложенный<\/li><\/ol><\/li>/)
	// Вложенный закрылся вместе со своим пунктом, и только потом пошёл «три».
	assert.match(h, /<\/ol><\/li><li>три<\/li><\/ol>$/)
})

test('нумерация начинается с написанного числа', () => {
	assert.match(renderBlocks('5. пятый'), /<ol start="5">/)
})

test('тот же отступ с другим маркером — другой список', () => {
	const h = renderBlocks('- маркер\n1. номер')
	assert.match(h, /<\/ul><ol start="1">/)
})

test('разметка внутри пункта остаётся строчной', () => {
	assert.match(renderBlocks('- **жирно** и `код`'), /<li><b>жирно<\/b> и <code>код<\/code><\/li>/)
})

test('вдвинутая строка продолжает пункт, а не начинает абзац', () => {
	const h = renderBlocks('- пункт\n  продолжение')
	assert.match(h, /<div class="mm-cont">продолжение<\/div>/)
	assert.ok(!h.includes('mm-p'), h)
})

test('теги в тексте стикера не доезжают до страницы', () => {
	// Тело стикера попадает в разметку страницы, и путь сюда такой же,
	// как у подписи узла: сначала экранирование, потом свои теги.
	const h = renderBlocks('- <img src=x onerror=alert(1)>')
	assert.ok(!h.includes('<img'), h)
	assert.match(h, /&lt;img/)
})

test('пустой текст даёт пустую разметку', () => {
	assert.equal(renderBlocks(''), '')
	assert.equal(renderBlocks('\n\n'), '')
})

test('все теги списков закрываются', () => {
	const h = renderBlocks('- a\n  - b\n    - c\n- d')
	const open = (h.match(/<ul>/g) ?? []).length
	const close = (h.match(/<\/ul>/g) ?? []).length
	assert.equal(open, close)
	assert.equal((h.match(/<li>/g) ?? []).length, (h.match(/<\/li>/g) ?? []).length)
})
