import { parseDate, parseDuration } from './layout/gantt.ts'
import { STICKY_EMBED_MAX_H, STICKY_MAX_H, STICKY_PICTURE_MAX_H, STICKY_SIZES, stickySize } from './layout/sticky.ts'
import { docName, stripLink } from './inline.ts'
import { colorFromFill, swatchOf } from './palette.ts'
import type { Block, Doc, DocView, Edge, EdgeStyle, FlowDirection, Link, Node, NodeShape } from './types.ts'

/**
 * A document is an ordinary .md file. Diagrams of two kinds can live in it:
 *
 *   ## Map
 *   - Branch
 *     - Leaf
 *
 *   ## Algorithm
 *   ```mermaid
 *   flowchart TD
 *     A([Start]) --> B{Done?}
 *     B -->|yes| C[Exit]
 *     B -->|no| A
 *   ```
 *
 * A nested list becomes a mindmap, a mermaid block an algorithmic diagram.
 * The file stays readable by eye and renders on GitHub and in Obsidian — so what
 * is understood here is a subset of mermaid rather than a syntax of our own.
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
		branch: 0,
		dummy: false,
		x: 0,
		y: 0,
		w: 0,
		h: 0,
		extent: 0,
		order: 0,
		// A new node is born at its parent's point and "grows" out of it.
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

// ───────────────────────────── mindmap: a nested list ────────────────────────

const BULLET = /^(\s*)[-*+]\s+(.*)$/
/** `- [ ] text` and `- [x] text` — the standard task list syntax. */
const TASK = /^\[([ xX])\]\s+(.*)$/

/**
 * `- Risks <!-- mm: color=clay line=thick -->` — a branch's properties, which
 * have nowhere to lie in a list: an item has neither attributes nor directives.
 *
 * The carrier is an HTML comment: in markdown it is legal, on GitHub and in
 * Obsidian invisible, and for us it is data. The same border as with `%% pos` inside
 * mermaid.
 *
 * The form is taken from markmap, where the same trick is called a "magic
 * comment" (`<!-- markmap: fold -->` on a list item). A namespace and
 * `key=value` instead of a short `<!--c:clay-->` cost a few extra signs, but
 * they read without documentation, do not collide with someone else's comment
 * in someone else's document, and leave room for the next keys.
 */
const MARK = /\s*<!--\s*mm:\s*([^>]*?)\s*-->\s*$/
/*
 * The same marker, but alone on its line and belonging to the block below it.
 *
 * `kind=links` is written exactly like this and was the first of its kind; the
 * place of a block is the second. A marker above a block rather than inside it
 * is the only shape available to a map or a diagram: a sheet has a marker of its
 * own on the first line of the quote, while a list and a fence have nowhere to
 * put one — the first line of either is already the person's text.
 */
const SOLO_MARK = /^\s*<!--\s*mm:\s*([^>]*?)\s*-->\s*$/

/**
 * The marker's contents into pairs. The keys are not interpreted here: a list
 * item has its own set, a sticky its own, while the writing rule and the complaint
 * about breaking it are shared, or two places will drift apart in details.
 */
function markPairs(body: string): { key: string; val: string }[] {
	const out: { key: string; val: string }[] = []
	for (const m of body.matchAll(PAIR)) {
		if (m[5] !== undefined) {
			warn(`<!-- mm: ${m[5]} --> — a property is written as key=value`)
			continue
		}
		out.push({ key: m[1]!, val: m[2] ?? m[3] ?? m[4] ?? '' })
	}
	return out
}

/**
 * `key=value`, `key="a value with spaces"`, or a lone word that is neither.
 *
 * Quotes are here because a marker's contents are split on spaces, and without
 * them no key could ever carry a phrase — while a panel's margins are phrases.
 * The opening block of a document already strips quotes from its values, so the
 * shape is not a new one in the format either.
 */
const PAIR = /(\S+?)=(?:"([^"]*)"|'([^']*)'|(\S*))|(\S+)/g

/** Back into a marker: a value with a space in it goes in quotes. */
function markVal(v: string): string {
	// A double quote inside the value would end it early on the next read, so it
	// becomes a single one. Nothing else is touched: the marker lives inside an
	// HTML comment, where every other sign is legal.
	const safe = v.replace(/"/g, "'")
	return /\s/.test(safe) || !safe ? `"${safe}"` : safe
}

/*
 * The parser's remarks. Collected into one list per document, because a person
 * has one question: "what of what I wrote was not accepted". Keeping quiet here
 * is not allowed: a marker is easy to mistype, and with no answer it looks like
 * a capability that does not work.
 */
let warnings: string[] = []
const warn = (msg: string) => {
	// One and the same remark on twenty lines is one remark.
	if (!warnings.includes(msg) && warnings.length < 40) warnings.push(msg)
}

/** `line=` — the line style to the parent. Solid writes no marker: it is the default. */
const WIRE: Record<string, EdgeStyle> = { dash: 'dashed', thick: 'thick' }
const WIRE_MARK: Partial<Record<EdgeStyle, string>> = { dashed: 'line=dash', thick: 'line=thick' }

function indentWidth(s: string): number {
	let n = 0
	for (const ch of s) n += ch === '\t' ? 4 : 1
	return n
}

function parseMindmap(lines: string[], title: string, srcStart: number, srcEnd: number): Block {
	const root = makeNode(title || 'Map', null)
	const nodes: Node[] = [root]
	const edges: Edge[] = []
	const stack: { indent: number; node: Node }[] = [{ indent: -Infinity, node: root }]

	let last: Node | null = null
	let lastContent = 0

	// The body of a list block starts at its very first line, so the document's line
	// is the index plus the block's start — no shift for a fence or a marker.
	for (const [li, line] of lines.entries()) {
		const m = BULLET.exec(line)
		if (!m) {
			// A line with no marker, indented under the previous item's text, is its
			// continuation. That is how markdown itself spells a multi-line item.
			const indent = indentWidth(line.match(/^\s*/)![0])
			if (last && line.trim() && indent >= lastContent) {
				last.text += `\n${line.trim()}`
			}
			continue
		}
		const indent = indentWidth(m[1]!)
		while (stack.length > 1 && indent <= stack[stack.length - 1]!.indent) stack.pop()
		const parent = stack[stack.length - 1]!.node

		let text = m[2]!.trim()
		// The marker is taken off before the checkbox is parsed: it stands at the end
		// of the line and would otherwise go into the item's text. Two in a row could
		// have been written by hand, so we take them off right to left while we can.
		let tint = ''
		let wire: EdgeStyle = 'solid'
		for (;;) {
			const mk = MARK.exec(text)
			if (!mk) break
			for (const { key, val } of markPairs(mk[1]!)) {
				if (key === 'color') tint ||= val
				else if (key === 'line') {
					if (WIRE[val]) wire = WIRE[val]!
					else warn(`<!-- mm: line=${val} --> — I do not know such a line style`)
				} else warn(`<!-- mm: ${key}=… --> — I do not know such a property`)
			}
			text = text.slice(0, mk.index).trimEnd()
		}
		const task = TASK.exec(text)
		const node = makeNode(task ? task[2]!.trim() : text, parent)
		node.srcLine = srcStart + li
		if (task) node.checked = task[1]!.toLowerCase() === 'x'
		if (tint) node.color = tint

		parent.children.push(node)
		nodes.push(node)
		edges.push(makeEdge(parent, node, '', wire, false))
		stack.push({ indent, node })
		last = node
		// The column the item's text starts at: a continuation must stand no further
		// left than it, otherwise it is already a new top-level item.
		lastContent = indent + m[0]!.length - m[1]!.length - m[2]!.length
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
		syntax: 'list',
		deco: [],
		manual: false,
		srcStart,
		srcEnd,
		srcTitle: -1,
	}
}

/**
 * What a marker standing alone above a block says about it.
 *
 * A marker above rather than inside is the only shape available to a list or a
 * fence: a sheet has its own first line to write on, while the first line of a
 * list is already the person's text. So the keys are read here, held until the
 * block below is born, and handed to it then.
 */
interface BlockMark {
	kind?: 'cards'
	at?: { x: number; y: number }
	color?: string
	width?: number
	rail?: string
	aside?: string
}

// ───────────────────────────── cards: a list that is a panel ─────────────────

/** `1. A step` and `1) A step` — an ordered item: its place becomes a badge. */
const NUMBER = /^(\s*)(\d+)[.)]\s+(.*)$/
/**
 * `**The heading** — the body` — the bold lead of an item.
 *
 * Non-greedy on purpose: in `**a** and **b**` the heading is `a`, not everything
 * up to the last pair of asterisks. The separator after the lead is swallowed:
 * a dash, a colon or nothing at all, as people write such lists anyway.
 */
const LEAD = /^\*\*(.+?)\*\*\s*(?:[—–:-]\s*)?([\s\S]*)$/

/**
 * A panel of cards: a flat list under a `kind=cards` marker.
 *
 * Not one rule of its own is invented here — every one is a reading of ordinary
 * markdown, so the panel stays a list one can read on GitHub:
 *
 *   an item                 → a card
 *   a bold lead             → the card's heading, what follows it the body
 *   a continuation line     → the body as well: that is how markdown itself
 *                             spells an item of several lines
 *   an ordered list         → cards with 1, 2, 3 … in a circle
 *   numbers after bullets   → a new row of cards
 *
 * The two lists are the quiet victory: a panel of five numbered steps with two
 * wide cards under them is exactly an ordered list followed by a bulleted one,
 * and nothing had to be invented to say "a new row starts here".
 *
 * A deeper item has nowhere to go: a card has no children. Its words join the
 * body of the card above it, and a remark says so — silence there would look
 * like text lost.
 */
function parseCards(
	lines: string[],
	title: string,
	srcStart: number,
	srcEnd: number,
	mark: BlockMark
): Block {
	const nodes: Node[] = []
	let row = -1
	let flavour = ''
	let inRow = 0
	let base = -1
	let last: Node | null = null
	let lastContent = 0

	for (const [li, line] of lines.entries()) {
		const num = NUMBER.exec(line)
		const bul = num ? null : BULLET.exec(line)
		const m = num ?? bul
		if (!m) {
			// A line indented under an item's text continues it — the body of the card.
			const indent = indentWidth(line.match(/^\s*/)![0])
			if (last && line.trim() && indent >= lastContent) last.text += `\n${line.trim()}`
			continue
		}
		const indent = indentWidth(m[1]!)
		if (base < 0) base = indent
		const raw = num ? num[3]! : bul![2]!
		const col = indent + m[0]!.length - m[1]!.length - raw.length

		let text = raw.trim()
		// The marker is taken off the first line before anything else is read: it stands
		// at the end of the line and would otherwise end up inside the card's text.
		let tint = ''
		let dash = false
		for (;;) {
			const mk = MARK.exec(text)
			if (!mk) break
			for (const { key, val } of markPairs(mk[1]!)) {
				if (key === 'color') tint ||= val
				// In a map `line=` is the line to the parent; a card has no parent and no
				// branch, so the only line it has is the one around it.
				else if (key === 'line') {
					if (val === 'dash') dash = true
					else warn(`<!-- mm: line=${val} --> on a card — the outline is either plain or dash`)
				} else warn(`<!-- mm: ${key}=… --> — I do not know such a property of a card`)
			}
			text = text.slice(0, mk.index).trimEnd()
		}

		// Deeper than the first level: the words go to the card above.
		if (indent > base && last) {
			last.text += `\n${text}`
			warn('a nested item in a panel of cards became a line of the card above it')
			continue
		}

		const now = num ? 'number' : 'bullet'
		if (now !== flavour) {
			row++
			flavour = now
			inRow = 0
		}
		inRow++

		// The heading and the body are told apart once, here: the model holds the two
		// of them, the view styles them, and the writing gives back the canonical form.
		const lead = LEAD.exec(text)
		const node = makeNode(
			lead ? (lead[2]!.trim() ? `${lead[1]!.trim()}\n${lead[2]!.trim()}` : lead[1]!.trim()) : text,
			null,
			'round',
			`c${nodes.length + 1}`
		)
		node.lane = row
		node.col = inRow - 1
		node.srcLine = srcStart + li
		if (num) node.badge = inRow
		if (tint) node.color = tint
		if (dash) node.dash = true
		nodes.push(node)
		last = node
		lastContent = col
	}

	return {
		kind: 'cards',
		title,
		root: null,
		nodes,
		edges: [],
		dir: 'TD',
		ox: 0,
		oy: 0,
		bounds: { x: 0, y: 0, w: 0, h: 0 },
		syntax: 'list',
		deco: [],
		color: mark.color,
		width: mark.width,
		rail: mark.rail,
		aside: mark.aside,
		manual: false,
		srcStart,
		srcEnd,
		srcTitle: -1,
	}
}

