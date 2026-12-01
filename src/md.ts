import type { Block, Doc, Edge, EdgeStyle, FlowDirection, Node, NodeShape } from './types'

/**
 * Документ — это обычный .md файл. В нём могут жить схемы двух видов:
 *
 *   ## Карта
 *   - Ветка
 *     - Лист
 *
 *   ## Алгоритм
 *   ```mermaid
 *   flowchart TD
 *     A([Старт]) --> B{Готово?}
 *     B -->|да| C[Выход]
 *     B -->|нет| A
 *   ```
 *
 * Вложенный список становится mindmap, блок mermaid — алгоритмической схемой.
 * Файл остаётся читаемым глазами и рендерится в GitHub и Obsidian — поэтому
 * здесь понимается подмножество mermaid, а не собственный синтаксис.
 */

let seq = 0
const uid = (p: string) => `${p}${++seq}`

export function makeNode(
	text: string,
	parent: Node | null,
	shape: NodeShape = 'round',
	key = ''
): Node {
	return {
		id: uid('n'),
		uid: '',
		key,
		text,
		shape,
		parent,
		children: [],
		collapsed: false,
		depth: parent ? parent.depth + 1 : 0,
		side: 1,
		dummy: false,
		x: 0,
		y: 0,
		w: 0,
		h: 0,
		extent: 0,
		order: 0,
		// Новый узел рождается в точке родителя и оттуда «вырастает».
		ax: parent ? parent.ax + parent.aw / 2 : 0,
		ay: parent ? parent.ay + parent.ah / 2 : 0,
		aw: 0,
		ah: 0,
		alive: 0,
		sx: 0,
		sy: 0,
		sw: 0,
		sh: 0,
		sAlive: 0,
	}
}

function makeEdge(from: Node, to: Node, label = '', style: EdgeStyle = 'solid', arrow = true): Edge {
	return { id: uid('e'), uid: '', from, to, label, style, arrow, bend: [] }
}

// ───────────────────────────── mindmap: вложенный список ─────────────────────

const BULLET = /^(\s*)[-*+]\s+(.*)$/

function indentWidth(s: string): number {
	let n = 0
	for (const ch of s) n += ch === '\t' ? 4 : 1
	return n
}

function parseMindmap(lines: string[], title: string, srcStart: number, srcEnd: number): Block {
	const root = makeNode(title || 'Карта', null)
	const nodes: Node[] = [root]
	const edges: Edge[] = []
	const stack: { indent: number; node: Node }[] = [{ indent: -Infinity, node: root }]

	for (const line of lines) {
		const m = BULLET.exec(line)
		if (!m) continue
		const indent = indentWidth(m[1]!)
		while (stack.length > 1 && indent <= stack[stack.length - 1]!.indent) stack.pop()
		const parent = stack[stack.length - 1]!.node
		const node = makeNode(m[2]!.trim(), parent)
		parent.children.push(node)
		nodes.push(node)
		edges.push(makeEdge(parent, node, '', 'solid', false))
		stack.push({ indent, node })
	}

	return {
		kind: 'mindmap',
		title,
		root,
		nodes,
		edges,
		dir: 'LR',
		ox: 0,
		oy: 0,
		bounds: { x: 0, y: 0, w: 0, h: 0 },
		manual: false,
		srcStart,
		srcEnd,
	}
}

// ───────────────────────────── flow: подмножество mermaid ────────────────────

/** `A[Текст]`, `B{Развилка}`, `C([Старт])`, одинокое `D`. */
function parseNodeSpec(spec: string): { id: string; text: string; shape: NodeShape } | null {
	const s = spec.trim()
	if (!s) return null
	const m = /^([A-Za-z0-9_Ѐ-ӿ][\wЀ-ӿ-]*)\s*([\s\S]*)$/.exec(s)
	if (!m) return null
	const id = m[1]!
	const rest = m[2]!.trim()

	const unquote = (t: string) => t.trim().replace(/^"(.*)"$/s, '$1').trim()

	const table: [RegExp, NodeShape][] = [
		[/^\(\[([\s\S]*)\]\)$/, 'stadium'],
		[/^\(\(([\s\S]*)\)\)$/, 'circle'],
		[/^\{\{([\s\S]*)\}\}$/, 'hexagon'],
		[/^\[\[([\s\S]*)\]\]$/, 'rect'],
		[/^\[\/([\s\S]*)\/\]$/, 'parallelogram'],
		[/^\[([\s\S]*)\]$/, 'rect'],
		[/^\{([\s\S]*)\}$/, 'diamond'],
		[/^\(([\s\S]*)\)$/, 'round'],
	]
	for (const [re, shape] of table) {
		const mm = re.exec(rest)
		if (mm) return { id, text: unquote(mm[1]!) || id, shape }
	}
	return { id, text: id, shape: 'round' }
}

