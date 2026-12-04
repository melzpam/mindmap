/*
 * The clipboard: selection ⇄ markdown.
 *
 * Copying has no format of its own and should not have one. The document is
 * markdown, so a copy of a piece of the document is markdown too: a branch of
 * the map leaves as a list, a piece of a diagram as a mermaid block. That is why
 * what was copied pastes not only back into the canvas but into any editor, and
 * why someone else's list or diagram from a README can be pasted in here.
 *
 * The other side is the same: parsing a paste is `parseDoc`, that is, exactly the
 * code that reads the file. No parser of a "clipboard format" exists.
 */

import { freshKey, makeNode, parseDoc, rebuildTree, serializeBlock } from './md.ts'
import type { Block, Doc, Node } from './types.ts'

/** The top nodes of the selection: those whose ancestors did not make it in. */
function tops(sel: Node[]): Node[] {
	const has = new Set(sel.map((n) => n.uid))
	return sel.filter((n) => {
		for (let p = n.parent; p; p = p.parent) if (has.has(p.uid)) return false
		return true
	})
}

/**
 * The selection as markdown.
 *
 * A map leaves as a bare list rather than a mermaid block even if it came from
 * one: a list reads anywhere, while a mermaid map is understood by few.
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
			// An edge travels with the piece only if both of its ends travel too.
			edges: b.edges.filter((e) => keep.has(e.from.uid) && keep.has(e.to.uid)),
			// Coordinates are not copied: a pasted diagram lays itself out,
			// otherwise the copy would land exactly on top of the original.
			manual: false,
		}
		return serializeBlock(fake).join('\n')
	}

	// On a board, in a Gantt chart and in a sequence a node is not self-contained: it
	// lives in a column, a section or on a lifeline. Cutting a piece out of them means
	// losing what makes up that diagram, so the whole block is copied.
	return serializeBlock(b).join('\n')
}

export interface PasteTarget {
	block: Block | null
	node: Node | null
}

export interface Pasted {
	/** What to select after the paste. */
	select: Node[]
	/** The paste added blocks at the end of the document — the canvas will move. */
	grew: boolean
}

/** A bare list with no headings — what can be hung under the selected node. */
function isLooseList(d: Doc): boolean {
	return d.blocks.length === 1 && d.blocks[0]!.kind === 'mindmap' && d.blocks[0]!.syntax === 'list'
}

/**
 * Pasting markdown into the document.
 *
 * Where exactly is decided by the clipboard contents together with what is
 * selected: a list with a map node selected becomes its children, everything else
 * is appended to the end of the document as separate blocks.
 */
export function pasteMarkdown(doc: Doc, text: string, into: PasteTarget): Pasted {
	const trimmed = text.replace(/\r/g, '').replace(/\s+$/, '')
	if (!trimmed) return { select: [], grew: false }

	const incoming = parseDoc(trimmed)
	const target = into.node
	const tb = into.block

	// 1. A list onto a map node — as a subtree inside, not as a block beside it.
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

	// 2. Plain text with no markup — nodes next to the selected one.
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

	// 3. Everything else — separate blocks at the end of the file.
	for (const b of incoming.blocks) {
		doc.lines.push('')
		const at = doc.lines.length
		b.srcStart = at
		b.srcEnd = at
		doc.blocks.push(b)
	}
	return { select: incoming.blocks[0]!.nodes.filter((n) => !n.dummy).slice(0, 1), grew: true }
}
