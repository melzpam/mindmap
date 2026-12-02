import assert from 'node:assert/strict'
import { test } from 'node:test'
import { copyMarkdown, pasteMarkdown } from '../src/clip.ts'
import { parseDoc, serializeDoc } from '../src/md.ts'
import type { Node } from '../src/types.ts'

/**
 * Буфер обмена проверяется тем же способом, что и сам формат: копия куска
 * документа — это markdown, значит её можно сверить со строкой, а вставку —
 * прогнать обратно через разбор.
 */

const MAP = `# Карта

- Продукт
  - Что решаем
    - Боль
  - Для кого
- Запуск
`

const FLOW = `## Схема

\`\`\`mermaid
flowchart TD
  a[Начало] --> b{Тип}
  b -->|да| c[Шаг]
  b -->|нет| d[Стоп]
\`\`\`
`

const find = (doc: ReturnType<typeof parseDoc>, text: string): Node =>
	doc.blocks.flatMap((b) => b.nodes).find((n) => n.text === text)!

test('копия ветки карты — список с её поддеревом', () => {
	const doc = parseDoc(MAP)
	const b = doc.blocks[0]!
	const md = copyMarkdown([find(doc, 'Продукт')], b)
	assert.equal(md, '- Продукт\n  - Что решаем\n    - Боль\n  - Для кого')
})

test('копия не дублирует узел, попавший в выделение вместе с предком', () => {
	// Иначе «выделить всё и скопировать» давало бы каждую ветку дважды:
	// один раз в составе родителя, второй — сама по себе.
	const doc = parseDoc(MAP)
	const b = doc.blocks[0]!
	const md = copyMarkdown([find(doc, 'Продукт'), find(doc, 'Что решаем'), find(doc, 'Боль')], b)
	assert.equal(md.match(/Боль/g)!.length, 1)
	assert.ok(md.startsWith('- Продукт'))
})

test('копия куска схемы — mermaid с выбранными узлами и связями между ними', () => {
	const doc = parseDoc(FLOW)
	const b = doc.blocks[0]!
	const md = copyMarkdown([find(doc, 'Тип'), find(doc, 'Шаг')], b)
	assert.ok(md.startsWith('```mermaid\nflowchart TD'))
	assert.ok(md.includes('{Тип}'))
	assert.ok(md.includes('[Шаг]'))
	// Начало и Стоп не выбраны — ни их самих, ни связей к ним в копии нет.
	assert.ok(!md.includes('Начало'))
	assert.ok(!md.includes('Стоп'))
})

test('копия схемы не тащит с собой координаты', () => {
	// Иначе вставленная копия легла бы ровно поверх оригинала.
	const doc = parseDoc(FLOW)
	const b = doc.blocks[0]!
	b.manual = true
	for (const n of b.nodes) {
		n.mx = 100
		n.my = 200
	}
	assert.ok(!copyMarkdown(b.nodes, b).includes('%% pos'))
})

test('вставка списка в узел карты подвешивает его детьми', () => {
	const doc = parseDoc(MAP)
	const b = doc.blocks[0]!
	const target = find(doc, 'Запуск')
	const r = pasteMarkdown(doc, '- Площадки\n  - Сайт\n- Метрики\n', { block: b, node: target })

	assert.equal(r.grew, false)
	assert.deepEqual(target.children.map((c) => c.text), ['Площадки', 'Метрики'])
	assert.equal(r.select.length, 2)
	// Вложенность сохранилась, и дерево пересобрано: узлы видны блоку.
	assert.equal(target.children[0]!.children[0]!.text, 'Сайт')
	assert.ok(b.nodes.includes(target.children[0]!.children[0]!))
	assert.ok(serializeDoc(doc).includes('- Запуск\n  - Площадки\n    - Сайт\n  - Метрики'))
})

test('вставка схемы дописывает блок в конец документа', () => {
	const doc = parseDoc(MAP)
	const before = doc.blocks.length
	const r = pasteMarkdown(doc, FLOW, { block: doc.blocks[0]!, node: find(doc, 'Запуск') })

	assert.equal(r.grew, true)
	assert.equal(doc.blocks.length, before + 1)
	// Документ после этого читается обратно: блок встал в текст, а не рядом.
	const again = parseDoc(serializeDoc(doc))
	assert.equal(again.blocks.length, before + 1)
	assert.ok(again.blocks.some((b) => b.nodes.some((n) => n.text === 'Начало')))
})

test('вставка простого текста делает узлы, а не один абзац', () => {
	const doc = parseDoc(MAP)
	const b = doc.blocks[0]!
	const target = find(doc, 'Запуск')
	const r = pasteMarkdown(doc, 'Площадки\nМетрики\n', { block: b, node: target })

	assert.deepEqual(r.select.map((n) => n.text), ['Площадки', 'Метрики'])
	assert.deepEqual(target.children.map((c) => c.text), ['Площадки', 'Метрики'])
})

test('пустая вставка ничего не меняет', () => {
	const doc = parseDoc(MAP)
	const before = serializeDoc(doc)
	const r = pasteMarkdown(doc, '   \n\n', { block: doc.blocks[0]!, node: find(doc, 'Запуск') })
	assert.deepEqual(r.select, [])
	assert.equal(serializeDoc(doc), before)
})

test('вставка списка без выбранного узла ложится отдельным блоком', () => {
	const doc = parseDoc(MAP)
	const r = pasteMarkdown(doc, '- Отдельная карта\n  - Ветка\n', { block: null, node: null })
	assert.equal(r.grew, true)
	assert.ok(serializeDoc(doc).includes('- Отдельная карта'))
})

test('копия узла доски берёт блок целиком', () => {
	// Карточка вне своей колонки теряет смысл, поэтому копируется доска.
	const doc = parseDoc(
		'```mermaid\nkanban\n  Сделать\n    t1[Написать]\n  В работе\n    t2[Проверить]\n```\n'
	)
	const b = doc.blocks[0]!
	const md = copyMarkdown([b.nodes[0]!], b)
	assert.ok(md.includes('Написать'))
	assert.ok(md.includes('Проверить'))
})
