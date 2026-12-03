import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseDoc, serializeBlock, serializeDoc, STICKY_W } from '../src/md.ts'
import { stickySwatch } from '../src/palette.ts'

const doc = (...lines: string[]) => parseDoc(lines.join('\n'))
const norm = (t: string) => t.trim().replace(/[ \t]+$/gm, '')

const MARK = '> <!-- mm: kind=sticky color=plum at=1240,-320 w=280 -->'

test('цитата с меткой становится стикером', () => {
	const d = doc('# t', '', MARK, '> ### Маркетинг', '> 1. ASO, SEO')
	const b = d.blocks[0]!
	assert.equal(b.kind, 'sticky')
	assert.equal(b.color, 'plum')
	assert.deepEqual(b.at, { x: 1240, y: -320 })
	assert.equal(b.width, 280)
	assert.equal(b.nodes[0]!.text, '### Маркетинг\n1. ASO, SEO')
	// Имя блока берётся из заголовка тела: по нему стикер ищут в ⌘K.
	assert.equal(b.title, 'Маркетинг')
})

test('цитата без метки остаётся заметкой — это защита старых документов', () => {
	// Главный тест всей возможности: ни один уже написанный документ
	// не должен поменять смысла от того, что появились стикеры.
	const d = doc('# t', '', '- узел', '', '> просто цитата', '> вторая строка')
	assert.equal(d.blocks.length, 1)
	assert.equal(d.blocks[0]!.kind, 'mindmap')
	assert.match(d.blocks[0]!.note ?? '', /просто цитата/)
})

test('метка mm без kind=sticky не молчит', () => {
	const d = doc('# t', '', '> <!-- mm: color=plum -->', '> текст')
	assert.equal(d.blocks.length, 0)
	assert.ok(
		d.warnings.some((w) => w.includes('kind=sticky')),
		d.warnings.join('; ')
	)
})

test('стикер проходит круг без потерь', () => {
	const src = ['# t', '', MARK, '> ### Маркетинг', '>', '> 1. ASO, SEO', '>   вдвинутая строка'].join('\n')
	const once = serializeDoc(parseDoc(src))
	assert.equal(norm(once), norm(src))
	// Пустая строка внутри тела и отступ — часть текста, а не мусор.
	assert.match(once, /^>$/m)
	assert.match(once, /^>   вдвинутая строка$/m)
})

test('стикер без места встаёт в столбец, со местом — выпадает из него', () => {
	const d = doc('# t', '', '> <!-- mm: kind=sticky -->', '> где поставят')
	assert.equal(d.blocks[0]!.at, undefined)
	const e = doc('# t', '', '> <!-- mm: kind=sticky at=10,20 -->', '> своё место')
	assert.deepEqual(e.blocks[0]!.at, { x: 10, y: 20 })
})

test('ширина зажимается в разумные пределы', () => {
	const a = doc('# t', '', '> <!-- mm: kind=sticky w=1 -->', '> узкий')
	assert.equal(a.blocks[0]!.width, STICKY_W.min)
	const b = doc('# t', '', '> <!-- mm: kind=sticky w=9000 -->', '> широкий')
	assert.equal(b.blocks[0]!.width, STICKY_W.max)
})

test('кривые значения дают замечание, а не молчание', () => {
	const d = doc(
		'# t',
		'',
		'> <!-- mm: kind=sticky color=неизвестный at=право w=много bzzz=1 -->',
		'> тело'
	)
	const w = d.warnings.join('; ')
	for (const part of ['color=неизвестный', 'at=право', 'w=много', 'bzzz']) {
		assert.ok(w.includes(part), `${part} не замечено: ${w}`)
	}
	// Но сам стикер при этом получился: одна опечатка не роняет блок.
	assert.equal(d.blocks[0]!.kind, 'sticky')
	assert.equal(d.blocks[0]!.color, '')
})

test('заголовок документа достаётся стикеру, если он есть', () => {
	const d = doc('# t', '', '## Смета', '', '> <!-- mm: kind=sticky -->', '> тело без заголовка')
	assert.equal(d.blocks[0]!.title, 'Смета')
	assert.ok(d.blocks[0]!.srcTitle >= 0)
})

test('имя стикера из длинной строки обрезается', () => {
	const long = 'слово '.repeat(20).trim()
	const d = doc('# t', '', '> <!-- mm: kind=sticky -->', `> ${long}`)
	assert.ok(d.blocks[0]!.title.length <= 41, d.blocks[0]!.title)
	assert.match(d.blocks[0]!.title, /…$/)
})

test('бумага стикера светлее тона, кромка — сам тон', () => {
	const sw = stickySwatch('plum')
	assert.equal(sw.stroke, '#8a5f7d')
	assert.notEqual(sw.fill, sw.stroke)
	// Шесть долей тона на четыре белого: каждая составляющая выросла.
	const chan = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16)
	for (const i of [0, 1, 2]) assert.ok(chan(sw.fill, i) > chan(sw.stroke, i))
	// Неизвестному цвету достаётся тон по умолчанию, а не пустота.
	assert.equal(stickySwatch('такого-нет').stroke, stickySwatch(undefined).stroke)
})

test('встроенный документ: метка читается, тело остаётся ссылкой', () => {
	const d = doc('# t', '', '> <!-- mm: kind=sticky embed=yes -->', '> [Идеи роста](идеи-роста.md)')
	const b = d.blocks[0]!
	assert.equal(b.embed, true)
	// В файле лежит ссылка, и только она: содержимое подставляется при показе.
	assert.equal(b.nodes[0]!.text, '[Идеи роста](идеи-роста.md)')
	// Имя — текст ссылки, а не её исходник со скобками.
	assert.equal(b.title, 'Идеи роста')
})

test('встроенный документ переживает круг', () => {
	const src = ['# t', '', '> <!-- mm: kind=sticky color=teal embed=yes -->', '> [План](план.md)'].join('\n')
	assert.equal(norm(serializeDoc(parseDoc(src))), norm(src))
})

test('embed=no — обычный стикер со ссылкой внутри', () => {
	const d = doc('# t', '', '> <!-- mm: kind=sticky embed=no -->', '> [План](план.md)')
	assert.equal(d.blocks[0]!.embed, false)
	// И сама запись «embed» тогда не пишет: умолчание не нуждается в записи.
	assert.ok(!serializeBlock(d.blocks[0]!).join('\n').includes('embed'))
	// Из файла слово при этом не вычёркивается: стикер не правили, а написали
	// его так руками — значит, так он и останется.
	assert.ok(serializeDoc(d).includes('embed=no'))
})