// ───────────────────────────── flow: a subset of mermaid ─────────────────────

/** `A[Text]`, `B{Fork}`, `C([Start])`, a lone `D`. */
function parseNodeSpec(spec: string): { id: string; text: string; shape: NodeShape } | null {
	const s = spec.trim()
	if (!s) return null
	const m = /^([A-Za-z0-9_Ѐ-ӿ][\wЀ-ӿ-]*)\s*([\s\S]*)$/.exec(s)
	if (!m) return null
	const id = m[1]!
	const rest = m[2]!.trim()

	// In mermaid labels a line break is written as <br/>: that is its standard way,
	// and so the label stays multi-line on GitHub too.
	const unquote = (t: string) =>
		t.trim().replace(/^"(.*)"$/s, '$1').replace(/<br\s*\/?>/gi, '\n').trim()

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

/** The order matters: `-.->` is looked for before `-->`, or the dash line falls apart. */
const CONN = /\s*(-\.-+>|-\.-+|={2,}>|={2,}|-{2,}>|-{2,})(?:\|([^|]*)\|)?\s*/g

function connStyle(tok: string): { style: EdgeStyle; arrow: boolean } {
	const arrow = tok.endsWith('>')
	if (tok.startsWith('-.')) return { style: 'dashed', arrow }
	if (tok.startsWith('=')) return { style: 'thick', arrow }
	return { style: 'solid', arrow }
}

/**
 * `%% pos <name> <x> <y>` — a position set by hand.
 * This is an ordinary mermaid comment: the file stays valid and renders the same
 * way on GitHub and in Obsidian, the coordinates simply being ignored there.
 */
const POS = /^%%\s*pos\s+([\w\u0400-\u04FF-]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s*$/

/**
 * `%% bend <from> <to> [#n] x y x y …` — an edge's route set by hand.
 *
 * The same nature as `%% pos`: for mermaid it is a comment, for us coordinates,
 * and the file stays a valid diagram everywhere it is opened. `#n` appears when
 * one pair of nodes has several edges: without the number the whole route would
 * go to the first of them. The count starts at one, and the first is not written —
 * the line reads well enough without it.
 */
const BEND =
	/^%%\s*bend\s+([\w\u0400-\u04FF-]+)\s+([\w\u0400-\u04FF-]+)(?:\s+#(\d+))?\s+(-?[\d.]+(?:\s+-?[\d.]+)*)\s*$/

/** `style n1 fill:#23344f,stroke:#3b82f6` — a standard mermaid directive. */
const STYLE = /^style\s+([\w\u0400-\u04FF-]+)\s+(.+)$/i

function parseFlow(lines: string[], title: string, srcStart: number, srcEnd: number): Block {
	const nodes: Node[] = []
	const edges: Edge[] = []
	const byId = new Map<string, Node>()
	const pos = new Map<string, { x: number; y: number }>()
	const bends: { from: string; to: string; nth: number; pts: { x: number; y: number }[] }[] = []
	const colors = new Map<string, string>()
	const lanes: string[] = []
	let lane = -1
	let dir: FlowDirection = 'TD'

	// The line being read, counted in the document rather than in the body: plus one
	// for the opening ``` of the fence. A node belongs to the line it was first
	// named on — that is where it is declared in full, and where the eye looks for it.
	let at = srcStart + 1

	const ensure = (spec: string): Node | null => {
		const parsed = parseNodeSpec(spec)
		if (!parsed) return null
		const existing = byId.get(parsed.id)
		if (existing) {
			// The shape and the text are set where the node is declared in full.
			if (parsed.text !== parsed.id) existing.text = parsed.text
			if (parsed.shape !== 'round') existing.shape = parsed.shape
			return existing
		}
		const node = makeNode(parsed.text, null, parsed.shape, parsed.id)
		node.srcLine = at
		// A node belongs to the lane it was first mentioned in.
		if (lane >= 0) node.lane = lane
		byId.set(parsed.id, node)
		nodes.push(node)
		return node
	}

	for (const [li, raw] of lines.entries()) {
		at = srcStart + 1 + li
		const t = raw.trim()
		// A line with our marker that did not parse is almost always a typo, and
		// keeping quiet about it is the worst thing: the person will decide the
		// capability is not there.
		if (/^%%\s*(pos|bend)\b/.test(t) && !POS.test(t) && !BEND.test(t)) {
			warn(`could not parse: ${t.slice(0, 48)}`)
		}
		const posM = POS.exec(raw.trim())
		if (posM) {
			pos.set(posM[1]!, { x: Number(posM[2]), y: Number(posM[3]) })
			continue
		}
		const bendM = BEND.exec(raw.trim())
		if (bendM) {
			const nums = bendM[4]!.trim().split(/\s+/).map(Number)
			const pts: { x: number; y: number }[] = []
			// An odd tail is dropped: half a point is not a point.
			for (let i = 0; i + 1 < nums.length; i += 2) pts.push({ x: nums[i]!, y: nums[i + 1]! })
			if (pts.length) {
				bends.push({ from: bendM[1]!, to: bendM[2]!, nth: Number(bendM[3] ?? 1), pts })
			}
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
		const styleM = STYLE.exec(line)
		if (styleM) {
			const decl = Object.fromEntries(
				styleM[2]!
					.split(',')
					.map((kv) => kv.split(':').map((x) => x.trim()))
					.filter((kv) => kv.length >= 2)
					.map((kv) => [kv[0]!.toLowerCase(), kv.slice(1).join(':')])
			) as Record<string, string>
			if (decl.fill) colors.set(styleM[1]!, colorFromFill(decl.fill, decl.stroke))
			continue
		}
		// A subgraph is a lane: that is how a swimlane is written in mermaid even now,
		// so there is no need to invent a syntax of our own for it.
		const sg = /^subgraph\s+(.+)$/i.exec(line)
		if (sg) {
			const name = sg[1]!.replace(/^[\w-]+\s*\[(.*)\]$/, '$1').replace(/^"(.*)"$/, '$1').trim()
			lanes.push(name)
			lane = lanes.length - 1
			continue
		}
		if (/^end$/i.test(line)) {
			lane = -1
			continue
		}
		if (/^(classDef|class|linkStyle|click)\b/i.test(line)) continue

		// Mermaid labels are written in two ways: `A -- yes --> B` and
		// `A -. yes .-> B`. We bring both to the canonical `A -->|yes| B`.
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
			ensure(norm) // a lone node declaration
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
		const c = colors.get(n.key)
		if (c) n.color = c
		const p = pos.get(n.key)
		if (!p) continue
		n.mx = p.x
		n.my = p.y
	}
	// A route finds its edge by the names of its ends, and among several edges of
	// one pair — by declaration order: the same one they were counted in above.
	for (const b of bends) {
		const same = edges.filter((e) => e.from.key === b.from && e.to.key === b.to)
		const target = same[b.nth - 1]
		if (target) target.hand = b.pts
	}
	const manual = pos.size > 0

	return {
		kind: 'flow',
		board: lanes.length ? 'swimlane' : undefined,
		lanes,
		title,
		root: null,
		nodes,
		edges,
		dir,
		ox: 0,
		oy: 0,
		bounds: { x: 0, y: 0, w: 0, h: 0 },
		syntax: 'mermaid',
		deco: [],
		manual,
		srcStart,
		srcEnd,
		srcTitle: -1,
	}
}

// ───────────────────────────── the whole document ────────────────────────────

const FENCE = /^```\s*(mermaid|flow|flowchart|graph)\s*$/i

/** Any code fence. What is inside is decided by `FENCE`: mermaid or just code. */
const ANY_FENCE = /^```(.*)$/
const HEADING = /^(#{1,6})\s+(.*)$/

/*
 * The document's opening block — what in markdown is called frontmatter.
 *
 * There is no full YAML here and there will not be: we need four keys with values
 * from a list, and parsing a whole foreign format for their sake would mean
 * bringing into the project a parser bigger than the project. We read exactly
 * `mm:` and the `key: value` pairs indented under it; everything else in the block
 * is foreign, and we neither touch nor lose it: the lines stay in the file as they were.
 */
const VIEW_VALUES: Record<string, readonly string[]> = {
	skin: ['dark', 'light'],
	theme: ['card', 'branch', 'classic'],
	grow: ['h', 'v'],
	lines: ['curvy', 'angular'],
	title: ['crumb', 'canvas'],
}

/** Parse the opening block. Returns the view and the number of the line after it. */
function parseFront(lines: string[]): { view: DocView; end: number } {
	const view: DocView = {}
	if (lines[0]?.trim() !== '---') return { view, end: 0 }
	let end = 1
	while (end < lines.length && lines[end]!.trim() !== '---') end++
	if (end >= lines.length) return { view, end: 0 } // not closed — this is no block
	let inside = false
	for (let i = 1; i < end; i++) {
		const line = lines[i]!
		if (/^mm:\s*$/.test(line.trim())) {
			inside = true
			continue
		}
		// An unindented key closes our section: foreign settings follow.
		if (inside && !/^\s/.test(line) && line.trim()) inside = false
		if (!inside) continue
		// A key is anything without spaces or a colon: an unfamiliar word must get a
		// remark rather than pass by because it is not written in Latin letters.
		const m = /^\s+([^\s:]+)\s*:\s*(.+?)\s*$/.exec(line)
		if (!m) continue
		const key = m[1]!
		const val = m[2]!.replace(/^['"]|['"]$/g, '')
		const allowed = VIEW_VALUES[key]
		if (!allowed) warn(`mm: ${key} — I do not know such a view setting`)
		else if (!allowed.includes(val)) warn(`mm: ${key}: ${val} — allowed: ${allowed.join(', ')}`)
		else (view as Record<string, string>)[key] = val
	}
	return { view, end: end + 1 }
}

export function parseDoc(md: string): Doc {
	warnings = []
	const lines = md.split(/\r?\n/)
	const front = parseFront(lines)
	const blocks: Block[] = []
	let docTitle = ''
	let heading = ''
	/*
	 * The words under the document's `#` heading, kept apart only when the heading
	 * is drawn on the canvas. They would otherwise be the note of the block they
	 * introduce, and that is what they stay in every document written before this
	 * key existed: the lead is taken out of the notes by the person's own word and
	 * by nothing else.
	 */
	const leadWanted = front.view.title === 'canvas'
	const lead: string[] = []
	let inLead = false

	// The opening block is skipped whole: it is already parsed, and it must not go
	// into the prose — the view settings would become the first diagram's note.
	let i = front.end
	// Where the heading line stands: the block is later renamed by it and deleted
	// together with it. The heading itself is not within the block's bounds — it is
	// written not by `serializeBlock` but by the document's general walk.
	let headingAt = -1

	/*
	 * Text that became neither a diagram nor a node becomes the note of the block it
	 * is written next to. The rule is one: after a heading, prose belongs to what the
	 * heading introduces, that is, to the NEXT block; with no heading between them —
	 * to the PREVIOUS one, as a remark on what has just been drawn.
	 *
	 * So a heading resets "the current block": while there is none, prose piles up
	 * and goes to whoever appears next.
	 */
	let cur: Block | null = null
	let pending: string[] = []
	/** What a marker of its own said, waiting for the block under it. */
	let pend: BlockMark = {}
	let pendAt = -1
	/** How much prose had piled up by the time that marker was read. */
	let pendProse = 0

	const addNote = (b: Block, text: string) => {
		const t = text.replace(/^\n+|\s+$/g, '')
		if (t) b.note = b.note ? `${b.note}\n\n${t}` : t
	}
	/**
	 * A block was born. The prose that was waiting goes to it only if it was waiting
	 * after a heading: with no heading between it and the previous block it is a
	 * remark on the previous one, not an introduction to this one.
	 */
	const born = (b: Block) => {
		inLead = false
		// What was written above the block becomes the block's, and the marker line
		// becomes part of it: from here on the block owns those lines and writes them
		// back itself. A sheet keeps its own — it says everything inside its own
		// marker, and two answers to one question would start disagreeing on the
		// first move. A marker whose keys this block did not take keeps out of its
		// lines: nobody would write it back, and it would be lost on the first edit.
		const mine = b.kind === 'cards' || (b.kind !== 'sticky' && pend.at !== undefined)
		if (pend.at && !b.at) b.at = pend.at
		if (mine) b.srcStart = pendAt
		// The prose between the marker and the list is the panel's sub-title. From
		// here on it stands inside the block's lines, so the block writes it back too.
		if (b.kind === 'cards' && pending.length > pendProse) {
			const cap = pending.slice(pendProse).join('\n').replace(/^\n+|\s+$/g, '')
			if (cap) b.caption = cap
			pending = pending.slice(0, pendProse)
		}
		if (pend.kind && b.kind !== pend.kind) {
			warn('<!-- mm: kind=cards --> stands above something else: a panel of cards is a list')
		}
		pend = {}
		pendAt = -1
		pendProse = 0
		if (pending.length) addNote(cur ?? b, pending.join('\n'))
		pending = []
		cur = b
	}

	while (i < lines.length) {
		const line = lines[i]!

		const h = HEADING.exec(line)
		if (h) {
			// Prose before a heading belonged to the previous block, and if there was
			// none, it vanishes: relating it to what starts after someone else's heading
			// would be a lie.
			if (cur && pending.length) addNote(cur, pending.join('\n'))
			pending = []
			cur = null
			inLead = false
			if (h[1]!.length === 1 && !docTitle) {
				docTitle = h[2]!.trim()
				inLead = leadWanted
			} else {
				heading = h[2]!.trim()
				headingAt = i
			}
			i++
			continue
		}

		// A marker alone on its line speaks of the block below it. `kind=links` is such
		// a marker too and is read further down, where the block it names is built.
		const solo = LINKS_MARK.test(line) ? null : SOLO_MARK.exec(line)
		if (solo) {
			for (const { key, val } of markPairs(solo[1]!)) {
				if (key === 'at') {
					const m = AT.exec(val)
					if (m) pend.at = { x: +m[1]!, y: +m[2]! }
					else warn(`<!-- mm: at=${val} --> — a place is written as at=x,y, with no space`)
				} else if (key === 'kind') {
					if (val === 'cards') pend.kind = 'cards'
					else warn(`<!-- mm: kind=${val} --> — of the kinds written in a marker I know cards`)
				} else if (key === 'color') {
					if (swatchOf(val)) pend.color = val
					else warn(`<!-- mm: color=${val} --> — I do not know such a colour`)
				} else if (key === 'w') {
					if (/^\d+$/.test(val)) pend.width = +val
					else warn(`<!-- mm: w=${val} --> — the width is written as a number of pixels`)
				} else if (key === 'rail') pend.rail = val
				else if (key === 'aside') pend.aside = val
				else warn(`<!-- mm: ${key}=… --> — I do not know such a property of a block`)
			}
			pendAt = i
			pendProse = pending.length
			i++
			// The empty line after the marker belongs to it: that is how `kind=links` is
			// written, and the place is written the same way — one shape, not two.
			while (i < lines.length && !lines[i]!.trim()) i++
			continue
		}

		const fence = ANY_FENCE.exec(line.trim())
		if (fence) {
			const start = i
			const mermaid = FENCE.test(line.trim())
			i++
			const body: string[] = []
			while (i < lines.length && !/^```/.test(lines[i]!.trim())) body.push(lines[i++]!)
			if (i < lines.length) i++ // the closing ```
			const blk = mermaid
				? parseMermaidBlock(body, heading || 'Diagram', start, i)
				: parseCode(body, fence[1] ?? '', heading || 'Code', start, i)
			blk.srcTitle = heading ? headingAt : -1
			blocks.push(blk)
			born(blk)
			heading = ''
			headingAt = -1
			continue
		}

		if (isTableStart(line, lines[i + 1])) {
			const start = i
			const body: string[] = []
			while (i < lines.length && TABLE_ROW.test(lines[i]!)) body.push(lines[i++]!)
			const tb = parseTable(body, heading || 'Table', start, i)
			tb.srcTitle = heading ? headingAt : -1
			blocks.push(tb)
			born(tb)
			heading = ''
			headingAt = -1
			continue
		}

		// A numbered item opens a block only under a `kind=cards` marker, and that is
		// deliberate: on its own a numbered list in a document is prose, as it has
		// always been, and making it a map everywhere would redraw every document
		// that has a list of steps in it.
		const numbered = pend.kind === 'cards'
		if (BULLET.test(line) || (numbered && NUMBER.test(line))) {
			const start = i
			const body: string[] = []
			// A map block is not only the lines with a marker: indented lines with no
			// marker continue the previous item and must get in here too, otherwise the
			// parsing breaks off on the first of them.
			const partOfList = (l: string | undefined) =>
				l !== undefined && (BULLET.test(l) || (numbered && NUMBER.test(l)) || /^\s+\S/.test(l))
			while (i < lines.length && (partOfList(lines[i]) || !lines[i]!.trim())) {
				if (!lines[i]!.trim() && !partOfList(lines[i + 1])) break
				body.push(lines[i++]!)
			}
			const mm =
				pend.kind === 'cards'
					? parseCards(body, heading || 'Cards', start, i, pend)
					: parseMindmap(body, heading || docTitle || 'Map', start, i)
			mm.srcTitle = heading ? headingAt : -1
			blocks.push(mm)
			born(mm)
			heading = ''
			headingAt = -1
			continue
		}

		if (QUOTE.test(line)) {
			const start = i
			const raw: string[] = []
			while (i < lines.length && QUOTE.test(lines[i]!)) raw.push(QUOTE.exec(lines[i++]!)![1]!)
			const st = parseSticky(raw, heading, start, i)
			if (st) {
				st.srcTitle = heading ? headingAt : -1
				blocks.push(st)
				born(st)
				heading = ''
				headingAt = -1
				continue
			}
			// A quote with no marker is prose, as it was: it goes into the block's note.
			for (let k = start; k < i; k++) pending.push(lines[k]!)
			continue
		}

		if (LINKS_MARK.test(line)) {
			const start = i
			i++
			const rows: string[] = []
			// The rows go on until something that is not a list item: an empty line
			// between two rows belongs to the block, an empty line at its end does not.
			while (i < lines.length && (linkRowish(lines[i]) || !lines[i]!.trim())) {
				if (!lines[i]!.trim() && !linkRowish(lines[i + 1])) break
				rows.push(lines[i++]!)
			}
			const lk = parseLinks(rows, heading || 'Links', start, i)
			lk.srcTitle = heading ? headingAt : -1
			blocks.push(lk)
			inLead = false
			heading = ''
			headingAt = -1
			continue
		}

		// Everything else is prose. Empty lines are kept only between lines of text:
		// leading and trailing ones will be trimmed by `addNote` anyway.
		if (inLead) lead.push(line)
		else if (line.trim() || pending.length) pending.push(line)
		i++
	}
	if (cur && pending.length) addNote(cur, pending.join('\n'))
	// The marker was the last thing in the file, or the only thing between two
	// headings: nobody took the place, so it is said out loud. The line itself stays
	// where it was written — no block owns it, and the write copies it over.
	if (pend.at) warn('<!-- mm: at=x,y --> stands above nothing: a place belongs to the block under it')
	if (pend.kind) warn('<!-- mm: kind=cards --> stands above nothing: a panel of cards is a list')

	assignUids(blocks)
	// The ends of the links are resolved once every block is in place: a link is
	// free to lead forward, to a diagram further down the file.
	const doc: Doc = { title: docTitle || 'Untitled', blocks, lines, warnings, view: front.view }
	const words = lead.join('\n').trim()
	if (words) doc.lead = words
	resolveLinks(doc)
	for (const b of blocks) {
		for (const l of b.links ?? []) {
			if (!l.a) warn(`a link leads nowhere: ${l.from}`)
			if (!l.b) warn(`a link leads nowhere: ${l.to}`)
			// Both ends on one object. Nothing is drawn by such a row, and without a word
			// it would look like a link that got lost on the way.
			if (l.from === l.to) warn(`a link leads to itself: ${l.from}`)
		}
	}
	// What the block was in the file and what it became after parsing. By this pair
	// `serializeDoc` later decides whether the lines can be returned verbatim; why —
	// in `types.ts`. The price is one extra write per block when a file is opened.
	for (const b of blocks) {
		b.srcLines = lines.slice(b.srcStart, b.srcEnd)
		b.srcCanon = serializeBlock(b).join('\n')
	}
	return doc
}

/**
 * Sets stable identifiers. Called after any change of structure: in a map a uid
 * depends on the place in the tree, so moving a node changes it — and that is
 * right, a moved node should count as being "in another place".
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
		// There can be several edges between one pair of nodes — in a sequence that is
		// the norm (two answers in a row from A to U). The pair in a uid is then not
		// unique, and DOM elements start being reused by the wrong edges.
		const seen = new Map<string, number>()
		for (const e of b.edges) {
			const pair = `b${bi}|${e.from.uid}>${e.to.uid}`
			const k = seen.get(pair) ?? 0
			seen.set(pair, k + 1)
			e.uid = k === 0 ? pair : `${pair}#${k}`
		}
	})
}

// ───────────────────────────── back to markdown ──────────────────────────────

/** A diagram node's text in the form it goes into the file in. */
const flowText = (t: string) => t.replace(/\n/g, '<br/>')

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

function fmtDate(t: number): string {
	const d = new Date(t)
	return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
}

export function serializeBlock(b: Block, indent = '  '): string[] {
	const body = blockBody(b, indent)
	// A sheet writes everything inside its own marker, the place included: there it
	// stands among `w=`, `h=` and the colour, and all of them are about the same
	// sheet. Two answers to one question would start disagreeing on the first move.
	if (b.kind === 'sticky') return body
	// Everything else writes what has nowhere to lie in a list or a fence into a
	// marker of its own above the block, with an empty line under it — the shape
	// `kind=links` already has, and the format is not to grow a second one. One line
	// for all the keys: a marker's contents are pairs, and two markers above one
	// block would again be two answers to one question.
	const mark: string[] = []
	if (b.kind === 'cards') {
		mark.push('kind=cards')
		if (b.color) mark.push(`color=${b.color}`)
		if (b.width) mark.push(`w=${b.width}`)
		if (b.rail) mark.push(`rail=${markVal(b.rail)}`)
		if (b.aside) mark.push(`aside=${markVal(b.aside)}`)
	}
	if (b.at) mark.push(`at=${Math.round(b.at.x)},${Math.round(b.at.y)}`)
	if (!mark.length) return body
	return [`<!-- mm: ${mark.join(' ')} -->`, '', ...body]
}

function blockBody(b: Block, indent: string): string[] {
	if (b.kind === 'table') return serializeTable(b)
	// Code is returned verbatim: in it every space matters.
	if (b.kind === 'code') return [`\`\`\`${b.lang ?? ''}`, ...(b.nodes[0]?.text ?? '').split('\n'), '```']
	if (b.kind === 'links') {
		return ['<!-- mm: kind=links -->', '', ...(b.links ?? []).map(linkLine)]
	}
	if (b.kind === 'sticky') {
		const mark = [b.picture ? 'kind=image' : 'kind=sticky']
		if (b.color) mark.push(`color=${b.color}`)
		if (b.at) mark.push(`at=${Math.round(b.at.x)},${Math.round(b.at.y)}`)
		if (b.width) mark.push(`w=${b.width}`)
		if (b.height) mark.push(`h=${b.height}`)
		if (b.size) mark.push(`size=${b.size}`)
		if (b.embed) mark.push('embed=yes')
		// The body is returned verbatim, as with code: what a person wrote inside
		// stays, together with the empty lines and their own indents.
		const body = (b.nodes[0]?.text ?? '').split('\n')
		return [`> <!-- mm: ${mark.join(' ')} -->`, ...body.map((l) => (l ? `> ${l}` : '>'))]
	}
	if (b.kind === 'sequence') {
		const out = ['```mermaid', 'sequenceDiagram']
		for (const n of b.nodes) {
			out.push(n.text === n.key ? `  participant ${n.key}` : `  participant ${n.key} as ${n.text}`)
		}
		for (const e of b.edges) {
			const tok = e.style === 'dashed' ? '-->>' : '->>'
			out.push(`  ${e.from.key} ${tok} ${e.to.key}: ${e.label}`)
		}
		out.push('```')
		return out
	}

	if (b.kind === 'board' && b.board === 'kanban') {
		const out = ['```mermaid', 'kanban']
		;(b.columns ?? []).forEach((col, i) => {
			out.push(`  ${col}`)
			for (const n of b.nodes) {
				if (n.dummy || n.col !== i) continue
				out.push(`    ${n.key}[${n.text}]`)
			}
		})
		out.push('```')
		return out
	}

	if (b.kind === 'board' && b.board === 'journey') {
		const out = ['```mermaid', 'journey']
		if (b.caption) out.push(`  title ${b.caption}`)
		let section = ''
		b.nodes.forEach((n, i) => {
			if (n.dummy) return
			const sec = b.columns?.[i] ?? ''
			if (sec !== section) {
				section = sec
				if (section) out.push(`  section ${section}`)
			}
			const actors = n.ganttSection ? `: ${n.ganttSection}` : ''
			out.push(`    ${n.text}: ${n.score ?? 3}${actors}`)
		})
		out.push('```')
		return out
	}

	if (b.kind === 'gantt') {
		const out = ['```mermaid', 'gantt']
		if (b.caption) out.push(`  title ${b.caption}`)
		out.push('  dateFormat YYYY-MM-DD')
		let section = ''
		for (const n of b.nodes) {
			if (n.dummy || n.ganttStart === undefined) continue
			if ((n.ganttSection ?? '') !== section) {
				section = n.ganttSection ?? ''
				if (section) out.push(`  section ${section}`)
			}
			const days = Math.max(1, Math.round((n.ganttEnd! - n.ganttStart!) / 86400000))
			const tags = (n.ganttTags ?? []).length ? `${n.ganttTags!.join(', ')}, ` : ''
			out.push(`  ${n.text} :${tags}${n.key}, ${fmtDate(n.ganttStart!)}, ${days}d`)
		}
		out.push('```')
		return out
	}

	if (b.kind === 'mindmap' && b.syntax === 'mermaid' && b.root) {
		const out = ['```mermaid', 'mindmap']
		const wrapOf = (n: Node) => (n.shape === 'round' ? ['', ''] : WRAP[n.shape])
		const walkTree = (n: Node, level: number) => {
			const [a, z] = wrapOf(n)
			out.push(`${indent.repeat(level + 1)}${a}${n.text}${z}`)
			for (const c of n.children) walkTree(c, level + 1)
		}
		walkTree(b.root, 0)
		out.push('```')
		return out
	}

	if (b.kind === 'cards') {
		// The sub-title stands where it was read: between the marker and the list.
		const out: string[] = b.caption ? [...b.caption.split('\n'), ''] : []
		let row = -1
		let inRow = 0
		for (const n of b.nodes) {
			if ((n.lane ?? 0) !== row) {
				// An empty line between the rows: without it a numbered list written
				// right under a bulleted one goes on being the same list.
				if (out.length && out[out.length - 1] !== '') out.push('')
				row = n.lane ?? 0
				inRow = 0
			}
			inRow++
			const props = [n.color ? `color=${n.color}` : '', n.dash ? 'line=dash' : '']
				.filter(Boolean)
				.join(' ')
			const mark = props ? ` <!-- mm: ${props} -->` : ''
			const [head = '', ...rest] = n.text.split('\n')
			const bullet = n.badge === undefined ? '-' : `${inRow}.`
			const pad = ' '.repeat(bullet.length + 1)
			// The heading is written bold only where there is a body to tell it from:
			// on a card of one line the asterisks would be emphasis nobody wrote.
			out.push(`${bullet} ${rest.length ? `**${head}**` : head}${mark}`)
			// A continuation is indented to the text column, otherwise on reading it
			// becomes an item of its own.
			for (const line of rest) out.push(`${pad}${line}`)
		}
		return out
	}

	if (b.kind === 'mindmap' && b.root) {
		const out: string[] = []
		// The line style is an edge's property, while we write nodes: we collect the
		// correspondence once, so as not to look for an edge on every item.
		const wireTo = new Map(b.edges.map((e) => [e.to, e.style]))
		const walkTree = (n: Node, level: number) => {
			for (const c of n.children) {
				const pad = indent.repeat(level)
				const box = c.checked === undefined ? '' : c.checked ? '[x] ' : '[ ] '
				// Markers go to the end of the first line: a continuation of an item
				// is its text, and service parts have no place there.
				const props = [c.color ? `color=${c.color}` : '', WIRE_MARK[wireTo.get(c) ?? 'solid'] ?? '']
					.filter(Boolean)
					.join(' ')
				const mark = props ? ` <!-- mm: ${props} -->` : ''
				const [head, ...rest] = c.text.split('\n')
				out.push(`${pad}- ${box}${head}${mark}`)
				// A continuation is indented to the text column, otherwise on reading
				// it becomes a separate item.
				for (const line of rest) out.push(`${pad}  ${box ? '    ' : ''}${line}`)
				walkTree(c, level + 1)
			}
		}
		walkTree(b.root, 0)
		return out
	}

	const out = ['```mermaid', `flowchart ${b.dir}`]
	const declared = new Set<string>()
	const decl = (n: Node) =>
		declared.has(n.key || n.id)
			? n.key || n.id
			: (declared.add(n.key || n.id),
				`${n.key || n.id}${WRAP[n.shape][0]}${flowText(n.text)}${WRAP[n.shape][1]}`)
	// Lanes are declared first: otherwise a node gets into the file before its
	// group and loses its lane on the next read.
	;(b.lanes ?? []).forEach((name, i) => {
		const inLane = b.nodes.filter((n) => !n.dummy && n.lane === i)
		if (inLane.length === 0) return
		out.push(`  subgraph ${name}`)
		for (const n of inLane) out.push(`    ${decl(n)}`)
		out.push('  end')
	})
	const nameOf = (n: Node) => n.key || n.id
	for (const e of b.edges) {
		const l = declared.has(nameOf(e.from))
			? nameOf(e.from)
			: (declared.add(nameOf(e.from)),
				`${nameOf(e.from)}${WRAP[e.from.shape][0]}${flowText(e.from.text)}${WRAP[e.from.shape][1]}`)
		const r = declared.has(nameOf(e.to))
			? nameOf(e.to)
			: (declared.add(nameOf(e.to)),
				`${nameOf(e.to)}${WRAP[e.to.shape][0]}${flowText(e.to.text)}${WRAP[e.to.shape][1]}`)
		out.push(`  ${l} ${connToken(e)} ${r}`)
	}
	for (const n of b.nodes) {
		// Placeholders live only inside the layout; in a file they have nothing to do.
		if (n.dummy || declared.has(nameOf(n))) continue
		out.push(`  ${nameOf(n)}${WRAP[n.shape][0]}${flowText(n.text)}${WRAP[n.shape][1]}`)
	}
	for (const n of b.nodes) {
		if (n.dummy || !n.color) continue
		const sw = swatchOf(n.color)
		if (!sw) continue
		// `color:` is deliberately not written: the text's colour is set by the skin,
		// not by the file, or a label would freeze light and vanish on light paper.
		out.push(`  style ${nameOf(n)} fill:${sw.fill},stroke:${sw.stroke}`)
	}
	if (b.manual) {
		for (const n of b.nodes) {
			if (n.dummy || n.mx === undefined || n.my === undefined) continue
			out.push(`  %% pos ${nameOf(n)} ${Math.round(n.mx)} ${Math.round(n.my)}`)
		}
		// The counter goes over all of a pair's edges, not only the bent ones: the
		// number must mean what it does on reading — which `a --> b` in order this is.
		const nth = new Map<string, number>()
		for (const e of b.edges) {
			const pair = `${nameOf(e.from)}\u0000${nameOf(e.to)}`
			const i = (nth.get(pair) ?? 0) + 1
			nth.set(pair, i)
			if (!e.hand?.length) continue
			const xy = e.hand.map((p) => `${Math.round(p.x)} ${Math.round(p.y)}`).join(' ')
			out.push(`  %% bend ${nameOf(e.from)} ${nameOf(e.to)}${i > 1 ? ` #${i}` : ''} ${xy}`)
		}
	}
	out.push('```')
	return out
}

/**
 * The block's lines for writing: its own from the file while the block was not
 * edited, otherwise a new write. What that preserves — in `Block.srcLines`.
 */
function blockLines(b: Block): string[] {
	const now = serializeBlock(b)
	return b.srcLines && now.join('\n') === b.srcCanon ? b.srcLines : now
}

/**
 * Rewrites in the source text only those lines that belong to diagrams.
 *
 * `drop` — the block or blocks that will not be in the write: that is how a
 * diagram is deleted, and how a sticky whose only node was deleted goes away. A
 * list — because several can be selected and deleted at once, and removing a
 * block from `doc.blocks` is not enough: its lines would then get into the write
 * as foreign text between blocks, and the block would return on the next parse.
 */
export function serializeDoc(doc: Doc, drop?: Block | Block[]): string {
	const gone = new Set<Block>(Array.isArray(drop) ? drop : drop ? [drop] : [])
	const out: string[] = []
	let cursor = 0
	for (const b of [...doc.blocks].sort((a, b2) => a.srcStart - b2.srcStart)) {
		// A dropped block goes away together with its heading: without this an empty
		// `## Heading` is left over from the deleted diagram.
		const from = gone.has(b) && b.srcTitle >= 0 ? b.srcTitle : b.srcStart
		out.push(...doc.lines.slice(cursor, from))
		if (!gone.has(b)) out.push(...blockLines(b))
		cursor = b.srcEnd
	}
	out.push(...doc.lines.slice(cursor))
	return out.join('\n').replace(/\n{3,}/g, '\n\n')
}

/**
 * Rename a block right in the source.
 *
 * The heading is not within the block's bounds, so `serializeBlock` does not write
 * it and the edit goes by the file's line. For a block with no heading of its own
 * a line is created, and then everything below moves down by two lines — which is
 * why the other blocks' bounds are fixed up right here.
 */
export function setBlockTitle(doc: Doc, b: Block, title: string) {
	b.title = title
	if (b.srcTitle >= 0) {
		doc.lines[b.srcTitle] = `## ${title}`
		return
	}
	const at = b.srcStart
	doc.lines.splice(at, 0, `## ${title}`, '')
	for (const x of doc.blocks) {
		if (x.srcStart < at) continue
		x.srcStart += 2
		x.srcEnd += 2
		if (x.srcTitle >= at) x.srcTitle += 2
	}
	b.srcTitle = at
}

// ───────────────────────────── editing diagrams ──────────────────────────────

/** A free node name inside a block — it goes into the .md as `n3[Text]`. */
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

/**
 * A card beside the one given: what the panel's own "add" does.
 *
 * A card has no children — its neighbours are the cards of its row, so the new
 * one takes the place right after it. Then the row is numbered again from one:
 * the badge is what the view draws, while the file writes the number by the
 * place in the row, and only renumbering keeps those two saying the same thing.
 */
export function addCard(b: Block, after: Node): Node {
	const n = makeNode('New card', null, 'round', freshKey(b))
	const lane = after.lane ?? 0
	const numbered = after.badge !== undefined
	n.lane = lane
	b.nodes.splice(b.nodes.indexOf(after) + 1, 0, n)
	let i = 0
	for (const m of b.nodes) {
		if ((m.lane ?? 0) !== lane) continue
		m.col = i
		if (numbered) m.badge = i + 1
		i++
	}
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

/**
 * Rebuilds the tree's derived data after a node is moved: the depth, the side and
 * the edges. A map's edges are not stored apart from the structure — they are the
 * nesting itself, so rebuilding them whole is simpler than repairing them.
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

/** A node and everything under it — so as not to drop a branch into itself. */
export function subtreeUids(n: Node): Set<string> {
	const out = new Set<string>()
	const walkTree = (x: Node) => {
		out.add(x.uid)
		for (const c of x.children) walkTree(c)
	}
	walkTree(n)
	return out
}

// ───────────────────────────── sequenceDiagram ───────────────────────────────

/**
 * A participant's name may contain a hyphen but may not end with one — otherwise
 * in a space-free `B-->>A: text` a greedy name eats the arrow's first hyphen and
 * the participant becomes "B-". Mermaid does not require spaces, so we must not
 * count on them either.
 */
const SEQ_ID = '[A-Za-z0-9_Ѐ-ӿ](?:[A-Za-z0-9_Ѐ-ӿ-]*[A-Za-z0-9_Ѐ-ӿ])?'
const SEQ_MSG = new RegExp(
	`^(${SEQ_ID})\\s*(-{1,2}>>?|-{1,2}x|-{1,2}\\))\\s*(${SEQ_ID})\\s*:\\s*(.*)$`
)
const SEQ_PART = /^(participant|actor)\s+([A-Za-z0-9_Ѐ-ӿ-]+)(?:\s+as\s+(.+))?$/i

function parseSequence(lines: string[], title: string, srcStart: number, srcEnd: number): Block {
	const nodes: Node[] = []
	const edges: Edge[] = []
	const byKey = new Map<string, Node>()

	const part = (key: string, label?: string) => {
		let n = byKey.get(key)
		if (!n) {
			n = makeNode(label ?? key, null, 'rect', key)
			byKey.set(key, n)
			nodes.push(n)
		} else if (label) n.text = label
		return n
	}

	for (const raw of lines) {
		const line = raw.replace(/%%.*$/, '').trim()
		if (!line || /^sequenceDiagram\b/i.test(line)) continue

		const p = SEQ_PART.exec(line)
		if (p) {
			part(p[2]!, p[3]?.trim())
			continue
		}
		// Block constructs are not framed yet, but we do not break on them either.
		if (/^(loop|alt|else|opt|par|and|critical|break|rect|end|activate|deactivate|autonumber|box)\b/i.test(line)) continue
		if (/^note\b/i.test(line)) continue

		const m = SEQ_MSG.exec(line)
		if (!m) continue
		const a = part(m[1]!)
		const b = part(m[3]!)
		const tok = m[2]!
		edges.push(makeEdge(a, b, m[4]!.trim(), tok.startsWith('--') ? 'dashed' : 'solid', true))
	}

	return {
		kind: 'sequence',
		title,
		root: null,
		nodes,
		edges,
		dir: 'TD',
		ox: 0,
		oy: 0,
		bounds: { x: 0, y: 0, w: 0, h: 0 },
		syntax: 'mermaid',
		deco: [],
		manual: false,
		srcStart,
		srcEnd,
		srcTitle: -1,
	}
}

// ───────────────────────────── gantt ─────────────────────────────────────────

function parseGantt(lines: string[], title: string, srcStart: number, srcEnd: number): Block {
	const nodes: Node[] = []
	let section = ''
	let caption = ''
	const byId = new Map<string, Node>()
	let cursor = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)

	for (const raw of lines) {
		const line = raw.replace(/%%.*$/, '').trim()
		if (!line || /^gantt\b/i.test(line)) continue
		if (/^(dateFormat|axisFormat|excludes|todayMarker|tickInterval|weekday)\b/i.test(line)) continue

		const t = /^title\s+(.+)$/i.exec(line)
		if (t) {
			caption = t[1]!.trim()
			continue
		}
		const sec = /^section\s+(.+)$/i.exec(line)
		if (sec) {
			section = sec[1]!.trim()
			continue
		}

		// `Name :id, 2026-01-01, 30d` — everything after the colon is parameters.
		const colon = line.indexOf(':')
		if (colon < 0) continue
		const name = line.slice(0, colon).trim()
		const parts = line
			.slice(colon + 1)
			.split(',')
			.map((x) => x.trim())
			.filter(Boolean)

		const tags: string[] = []
		let id = ''
		let start: number | null = null
		let end: number | null = null
		let dur: number | null = null
		let after = ''

		for (const p of parts) {
			if (/^(done|active|crit|milestone)$/i.test(p)) {
				tags.push(p.toLowerCase())
				continue
			}
			if (/^after\s+/i.test(p)) {
				after = p.replace(/^after\s+/i, '').trim()
				continue
			}
			const d = parseDate(p)
			if (d !== null) {
				if (start === null) start = d
				else end = d
				continue
			}
			const du = parseDuration(p)
			if (du !== null) {
				dur = du
				continue
			}
			if (!id) id = p
		}

		if (after) {
			const prev = byId.get(after)
			start = prev?.ganttEnd ?? cursor
		}
		if (start === null) start = cursor
		if (end === null) end = start + (dur ?? 86400000)

		const n = makeNode(name, null, 'rect', id || `t${nodes.length + 1}`)
		n.ganttStart = start
		n.ganttEnd = end
		n.ganttSection = section
		n.ganttTags = tags
		if (tags.includes('crit')) n.color = 'clay'
		else if (tags.includes('active')) n.color = 'blue'
		else if (tags.includes('done')) n.color = 'steel'
		nodes.push(n)
		if (id) byId.set(id, n)
		cursor = end
	}

	return {
		kind: 'gantt',
		title,
		root: null,
		nodes,
		edges: [],
		dir: 'LR',
		ox: 0,
		oy: 0,
		bounds: { x: 0, y: 0, w: 0, h: 0 },
		syntax: 'mermaid',
		deco: [],
		caption,
		manual: false,
		srcStart,
		srcEnd,
		srcTitle: -1,
	}
}

// ───────────────────────────── mermaid mindmap ───────────────────────────────

function parseMermaidMindmap(lines: string[], title: string, srcStart: number, srcEnd: number): Block {
	type Raw = { indent: number; text: string; shape: NodeShape; at: number }
	const raws: Raw[] = []

	for (const [li, raw] of lines.entries()) {
		const line = raw.replace(/%%.*$/, '')
		if (!line.trim() || /^\s*mindmap\b/.test(line)) continue
		const indent = line.length - line.trimStart().length
		let body = line.trim().replace(/::icon\([^)]*\)/g, '').replace(/:::\S+/g, '').trim()
		if (!body) continue

		// shapes: id((text)), id[text], id(text), id{{text}}
		let shape: NodeShape = 'round'
		const table: [RegExp, NodeShape][] = [
			[/^[\wЀ-ӿ-]*\(\(([\s\S]*)\)\)$/, 'circle'],
			[/^[\wЀ-ӿ-]*\{\{([\s\S]*)\}\}$/, 'hexagon'],
			[/^[\wЀ-ӿ-]*\)([\s\S]*)\($/, 'round'],
			[/^[\wЀ-ӿ-]*\[([\s\S]*)\]$/, 'rect'],
			[/^[\wЀ-ӿ-]*\(([\s\S]*)\)$/, 'round'],
		]
		for (const [re, sh] of table) {
			const m = re.exec(body)
			if (m) {
				body = m[1]!.trim()
				shape = sh
				break
			}
		}
		// Plus one: the body of a fence begins on the line after the opening ```.
		raws.push({ indent, text: body, shape, at: srcStart + 1 + li })
	}

	const first = raws[0]
	const root = makeNode(first?.text ?? title, null, first?.shape ?? 'round')
	if (first) root.srcLine = first.at
	const nodes: Node[] = [root]
	const edges: Edge[] = []
	const stack: { indent: number; node: Node }[] = [{ indent: first?.indent ?? 0, node: root }]

	for (const r of raws.slice(1)) {
		while (stack.length > 1 && r.indent <= stack[stack.length - 1]!.indent) stack.pop()
		const parent = stack[stack.length - 1]!.node
		const n = makeNode(r.text, parent, r.shape)
		n.srcLine = r.at
		parent.children.push(n)
		nodes.push(n)
		edges.push(makeEdge(parent, n, '', 'solid', false))
		stack.push({ indent: r.indent, node: n })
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
		syntax: 'mermaid',
		deco: [],
		manual: false,
		srcStart,
		srcEnd,
		srcTitle: -1,
	}
}

/** The choice of parser by the block's first significant word. */
export function parseMermaidBlock(
	body: string[],
	title: string,
	srcStart: number,
	srcEnd: number
): Block {
	const head = body.find((l) => l.trim() && !l.trim().startsWith('%%'))?.trim() ?? ''
	if (/^sequenceDiagram\b/i.test(head)) return parseSequence(body, title, srcStart, srcEnd)
	if (/^gantt\b/i.test(head)) return parseGantt(body, title, srcStart, srcEnd)
	if (/^mindmap\b/i.test(head)) return parseMermaidMindmap(body, title, srcStart, srcEnd)
	if (/^kanban\b/i.test(head)) return parseKanban(body, title, srcStart, srcEnd)
	if (/^journey\b/i.test(head)) return parseJourney(body, title, srcStart, srcEnd)
	return parseFlow(body, title, srcStart, srcEnd)
}

// ───────────────────────────── a code block ─────────────────────────────────

/**
 * A code block is the whole piece as it is, as one node.
 *
 * There is nothing to parse in it and no need: code is code precisely because
 * every space matters. So the text goes into the node verbatim, while the language
 * from the opening line is remembered apart, to put it back when writing.
 */
function parseCode(body: string[], lang: string, title: string, srcStart: number, srcEnd: number): Block {
	const n = makeNode(body.join('\n'), null, 'rect', 'code')
	return {
		kind: 'code',
		title,
		root: null,
		nodes: [n],
		edges: [],
		dir: 'TD',
		lang: lang.trim(),
		ox: 0,
		oy: 0,
		bounds: { x: 0, y: 0, w: 0, h: 0 },
		syntax: 'list',
		deco: [],
		manual: false,
		srcStart,
		srcEnd,
		srcTitle: -1,
	}
}

// ───────────────────────────── links between blocks ─────────────────────────

/*
 * A link between any two objects of the canvas, and it is the one thing in this
 * format that is not geometry.
 *
 * Geometry lives in comments — `%% pos`, `%% bend`, `at=` — because a reader has
 * no business with it. A link is not geometry: it carries a direction and a
 * label, that is to say meaning, and meaning in this format lives in text. So it
 * is a block of its own, declared by the usual marker and written as plain
 * markdown links:
 *
 *     ## Links
 *     <!-- mm: kind=links -->
 *
 *     - [growth](#ideas--growth) --> [Q1](#plan--q1): blocks
 *     - [the budget](#the-budget) -.-> [interviews](#hiring--interviews)
 *
 * Four things are taken from what exists and nothing is invented: the address is
 * `findAnchor`'s own, the arrows are the three of a flow block, the label stands
 * after a colon as on an edge of a diagram, and the marker is the format's
 * universal carrier. The gain over a comment is that the row is WORKING markdown
 * — on GitHub and in Obsidian it renders as two links one can click, and the
 * anchors are real anchors.
 */

/** The marker that opens the block. It stands on a line of its own. */
const LINKS_MARK = /^\s*<!--\s*mm:\s*kind=links\s*-->\s*$/

/**
 * A row: two markdown links, an arrow between them, a label after a colon.
 *
 * The six arrows are mermaid's own, the three of a flow block each with and
 * without a head: a person who has written one diagram needs nothing new here.
 */
const LINK_ROW =
	/^\s*[-*+]\s+\[([^\]]*)\]\((#[^)\s]+)\)\s*(<-->|<-\.->|<==>|-->|-\.->|==>|---|-\.-|===)\s*\[([^\]]*)\]\((#[^)\s]+)\)\s*(?::\s*(.*))?$/

/*
 * The two-headed tokens stand first in the alternation, and that is not a taste:
 * a regular expression takes the first branch that fits, and `-->` fits the tail
 * of `<-->` — the row would then be read as a link out of a block called `<`.
 */
const LINK_TOKEN: Record<string, { style: EdgeStyle; arrow: boolean; back?: boolean }> = {
	'<-->': { style: 'solid', arrow: true, back: true },
	'<-.->': { style: 'dashed', arrow: true, back: true },
	'<==>': { style: 'thick', arrow: true, back: true },
	'-->': { style: 'solid', arrow: true },
	'-.->': { style: 'dashed', arrow: true },
	'==>': { style: 'thick', arrow: true },
	'---': { style: 'solid', arrow: false },
	'-.-': { style: 'dashed', arrow: false },
	'===': { style: 'thick', arrow: false },
}

/** The token back from the pair: one table read the other way, so they cannot drift. */
export function linkToken(style: EdgeStyle, arrow: boolean, back = false): string {
	for (const [tok, v] of Object.entries(LINK_TOKEN)) {
		if (v.style === style && v.arrow === arrow && !!v.back === back) return tok
	}
	return arrow ? '-->' : '---'
}

/** A link's identifier: the pair of ends, and the ordinal of a repeat after it. */
export function assignLinkUids(links: Link[]) {
	const seen = new Map<string, number>()
	for (const l of links) {
		const pair = `${l.from}>${l.to}`
		const k = seen.get(pair) ?? 0
		seen.set(pair, k + 1)
		l.uid = k === 0 ? `L|${pair}` : `L|${pair}#${k}`
	}
}

/**
 * A row of the block — any list item. The block goes on for as long as the items
 * do, rather than for as long as they are CORRECT rows: a row with a mistyped
 * arrow belongs to the block that was declared, and it is there that it earns a
 * remark. Ending the block on it would turn the row into prose, silently.
 */
export const linkRowish = (l: string | undefined) => l !== undefined && /^\s*[-*+]\s+\S/.test(l)

function parseLinks(rows: string[], title: string, srcStart: number, srcEnd: number): Block {
	const links: Link[] = []
	for (const raw of rows) {
		if (!raw.trim()) continue
		// The trailing marker is taken off first: a hand-made route lives in it, and
		// without taking it off the label would swallow the comment.
		let line = raw
		let hand: { x: number; y: number }[] | undefined
		const mk = MARK.exec(line)
		if (mk) {
			for (const { key, val } of markPairs(mk[1]!)) {
				if (key === 'bend') hand = parsePoints(val)
				else warn(`<!-- mm: ${key}=… --> — I do not know such a property of a link`)
			}
			line = line.slice(0, mk.index).trimEnd()
		}
		const m = LINK_ROW.exec(line)
		if (!m) {
			warn(`a link is written as - [a](#anchor) --> [b](#anchor): ${line.trim().slice(0, 40)}`)
			continue
		}
		const tok = LINK_TOKEN[m[3]!]!
		links.push({
			uid: '',
			fromText: m[1]!,
			from: m[2]!,
			toText: m[4]!,
			to: m[5]!,
			label: (m[6] ?? '').trim(),
			style: tok.style,
			arrow: tok.arrow,
			back: tok.back,
			hand,
		})
	}
	assignLinkUids(links)
	return {
		kind: 'links',
		title,
		root: null,
		nodes: [],
		edges: [],
		links,
		dir: 'TD',
		ox: 0,
		oy: 0,
		bounds: { x: 0, y: 0, w: 0, h: 0 },
		syntax: 'list',
		deco: [],
		manual: false,
		srcStart,
		srcEnd,
		srcTitle: -1,
	}
}

/**
 * `120,40;180,40` — a route by hand, the same pairs as in `%% bend`.
 *
 * The separator is a semicolon, and that is not a taste: a marker's contents are
 * split on SPACES into `key=value` pairs, so a route written through spaces would
 * have fallen apart before it got here — the second pair would be a property with
 * no `=` in it, and the parse would complain about it instead of bending the line.
 */
function parsePoints(val: string): { x: number; y: number }[] | undefined {
	const out: { x: number; y: number }[] = []
	for (const pair of val.split(';')) {
		const m = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(pair)
		if (m) out.push({ x: Number(m[1]), y: Number(m[2]) })
	}
	return out.length ? out : undefined
}

/** One link back into its row. */
export function linkLine(l: Link): string {
	const head = `- [${l.fromText}](${l.from}) ${linkToken(l.style, l.arrow, l.back)} [${l.toText}](${l.to})`
	const body = l.label ? `${head}: ${l.label}` : head
	if (!l.hand?.length) return body
	const pts = l.hand.map((p: { x: number; y: number }) => `${Math.round(p.x)},${Math.round(p.y)}`)
	return `${body} <!-- mm: bend=${pts.join(';')} -->`
}

/**
 * Where each link's ends lead, counted anew.
 *
 * Called after a parse and again on every rebuild of the canvas: the ends are
 * text, and what that text leads to changes when a block is renamed, deleted or
 * brought back. Keeping references instead would not save the walk — they would
 * have to be rebuilt just the same — and would lose the link the first time its
 * block went away.
 *
 * An address that resolves to nothing is neither an error nor a crash. The link
 * is simply not drawn, and the remark about it is made by the parse, once.
 */
export function resolveLinks(doc: Doc) {
	const live: Link[] = []
	for (const b of doc.blocks) {
		for (const l of b.links ?? []) {
			l.a = findAnchor(doc, l.from)
			l.b = findAnchor(doc, l.to)
			l.fan = undefined
			if (l.a && l.b) live.push(l)
		}
	}
	// Links that join the same two boxes are counted into one bunch, the way round
	// not minding: "the request" down and "the answer" up leave the same side at
	// the same point, and drawn as they are counted they lie on top of each other.
	// By the resolved ends rather than by the written address — two addresses may
	// lead to one box, and on the canvas it is the box that they come out of.
	const bunch = new Map<string, Link[]>()
	const name = (end: NonNullable<Link['a']>) =>
		`${doc.blocks.indexOf(end.block)}:${end.node ? end.node.uid : ''}`
	for (const l of live) {
		const a = name(l.a!)
		const b = name(l.b!)
		const key = a < b ? `${a}|${b}` : `${b}|${a}`
		;(bunch.get(key) ?? bunch.set(key, []).get(key)!).push(l)
	}
	for (const group of bunch.values()) {
		if (group.length < 2) continue
		group.forEach((l, i) => {
			l.fan = { i, n: group.length }
		})
	}
}

// ───────────────────────────── a sticky ─────────────────────────────────────

/*
 * A sticky is a quote with a marker:
 *
 *     > <!-- mm: kind=sticky color=plum at=1240,-320 -->
 *     > ### Marketing
 *     > 1. ASO, SEO
 *
 * Why a quote rather than a fence or a heading of our own — the whole analysis is
 * in docs/plan-sticky.md. In short: a quote renders everywhere and shows there
 * exactly what it is, a comment is invisible in a render, and the lists inside
 * stay ordinary markdown.
 *
 * The condition without which the format must not be touched: a quote WITHOUT a
 * marker stays prose and goes into the block's note, as before. Not one already
 * written document changes its meaning because stickies appeared.
 */

const QUOTE = /^ {0,3}>\s?(.*)$/
/** A place: two numbers with a comma and no space — a marker splits on spaces. */
const AT = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/

/*
 * The width. 240 by default — the side of the square a sheet appears as (the
 * height is set to the same number), and the number is not ours: it is their size
 * for a new sticky. The lower limit of 48 is theirs too, and it is not a
 * "reasonable minimum" but the one below which a sheet stops being a sheet: in 48
 * pixels a word still fits, in 40 it no longer does.
 *
 * The step of the "narrower" and "wider" buttons is 48, a fifth of the default:
 * from 240 it brings you in four presses exactly to the floor rather than past it,
 * and it lands on the grid (docs/sticky-whimsical.md, section 8). The former 40
 * did neither: from 240 they led to 200, and they jumped over the floor — 80 ran
 * into 48 by clamping, that is, the button was pressed but the number was not its.
 */
export const STICKY_W = { min: 48, def: 240, max: 720, step: 48 }

/*
 * The height limits. The upper ones are the same ceilings the layout stops a
 * sheet's growth with, and they are taken from there deliberately: a height in
 * the file that the layout would immediately cut down is a record not matching
 * what is seen, and the format does not allow that. There are two ceilings
 * because the layout has two: a sticky with an embedded document has its own,
 * four times lower. The floor is shared with the width: a side is one measure.
 */
export const STICKY_H = {
	min: STICKY_W.min,
	max: STICKY_MAX_H,
	embed: STICKY_EMBED_MAX_H,
	/**
	 * A picture's ceiling is the picture's own business. A sheet is cut down
	 * because text that does not fit goes on growing without end; a picture has a
	 * size of its own and ends there. The number is the sheet's ceiling doubled —
	 * not a limit on the picture but on the canvas: four screens of one object is
	 * no longer a canvas.
	 */
	picture: STICKY_PICTURE_MAX_H,
}

/**
 * A sticky's name is given by the first line of its body: a heading by its text,
 * an ordinary line by its beginning. The name is not for show: the block is found
 * by it in ⌘K, shown by it in presentation mode and renamed by it.
 */
function stickyTitle(body: string[]): string {
	const first = body.find((l) => l.trim()) ?? ''
	// A picture's name is its alt: the row itself is a kilobyte of base64, and in a
	// caption it would say nothing at all.
	const pic = /^!\[([^\]]*)\]\(/.exec(first.trim())
	if (pic) return pic[1]!.trim() || 'A picture'
	// A sticky with an embedded document is one link in the body; its name is that
	// link's text rather than the source with the brackets.
	const link = stripLink(first)
	if (link) return link.text
	const h = HEADING.exec(first.trim())
	const t = (h ? h[2]! : first).trim().replace(/\s+/g, ' ')
	if (!t) return 'Sticky'
	return t.length > 40 ? `${t.slice(0, 40)}…` : t
}

/**
 * A quote → a sticky, or null if this is an ordinary quote. `raw` is the lines
 * already without `>`; the marker must stand on the first line, otherwise it
 * would have to be hunted all over the body and found in text that quotes it.
 */
function parseSticky(raw: string[], heading: string, srcStart: number, srcEnd: number): Block | null {
	const mk = MARK.exec(raw[0] ?? '')
	if (!mk) return null
	const pairs = markPairs(mk[1]!)
	const kind = pairs.find((p) => p.key === 'kind')?.val
	if (kind !== 'sticky' && kind !== 'image') {
		warn('<!-- mm: … --> in a quote without kind=sticky or kind=image — the quote stayed a note')
		return null
	}
	// A picture is a sticky with the paper taken off it; everything below reads the
	// same marker, and that is deliberate — the place, the width and the height
	// mean for a picture exactly what they mean for a sheet.
	const picture = kind === 'image'
	let color = ''
	let width: number | undefined
	let height: number | undefined
	let size: number | undefined
	let at: { x: number; y: number } | undefined
	let embed = false
	for (const { key, val } of pairs) {
		if (key === 'kind') continue
		else if (key === 'color') {
			if (swatchOf(val)) color = val
			else warn(`<!-- mm: color=${val} --> — I do not know such a colour`)
		} else if (key === 'at') {
			const m = AT.exec(val)
			if (m) at = { x: +m[1]!, y: +m[2]! }
			else warn(`<!-- mm: at=${val} --> — a place is written as at=x,y, with no space`)
		} else if (key === 'w') {
			const n = Number(val)
			if (Number.isFinite(n) && n > 0) width = clampW(n)
			else warn(`<!-- mm: w=${val} --> — the width is written as a number of pixels`)
		} else if (key === 'h') {
			const n = Number(val)
			// It is not clamped here: the ceiling depends on `embed=`, and that can
			// stand in the marker after `h=` too. The order of entries in a marker is
			// free, and the parser has no right to pretend otherwise.
			if (Number.isFinite(n) && n > 0) height = n
			else warn(`<!-- mm: h=${val} --> — the height is written as a number of pixels`)
		} else if (key === 'size') {
			// `auto` is the same thing as no entry at all: the size is picked by itself.
			// The word is accepted because it is natural to write it by hand, and
			// striking it out of the file for that would be impolite.
			if (val === 'auto') size = undefined
			else if (stickySize(Number(val))) size = Number(val)
			else warn(`<!-- mm: size=${val} --> — the type size comes from the scale: ${SIZE_LIST} or auto`)
		} else if (key === 'embed') embed = val !== 'no'
		else warn(`<!-- mm: ${key}=… --> — I do not know such a property`)
	}
	if (height !== undefined) height = clampH(height, embed, picture)
	const body = raw.slice(1)
	const n = makeNode(body.join('\n').replace(/^\n+|\s+$/g, ''), null, 'rect', 'sticky')
	// A sheet's body is many lines; the press lands on the first of them. Selecting
	// the whole quote would be a different promise — "here is your object" rather
	// than "here is the line you are standing on".
	n.srcLine = srcStart + 1
	return {
		kind: 'sticky',
		title: heading || stickyTitle(body),
		root: null,
		nodes: [n],
		edges: [],
		dir: 'TD',
		color,
		width,
		height,
		size,
		at,
		embed,
		picture,
		ox: 0,
		oy: 0,
		bounds: { x: 0, y: 0, w: 0, h: 0 },
		syntax: 'list',
		deco: [],
		manual: false,
		srcStart,
		srcEnd,
		srcTitle: -1,
	}
}

export const clampW = (n: number) => Math.min(STICKY_W.max, Math.max(STICKY_W.min, Math.round(n)))
export const clampH = (n: number, embed = false, picture = false) =>
	Math.min(picture ? STICKY_H.picture : embed ? STICKY_H.embed : STICKY_H.max, Math.max(STICKY_H.min, Math.round(n)))

/** The scale's steps in one line — for the remark about a crooked `size=`. */
const SIZE_LIST = STICKY_SIZES.map((s) => s.fs).join(', ')

// ───────────────────────────── a table ──────────────────────────────────────

/**
 * A markdown table is already a grid with rows and columns, and it needs no syntax
 * of its own: a header, a separator, rows. So it goes into the file as it was and
 * is reversible without a single service entry.
 *
 * A node here is a cell: `lane` is the row (zero — the header), `col` the column.
 * The same trick as on a board, so editing a cell works by itself.
 */
const TABLE_ROW = /^\s*\|(.*)\|\s*$/
const TABLE_RULE = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/

/** Split a table row into cells. An escaped `\|` does not split a cell. */
function tableCells(line: string): string[] {
	const m = TABLE_ROW.exec(line)
	const body = m ? m[1]! : line
	const out: string[] = []
	let cur = ''
	for (let i = 0; i < body.length; i++) {
		const ch = body[i]!
		if (ch === '\\' && body[i + 1] === '|') {
			cur += '|'
			i++
		} else if (ch === '|') {
			out.push(cur.trim())
			cur = ''
		} else cur += ch
	}
	out.push(cur.trim())
	return out
}

/** A table starts here: a line with pipes, and a separator under it. */
export function isTableStart(line: string, next: string | undefined): boolean {
	return TABLE_ROW.test(line) && next !== undefined && TABLE_RULE.test(next) && next.includes('-')
}

function parseTable(lines: string[], title: string, srcStart: number, srcEnd: number): Block {
	const nodes: Node[] = []
	// The separator is kept as it is: the columns' alignment is written in it, and
	// rewriting it with our own hyphens would mean losing `:---:`.
	const columns = tableCells(lines[1] ?? '')
	const rows = [lines[0]!, ...lines.slice(2)]
	rows.forEach((raw, r) => {
		tableCells(raw).forEach((text, c) => {
			const n = makeNode(text, null, 'rect', `r${r}c${c}`)
			n.lane = r
			n.col = c
			nodes.push(n)
		})
	})
	return {
		kind: 'table',
		title,
		root: null,
		nodes,
		edges: [],
		dir: 'TD',
		columns,
		ox: 0,
		oy: 0,
		bounds: { x: 0, y: 0, w: 0, h: 0 },
		syntax: 'list',
		deco: [],
		manual: false,
		srcStart,
		srcEnd,
		srcTitle: -1,
	}
}

/** Back to markdown: the same table, with the same separator. */
function serializeTable(b: Block): string[] {
	const rows = new Map<number, string[]>()
	let cols = b.columns?.length ?? 0
	for (const n of b.nodes) {
		const r = n.lane ?? 0
		const list = rows.get(r) ?? []
		list[n.col ?? 0] = n.text.replace(/\|/g, '\\|')
		rows.set(r, list)
		cols = Math.max(cols, (n.col ?? 0) + 1)
	}
	const line = (cells: string[]) =>
		`| ${Array.from({ length: cols }, (_, c) => cells[c] ?? '').join(' | ')} |`
	const out: string[] = []
	const order = [...rows.keys()].sort((a, c) => a - c)
	order.forEach((r, i) => {
		out.push(line(rows.get(r)!))
		// The separator comes right after the header and only there.
		if (i === 0) out.push(line(Array.from({ length: cols }, (_, c) => b.columns?.[c] || '---')))
	})
	return out
}

// ───────────────────────────── kanban ────────────────────────────────────────

/**
 * Mermaid's native syntax: the indent sets the nesting, the top level is the
 * columns, the nested one the cards.
 *
 *   kanban
 *     To do
 *       t1[A task]
 *     In progress
 *       t2[Another]
 */
function parseKanban(lines: string[], title: string, srcStart: number, srcEnd: number): Block {
	const nodes: Node[] = []
	const columns: string[] = []
	let base = -1

	for (const raw of lines) {
		const line = raw.replace(/%%.*$/, '')
		if (!line.trim() || /^\s*kanban\b/.test(line)) continue
		const indent = line.length - line.trimStart().length
		if (base < 0) base = indent

		const body = line.trim()
		if (indent <= base) {
			columns.push(body.replace(/\[.*\]$/, '').trim())
			continue
		}
		if (columns.length === 0) columns.push('')

		const spec = parseNodeSpec(body)
		const n = makeNode(spec?.text ?? body, null, 'rect', spec?.id ?? `k${nodes.length + 1}`)
		n.col = columns.length - 1
		n.lane = 0
		nodes.push(n)
	}

	return {
		kind: 'board',
		board: 'kanban',
		title,
		root: null,
		nodes,
		edges: [],
		dir: 'LR',
		ox: 0,
		oy: 0,
		bounds: { x: 0, y: 0, w: 0, h: 0 },
		syntax: 'mermaid',
		deco: [],
		lanes: [],
		columns,
		manual: false,
		srcStart,
		srcEnd,
		srcTitle: -1,
	}
}

// ───────────────────────────── journey ───────────────────────────────────────

/**
 * Mermaid's native syntax:
 *
 *   journey
 *     title My day
 *     section Morning
 *       Wake up: 5: Me
 *       Breakfast: 3: Me, Cat
 *
 * A rating of 1–5 is the mood; the curve is built from it, and without it a
 * journey differs in nothing from an ordinary table.
 */
function parseJourney(lines: string[], title: string, srcStart: number, srcEnd: number): Block {
	const nodes: Node[] = []
	const columns: string[] = []
	let caption = ''
	let section = ''

	for (const raw of lines) {
		const line = raw.replace(/%%.*$/, '').trim()
		if (!line || /^journey\b/i.test(line)) continue

		const t = /^title\s+(.+)$/i.exec(line)
		if (t) {
			caption = t[1]!.trim()
			continue
		}
		const sec = /^section\s+(.+)$/i.exec(line)
		if (sec) {
			section = sec[1]!.trim()
			continue
		}

		const parts = line.split(':').map((x) => x.trim())
		if (parts.length < 2) continue
		const n = makeNode(parts[0]!, null, 'rect', `j${nodes.length + 1}`)
		const score = Number(parts[1])
		if (Number.isFinite(score)) n.score = Math.min(5, Math.max(1, score))
		if (parts[2]) n.ganttSection = parts[2] // actors — shown as a caption
		n.col = columns.length
		n.lane = 0
		columns.push(section)
		nodes.push(n)
	}

	return {
		kind: 'board',
		board: 'journey',
		title,
		root: null,
		nodes,
		edges: [],
		dir: 'LR',
		ox: 0,
		oy: 0,
		bounds: { x: 0, y: 0, w: 0, h: 0 },
		syntax: 'mermaid',
		deco: [],
		caption,
		lanes: [],
		columns,
		manual: false,
		srcStart,
		srcEnd,
		srcTitle: -1,
	}
}

/**
 * A heading's anchor — the same as GitHub makes: lower case, spaces into hyphens,
 * punctuation away. Non-Latin letters stay as they are: GitHub and Obsidian keep
 * them in anchors.
 */
export const slug = (s: string) =>
	s
		.toLowerCase()
		.trim()
		.replace(/[^\p{L}\p{N} _-]+/gu, '')
		// Every space gets its own hyphen, as on GitHub: collapsing them would be
		// prettier, but then the link would stop matching its anchor.
		.replace(/ /g, '-')

/**
 * The address of a library document in a link.
 *
 * What addresses it is the name, not the identifier: the identifier lives in one
 * browser and survives neither exporting the file nor passing it on, while the
 * name survives — and the same link opens the neighbouring file in someone else's
 * reader.
 *
 * A space inside round brackets breaks the link, so in the address it is `%20`.
 * And a name that cannot be a file name — one with a colon, a slash, a hash or a
 * question mark — goes into the address as a slug: `[Launch: plan](launch-plan.md)`.
 * A document at such an address is still found: the search by name compares slugs
 * as well.
 */
export function docHref(title: string): string {
	const plain = `${title.trim().replace(/ /g, '%20')}.md`
	if (docName(plain)) return plain
	const s = slug(title)
	// A name made of punctuation alone has nothing to address it by: its slug is
	// empty, and `.md` is not a name. We leave it as it is, and the sheet will say
	// honestly that there is no document at such a link.
	return s ? `${s}.md` : plain
}

/** The body of a window sheet: one link to a document, and nothing else. */
export const docBody = (title: string) => `[${title}](${docHref(title)})`

/**
 * The address of the n-th name among names that repeat — the rule of a heading's
 * anchor everywhere, GitHub included: the first `## Report` is `#report`, the
 * second `#report-1`, the third `#report-2`. Without it two objects of one name
 * share one address and the second of them cannot be pointed at: measured on two
 * sheets both called "New sticky", a link drawn to the lower one came out at the
 * upper one, because `#new-sticky` is found by the first block of that name.
 */
function nthSlug(all: string[], i: number): string {
	const base = all[i] ?? ''
	if (!base) return ''
	let seen = 0
	for (let k = 0; k < i; k++) if (all[k] === base) seen++
	return seen ? `${base}-${seen}` : base
}

/** `nthSlug` read the other way round: which of the namesakes `base-N` means. */
function nthOf<T>(names: string[], want: string, items: T[]): T | null {
	const cut = /^(.+)-(\d+)$/.exec(want)
	if (!cut) return null
	const base = cut[1]!
	const nth = Number(cut[2])
	let seen = 0
	for (let i = 0; i < names.length; i++) {
		if (names[i] !== base) continue
		if (seen++ === nth) return items[i] ?? null
	}
	return null
}

/**
 * A node's name inside its block: the file's key, or the slug of its words.
 *
 * A card's key is not the file's. A list item has no name to be called by, and
 * `c3` is ours — made up to keep the element on the canvas while the text under
 * it is edited. So a card is named by its heading, the way a sheet is named by
 * the first line of its body.
 */
const nodeKey = (n: Node, b?: Block) =>
	(b?.kind === 'cards' ? '' : n.key.toLowerCase()) || slug(nodeWords(n, b))

/**
 * Where an internal link leads.
 *
 * `#publishing-algorithm` — to a block, and this is an ordinary heading anchor: it
 * works in any markdown reader. `#publishing-algorithm--check` — to a node inside
 * it as well; for a foreign reader that is simply a non-existent anchor, that is,
 * the link degrades softly into a link to the document. The same border as with
 * `%% pos`: for mermaid it is a comment, for us — coordinates.
 */
export function findAnchor(doc: Doc, href: string): { block: Block; node: Node | null } | null {
	const raw = href.replace(/^#/, '').trim()
	if (!raw) return null
	const [head = '', key = ''] = raw.split('--')
	// A namesake's `-1` is tried after the plain name, never before it: a block
	// really called "Report 1" owns `#report-1` by its own name, and it was finding
	// it long before the namesakes learned to be addressed at all.
	const block =
		doc.blocks.find((b) => slug(b.title) === head) ??
		nthOf(
			doc.blocks.map((b) => slug(b.title)),
			head,
			doc.blocks
		)
	if (!block) return null
	if (!key) return { block, node: null }
	// The key as the file spells it comes first, and only then the same key in any
	// case: a diagram's names are case-sensitive (`A` and `a` may be two nodes),
	// while an anchor written by hand is lower case — that is what anchors are
	// everywhere. By the slug of the text last of all: it is already lower case.
	const node =
		block.nodes.find((n) => n.key === key) ??
		block.nodes.find((n) => n.key.toLowerCase() === key.toLowerCase()) ??
		block.nodes.find((n) => slug(nodeWords(n, block)) === key) ??
		nthOf(
			block.nodes.map((n) => nodeKey(n, block)),
			key,
			block.nodes
		) ??
		null
	return { block, node }
}

/**
 * The address of an object — `findAnchor` read the other way round, and the two
 * must be read as a pair: whatever this one writes, that one has to find.
 *
 * A sheet and a code block are addressed by the block itself: each of them is one
 * node and that node is the whole block, so two addresses for one object would be
 * a difference invented rather than found. A node of a map or of a diagram is
 * addressed inside its block, by its key where the file gave it one (`A`) and by
 * the slug of its text where it did not.
 *
 * Empty means there is nothing to address it by: a block whose name is made of
 * punctuation alone has no anchor, and neither has a node with no text. The caller
 * then has something to say to the person, which is better than a link written to
 * `#`.
 */
/**
 * A node's words — its text with a whole-text link reduced to what is seen.
 *
 * A node may be one markdown link, and `[Ads](#map--growth)` is shown as "Ads".
 * Addressed by its markup it would get an anchor with brackets and a second `--`
 * in it, which the search then splits in the wrong place. One is addressed by what
 * one reads.
 */
const nodeWords = (n: Node, b?: Block) => {
	const t = stripLink(n.text)?.text ?? n.text
	// A card is a heading with a body under it, and the heading is its name: an
	// address built out of the body would be one nobody could write by hand.
	return b?.kind === 'cards' ? (t.split('\n')[0] ?? t) : t
}

export function anchorOf(doc: Doc, block: Block, node: Node | null): string {
	const at = doc.blocks.indexOf(block)
	// The document is needed for one thing only: namesakes. Which "New sticky" this
	// one is can be told by nothing but its place among the others.
	const head =
		at < 0
			? slug(block.title)
			: nthSlug(
					doc.blocks.map((b) => slug(b.title)),
					at
				)
	if (!head) return ''
	if (!node || block.kind === 'sticky' || block.kind === 'code') return `#${head}`
	// Lower case, like every other anchor in the format: a diagram's name may be
	// `A`, and `#plan--A` among a dozen lower-case rows reads as a slip. What finds
	// it is `findAnchor`, and it compares the key in any case.
	const i = block.nodes.indexOf(node)
	const key =
		i < 0
			? nodeKey(node, block)
			: nthSlug(
					block.nodes.map((n) => nodeKey(n, block)),
					i
				)
	return key ? `#${head}--${key}` : `#${head}`
}

/**
 * A sheet's name follows its text.
 *
 * A sheet writes no heading of its own, so the name is derived at the parse from
 * the first line of the body. An edit on the canvas changed the body and left the
 * name as it was — and everything that reads a name went on reading the old one:
 * the caption, the outline, and worst of all a link's address, which is the name's
 * slug. Measured: a sheet typed over to "wwwww" kept the name "New sticky", and a
 * link drawn to it landed on the other sheet still called that. A block the file
 * names by a heading of its own (`srcTitle`) is not touched: there the name is the
 * person's, not a derivative of the body.
 */
export function refreshTitles(doc: Doc) {
	for (const b of doc.blocks) {
		if (b.kind !== 'sticky' || b.srcTitle >= 0) continue
		b.title = stickyTitle((b.nodes[0]?.text ?? '').split('\n'))
	}
}

/**
 * The words of a link's end: the object's name as it is seen on the canvas.
 *
 * They are written into the file once and are not kept in step with the object
 * afterwards. That is the point of a markdown link having text apart from its
 * address: a row may deliberately read "the budget" while pointing at a block
 * named "Finance", and a rename is no reason to take those words away.
 *
 * Square brackets and line breaks are taken out: the text lives inside square
 * brackets, and there it can hold neither.
 */
export function anchorText(block: Block, node: Node | null): string {
	const raw =
		!node || block.kind === 'sticky' || block.kind === 'code' ? block.title : nodeWords(node, block)
	const flat = raw
		.replace(/\s+/g, ' ')
		.replace(/[[\]]/g, '')
		.trim()
	return flat || block.title
}