/** Порядок важен: `-.->`` ищем раньше, чем `-->`, иначе пунктир распадётся. */
const CONN = /\s*(-\.-+>|-\.-+|={2,}>|={2,}|-{2,}>|-{2,})(?:\|([^|]*)\|)?\s*/g

function connStyle(tok: string): { style: EdgeStyle; arrow: boolean } {
	const arrow = tok.endsWith('>')
	if (tok.startsWith('-.')) return { style: 'dashed', arrow }
	if (tok.startsWith('=')) return { style: 'thick', arrow }
	return { style: 'solid', arrow }
}

/**
 * `%% pos <имя> <x> <y>` — позиция, выставленная руками.
 * Это обычный комментарий mermaid: файл остаётся валидным и так же рисуется
 * в GitHub и Obsidian, просто там координаты игнорируются.
 */
const POS = /^%%\s*pos\s+([\w\u0400-\u04FF-]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s*$/

function parseFlow(lines: string[], title: string, srcStart: number, srcEnd: number): Block {
	const nodes: Node[] = []
	const edges: Edge[] = []
	const byId = new Map<string, Node>()
	const pos = new Map<string, { x: number; y: number }>()
	let dir: FlowDirection = 'TD'

	const ensure = (spec: string): Node | null => {
		const parsed = parseNodeSpec(spec)
		if (!parsed) return null
		const existing = byId.get(parsed.id)
		if (existing) {
			// Форма и текст задаются там, где узел объявлен развёрнуто.
			if (parsed.text !== parsed.id) existing.text = parsed.text
			if (parsed.shape !== 'round') existing.shape = parsed.shape
			return existing
		}
		const node = makeNode(parsed.text, null, parsed.shape, parsed.id)
		byId.set(parsed.id, node)
		nodes.push(node)
		return node
	}

	for (const raw of lines) {
		const posM = POS.exec(raw.trim())
		if (posM) {
			pos.set(posM[1]!, { x: Number(posM[2]), y: Number(posM[3]) })
			continue
		}
		const line = raw.replace(/%%.*$/, '').trim()
		if (!line) continue

		const head = /^(?:flowchart|graph)\s+(TD|TB|LR|BT|RL)\b/i.exec(line)
		if (head) {
			const d = head[1]!.toUpperCase()
			dir = (d === 'TB' ? 'TD' : d) as FlowDirection
			continue
		}
		if (/^(subgraph|end|classDef|class|style|linkStyle|click)\b/i.test(line)) continue

		// Подписи у mermaid пишутся двумя способами: `A -- да --> B` и
		// `A -. да .-> B`. Приводим оба к канону `A -->|да| B`.
		const norm = line
			.replace(/-\.\s*([^.|]+?)\s*\.(-*>)/g, '-.-$2|$1|')
			.replace(/--\s+([^->|][^->]*?)\s+(-{2,}>|-{2,})/g, '$2|$1|')

		CONN.lastIndex = 0
		const parts: string[] = []
		const conns: { tok: string; label: string }[] = []
		let last = 0
		let m: RegExpExecArray | null
		while ((m = CONN.exec(norm))) {
			parts.push(norm.slice(last, m.index))
			conns.push({ tok: m[1]!, label: (m[2] ?? '').trim() })
			last = m.index + m[0].length
		}
		parts.push(norm.slice(last))

		if (conns.length === 0) {
			ensure(norm) // одиночное объявление узла
			continue
		}

		for (let i = 0; i < conns.length; i++) {
			const a = ensure(parts[i]!)
			const b = ensure(parts[i + 1]!)
			const c = conns[i]!
			if (!a || !b) continue
			const { style, arrow } = connStyle(c.tok)
			edges.push(makeEdge(a, b, c.label, style, arrow))
		}
	}

	for (const n of nodes) {
		const p = pos.get(n.key)
		if (!p) continue
		n.mx = p.x
		n.my = p.y
	}
	const manual = pos.size > 0

	return {
		kind: 'flow',
		title,
		root: null,
		nodes,
		edges,
		dir,
		ox: 0,
		oy: 0,
		bounds: { x: 0, y: 0, w: 0, h: 0 },
		manual,
		srcStart,
		srcEnd,
	}
}

// ───────────────────────────── документ целиком ──────────────────────────────

const FENCE = /^```\s*(mermaid|flow|flowchart|graph)\s*$/i
const HEADING = /^(#{1,6})\s+(.*)$/

export function parseDoc(md: string): Doc {
	const lines = md.split(/\r?\n/)
	const blocks: Block[] = []
	let docTitle = ''
	let heading = ''

	let i = 0
	while (i < lines.length) {
		const line = lines[i]!

		const h = HEADING.exec(line)
		if (h) {
			if (h[1]!.length === 1 && !docTitle) docTitle = h[2]!.trim()
			else heading = h[2]!.trim()
			i++
			continue
		}

		if (FENCE.test(line.trim())) {
			const start = i
			i++
			const body: string[] = []
			while (i < lines.length && !/^```/.test(lines[i]!.trim())) body.push(lines[i++]!)
			if (i < lines.length) i++ // закрывающий ```
			blocks.push(parseFlow(body, heading || 'Схема', start, i))
			heading = ''
			continue
		}

		if (BULLET.test(line)) {
			const start = i
			const body: string[] = []
			while (i < lines.length && (BULLET.test(lines[i]!) || !lines[i]!.trim())) {
				if (!lines[i]!.trim() && !BULLET.test(lines[i + 1] ?? '')) break
				body.push(lines[i++]!)
			}
			blocks.push(parseMindmap(body, heading || docTitle || 'Карта', start, i))
			heading = ''
			continue
		}

		i++
	}

	assignUids(blocks)
	return { title: docTitle || 'Без названия', blocks, lines }
}

