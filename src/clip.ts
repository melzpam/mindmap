/*
 * Буфер обмена: выделение ⇄ markdown.
 *
 * Отдельного формата у копирования нет и быть не должно. Документ — это
 * markdown, значит копия куска документа — тоже markdown: ветка карты
 * уезжает списком, кусок схемы — блоком mermaid. Поэтому скопированное
 * вставляется не только обратно в холст, но и в любой редактор, а вставить
 * сюда можно чужой список или чужую схему из README.
 *
 * Обратная сторона та же: разбор вставки — это `parseDoc`, то есть ровно тот
 * же код, что читает файл. Своего разбора «формата буфера» не существует.
 */

import { freshKey, makeNode, parseDoc, rebuildTree, serializeBlock } from './md.ts'
import type { Block, Doc, Node } from './types.ts'

/** Верхние узлы выделения: те, чьи предки в выделение не попали. */
function tops(sel: Node[]): Node[] {
	const has = new Set(sel.map((n) => n.uid))
	return sel.filter((n) => {
		for (let p = n.parent; p; p = p.parent) if (has.has(p.uid)) return false
		return true
	})
}

/**
 * Выделение в виде markdown.
 *
 * Карта уезжает голым списком, а не блоком mermaid, даже если пришла из
 * него: список читается где угодно, а mermaid-карту понимают немногие.
 */
export function copyMarkdown(sel: Node[], b: Block): string {
	const live = sel.filter((n) => !n.dummy)
	if (!live.length) return ''

	if (b.kind === 'mindmap' && b.root) {
		const fake: Block = { ...b, syntax: 'list', root: { ...b.root, children: tops(live) } }
		return serializeBlock(fake).join('\n')
	}

	if (b.kind === 'flow') {
		const keep = new Set(live.map((n) => n.uid))
		const fake: Block = {
			...b,
			nodes: live,
			// Связь едет с куском, только если оба её конца тоже едут.
			edges: b.edges.filter((e) => keep.has(e.from.uid) && keep.has(e.to.uid)),
			// Координаты не копируются: вставленная схема раскладывается сама,
			// иначе копия легла бы ровно поверх оригинала.
			manual: false,
		}
		return serializeBlock(fake).join('\n')
	}

	// У доски, Ганта и sequence узел не самостоятелен: он живёт в колонке,
	// секции или на линии жизни. Вырезать из них кусок — значит потерять то,
	// что эту диаграмму и составляет, поэтому копируется блок целиком.
	return serializeBlock(b).join('\n')
}

export interface PasteTarget {
	block: Block | null
	node: Node | null
}

export interface Pasted {
	/** Что выделить после вставки. */
	select: Node[]
	/** Вставка добавила блоки в конец документа — холст поедет. */
	grew: boolean
}

/** Голый список без заголовков — то, что можно подвесить к выбранному узлу. */
function isLooseList(d: Doc): boolean {
	return d.blocks.length === 1 && d.blocks[0]!.kind === 'mindmap' && d.blocks[0]!.syntax === 'list'
}

/**
 * Вставка markdown в документ.
 *
 * Куда именно — решает содержимое буфера вместе с тем, что выделено:
 * список при выбранном узле карты становится его детьми, всё остальное
 * дописывается в конец документа отдельными блоками.
 */
export function pasteMarkdown(doc: Doc, text: string, into: PasteTarget): Pasted {
	const trimmed = text.replace(/\r/g, '').replace(/\s+$/, '')
	if (!trimmed) return { select: [], grew: false }

	const incoming = parseDoc(trimmed)
	const target = into.node
	const tb = into.block

	// 1. Список к узлу карты — поддеревом внутрь, а не блоком рядом.
	if (target && tb?.kind === 'mindmap' && isLooseList(incoming)) {
		const kids = incoming.blocks[0]!.root!.children
		if (kids.length) {
			for (const k of kids) {
				k.parent = target
				target.children.push(k)
			}
			target.collapsed = false
			rebuildTree(tb)
			return { select: kids, grew: false }
		}
	}

	// 2. Просто текст без разметки — узлы рядом с выбранным.
	if (!incoming.blocks.length) {
		if (!target || !tb) return { select: [], grew: false }
		const lines = trimmed.split('\n').map((l) => l.trim()).filter(Boolean)
		if (!lines.length) return { select: [], grew: false }
		const made: Node[] = []
		if (tb.kind === 'mindmap') {
			for (const line of lines) {
				const n = makeNode(line, target, 'round')
				target.children.push(n)
				made.push(n)
			}
			target.collapsed = false
			rebuildTree(tb)
		} else {
			for (const line of lines) {
				const n = makeNode(line, null, 'rect', freshKey(tb))
				n.x = target.x
				n.y = target.y + target.h + 24 * (made.length + 1)
				tb.nodes.push(n)
				made.push(n)
			}
		}
		return { select: made, grew: false }
	}

	// 3. Всё остальное — отдельными блоками в конец файла.
	for (const b of incoming.blocks) {
		doc.lines.push('')
		const at = doc.lines.length
		b.srcStart = at
		b.srcEnd = at
		doc.blocks.push(b)
	}
	return { select: incoming.blocks[0]!.nodes.filter((n) => !n.dummy).slice(0, 1), grew: true }
}