/**
 * Проставляет устойчивые идентификаторы. Вызывается после любого изменения
 * структуры: у карты uid зависит от места в дереве, поэтому перенос узла его
 * меняет — это правильно, перенесённый узел и должен считаться «другим местом».
 */
export function assignUids(blocks: Block[]) {
	blocks.forEach((b, bi) => {
		if (b.kind === 'mindmap' && b.root) {
			const walkTree = (n: Node, path: string) => {
				n.uid = `b${bi}/${path}`
				n.children.forEach((c, i) => walkTree(c, path ? `${path}.${i}` : String(i)))
			}
			walkTree(b.root, '')
		} else {
			for (const n of b.nodes) n.uid = `b${bi}:${n.key || n.id}`
		}
		for (const e of b.edges) e.uid = `b${bi}|${e.from.uid}>${e.to.uid}`
	})
}

// ───────────────────────────── обратно в markdown ────────────────────────────

const WRAP: Record<NodeShape, [string, string]> = {
	round: ['(', ')'],
	rect: ['[', ']'],
	stadium: ['([', '])'],
	diamond: ['{', '}'],
	parallelogram: ['[/', '/]'],
	circle: ['((', '))'],
	hexagon: ['{{', '}}'],
}

function connToken(e: Edge): string {
	const base = e.style === 'dashed' ? '-.-' : e.style === 'thick' ? '==' : '--'
	const tok = e.arrow ? base + '>' : base
	return e.label ? `${tok}|${e.label}|` : tok
}

export function serializeBlock(b: Block, indent = '  '): string[] {
	if (b.kind === 'mindmap' && b.root) {
		const out: string[] = []
		const walkTree = (n: Node, level: number) => {
			for (const c of n.children) {
				out.push(`${indent.repeat(level)}- ${c.text}`)
				walkTree(c, level + 1)
			}
		}
		walkTree(b.root, 0)
		return out
	}

	const out = ['```mermaid', `flowchart ${b.dir}`]
	const declared = new Set<string>()
	const nameOf = (n: Node) => n.key || n.id
	for (const e of b.edges) {
		const l = declared.has(nameOf(e.from))
			? nameOf(e.from)
			: (declared.add(nameOf(e.from)),
				`${nameOf(e.from)}${WRAP[e.from.shape][0]}${e.from.text}${WRAP[e.from.shape][1]}`)
		const r = declared.has(nameOf(e.to))
			? nameOf(e.to)
			: (declared.add(nameOf(e.to)),
				`${nameOf(e.to)}${WRAP[e.to.shape][0]}${e.to.text}${WRAP[e.to.shape][1]}`)
		out.push(`  ${l} ${connToken(e)} ${r}`)
	}
	for (const n of b.nodes) {
		// Пустышки живут только внутри раскладки; в файле им делать нечего.
		if (n.dummy || declared.has(nameOf(n))) continue
		out.push(`  ${nameOf(n)}${WRAP[n.shape][0]}${n.text}${WRAP[n.shape][1]}`)
	}
	if (b.manual) {
		for (const n of b.nodes) {
			if (n.dummy || n.mx === undefined || n.my === undefined) continue
			out.push(`  %% pos ${nameOf(n)} ${Math.round(n.mx)} ${Math.round(n.my)}`)
		}
	}
	out.push('```')
	return out
}

/** Переписывает в исходном тексте только те строки, что принадлежат схемам. */
export function serializeDoc(doc: Doc): string {
	const out: string[] = []
	let cursor = 0
	for (const b of [...doc.blocks].sort((a, b2) => a.srcStart - b2.srcStart)) {
		out.push(...doc.lines.slice(cursor, b.srcStart))
		out.push(...serializeBlock(b))
		cursor = b.srcEnd
	}
	out.push(...doc.lines.slice(cursor))
	return out.join('\n').replace(/\n{3,}/g, '\n\n')
}

// ───────────────────────────── обходы ────────────────────────────────────────

export function walkVisible(node: Node, fn: (n: Node) => void) {
	fn(node)
	if (node.collapsed) return
	for (const c of node.children) walkVisible(c, fn)
}

export function pathOf(node: Node): string {
	const parts: string[] = []
	let n: Node | null = node
	while (n && n.parent) {
		parts.push(String(n.parent.children.indexOf(n)))
		n = n.parent
	}
	return parts.reverse().join('/')
}

// ───────────────────────────── правка схем ───────────────────────────────────

/** Свободное имя узла внутри блока — попадёт в .md как `n3[Текст]`. */
export function freshKey(b: Block): string {
	const used = new Set(b.nodes.map((n) => n.key))
	let i = 1
	while (used.has(`n${i}`)) i++
	return `n${i}`
}

export function addFlowNode(b: Block, text: string, shape: NodeShape = 'rect'): Node {
	const n = makeNode(text, null, shape, freshKey(b))
	b.nodes.push(n)
	return n
}

export function connect(
	b: Block,
	from: Node,
	to: Node,
	label = '',
	style: EdgeStyle = 'solid',
	arrow = true
): Edge | null {
	if (from === to && b.kind === 'mindmap') return null
	const dup = b.edges.find((e) => e.from === from && e.to === to)
	if (dup) return dup
	const e = makeEdge(from, to, label, style, arrow)
	b.edges.push(e)
	return e
}

export function disconnect(b: Block, e: Edge) {
	const i = b.edges.indexOf(e)
	if (i >= 0) b.edges.splice(i, 1)
}

export function removeFlowNode(b: Block, n: Node) {
	b.nodes = b.nodes.filter((x) => x !== n)
	b.edges = b.edges.filter((e) => e.from !== n && e.to !== n)
}

/** Новая пустая схема в конец документа. */
export function addFlowBlock(doc: Doc, title = 'Новая схема'): Block {
	doc.lines.push('', `## ${title}`, '')
	const at = doc.lines.length
	const b: Block = {
		kind: 'flow',
		title,
		root: null,
		nodes: [],
		edges: [],
		dir: 'TD',
		ox: 0,
		oy: 0,
		bounds: { x: 0, y: 0, w: 0, h: 0 },
		manual: false,
		srcStart: at,
		srcEnd: at,
	}
	const start = makeNode('Начало', null, 'stadium', 'n1')
	b.nodes.push(start)
	doc.blocks.push(b)
	return b
}

/**
 * Пересобирает производные данные дерева после переноса узла: глубину,
 * сторону и рёбра. Рёбра карты не хранятся отдельно от структуры — они
 * и есть вложенность, поэтому проще перестроить их целиком, чем чинить.
 */
export function rebuildTree(b: Block) {
	if (b.kind !== 'mindmap' || !b.root) return
	const nodes: Node[] = []
	const edges: Edge[] = []
	const walkTree = (n: Node, depth: number) => {
		n.depth = depth
		nodes.push(n)
		for (const c of n.children) {
			c.parent = n
			edges.push(makeEdge(n, c, '', 'solid', false))
			walkTree(c, depth + 1)
		}
	}
	walkTree(b.root, 0)
	b.nodes = nodes
	b.edges = edges
}

/** Узел и всё, что под ним, — чтобы не уронить ветку саму в себя. */
export function subtreeUids(n: Node): Set<string> {
	const out = new Set<string>()
	const walkTree = (x: Node) => {
		out.add(x.uid)
		for (const c of x.children) walkTree(c)
	}
	walkTree(n)
	return out
}
