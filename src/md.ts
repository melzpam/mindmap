import { parseDate, parseDuration } from './layout/gantt.ts'
import { STICKY_EMBED_MAX_H, STICKY_MAX_H, STICKY_SIZES, stickySize } from './layout/sticky.ts'
import { stripLink } from './inline.ts'
import { colorFromFill, swatchOf } from './palette.ts'
import type { Block, Doc, DocView, Edge, EdgeStyle, FlowDirection, Node, NodeShape } from './types.ts'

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
		branch: 0,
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
/** `- [ ] текст` и `- [x] текст` — штатный синтаксис списка задач. */
const TASK = /^\[([ xX])\]\s+(.*)$/

/**
 * `- Риски <!-- mm: color=clay line=thick -->` — свойства ветки, которым
 * в списке негде лежать: у пункта нет ни атрибутов, ни директив.
 *
 * Носитель — комментарий HTML: в markdown он законен, в GitHub и Obsidian
 * невидим, а для нас это данные. Та же граница, что у `%% pos` внутри
 * mermaid.
 *
 * Форма взята у markmap, где тот же приём называется «магическим
 * комментарием» (`<!-- markmap: fold -->` на пункте списка). Пространство
 * имён и `ключ=значение` вместо короткого `<!--c:clay-->` стоят нескольких
 * лишних знаков, но читаются без документации, не сталкиваются с чужим
 * комментарием в чужом документе и оставляют место следующим ключам.
 */
const MARK = /\s*<!--\s*mm:\s*([^>]*?)\s*-->\s*$/

/**
 * Содержимое метки — в пары. Ключи здесь не толкуются: у пункта списка свой
 * набор, у стикера свой, а правило записи и жалоба на его нарушение общие,
 * иначе два места начнут расходиться в мелочах.
 */
function markPairs(body: string): { key: string; val: string }[] {
	const out: { key: string; val: string }[] = []
	for (const pair of body.split(/\s+/)) {
		const eq = pair.indexOf('=')
		if (eq < 0) {
			if (pair) warn(`<!-- mm: ${pair} --> — свойство пишется как ключ=значение`)
			continue
		}
		out.push({ key: pair.slice(0, eq), val: pair.slice(eq + 1) })
	}
	return out
}

/*
 * Замечания разбора. Собираются в один список на документ, потому что
 * вопрос у человека один: «что из написанного мной не приняли». Молчать
 * тут нельзя: метку легко написать с опечаткой, и без ответа она выглядит
 * как не работающая возможность.
 */
let warnings: string[] = []
const warn = (msg: string) => {
	// Одно и то же замечание на двадцати строках — это одно замечание.
	if (!warnings.includes(msg) && warnings.length < 40) warnings.push(msg)
}

/** `line=` — начертание линии к родителю. Сплошная метки не пишет: она по умолчанию. */
const WIRE: Record<string, EdgeStyle> = { dash: 'dashed', thick: 'thick' }
const WIRE_MARK: Partial<Record<EdgeStyle, string>> = { dashed: 'line=dash', thick: 'line=thick' }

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

	let last: Node | null = null
	let lastContent = 0

	for (const line of lines) {
		const m = BULLET.exec(line)
		if (!m) {
			// Строка без маркера, вдвинутая под текст предыдущего пункта, —
			// это его продолжение. Так markdown и задаёт многострочный пункт.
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
		// Метка снимается до разбора галочки: она стоит в конце строки
		// и иначе уехала бы в текст пункта. Руками могли написать и две
		// подряд, поэтому снимаем справа налево, пока снимается.
		let tint = ''
		let wire: EdgeStyle = 'solid'
		for (;;) {
			const mk = MARK.exec(text)
			if (!mk) break
			for (const { key, val } of markPairs(mk[1]!)) {
				if (key === 'color') tint ||= val
				else if (key === 'line') {
					if (WIRE[val]) wire = WIRE[val]!
					else warn(`<!-- mm: line=${val} --> — не знаю такой линии`)
				} else warn(`<!-- mm: ${key}=… --> — не знаю такого свойства`)
			}
			text = text.slice(0, mk.index).trimEnd()
		}
		const task = TASK.exec(text)
		const node = makeNode(task ? task[2]!.trim() : text, parent)
		if (task) node.checked = task[1]!.toLowerCase() === 'x'
		if (tint) node.color = tint

		parent.children.push(node)
		nodes.push(node)
		edges.push(makeEdge(parent, node, '', wire, false))
		stack.push({ indent, node })
		last = node
		// Колонка, с которой начинается текст пункта: продолжение должно
		// стоять не левее её, иначе это уже новый пункт верхнего уровня.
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

// ───────────────────────────── flow: подмножество mermaid ────────────────────

/** `A[Текст]`, `B{Развилка}`, `C([Старт])`, одинокое `D`. */
function parseNodeSpec(spec: string): { id: string; text: string; shape: NodeShape } | null {
	const s = spec.trim()
	if (!s) return null
	const m = /^([A-Za-z0-9_Ѐ-ӿ][\wЀ-ӿ-]*)\s*([\s\S]*)$/.exec(s)
	if (!m) return null
	const id = m[1]!
	const rest = m[2]!.trim()

	// В подписях mermaid перенос строки пишется как <br/>: это его штатный
	// способ, и так подпись остаётся многострочной и в GitHub.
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

/**
 * `%% bend <\u043E\u0442\u043A\u0443\u0434\u0430> <\u043A\u0443\u0434\u0430> [#n] x y x y \u2026` \u2014 \u043C\u0430\u0440\u0448\u0440\u0443\u0442 \u0441\u0432\u044F\u0437\u0438, \u0432\u044B\u0441\u0442\u0430\u0432\u043B\u0435\u043D\u043D\u044B\u0439 \u0440\u0443\u043A\u0430\u043C\u0438.
 *
 * \u0422\u0430 \u0436\u0435 \u043F\u0440\u0438\u0440\u043E\u0434\u0430, \u0447\u0442\u043E \u0443 `%% pos`: \u0434\u043B\u044F mermaid \u044D\u0442\u043E \u043A\u043E\u043C\u043C\u0435\u043D\u0442\u0430\u0440\u0438\u0439, \u0434\u043B\u044F \u043D\u0430\u0441 \u2014
 * \u043A\u043E\u043E\u0440\u0434\u0438\u043D\u0430\u0442\u044B, \u0438 \u0444\u0430\u0439\u043B \u043E\u0441\u0442\u0430\u0451\u0442\u0441\u044F \u0432\u0430\u043B\u0438\u0434\u043D\u043E\u0439 \u0441\u0445\u0435\u043C\u043E\u0439 \u0432\u0435\u0437\u0434\u0435, \u0433\u0434\u0435 \u0435\u0433\u043E \u043E\u0442\u043A\u0440\u043E\u044E\u0442.
 * `#n` \u043F\u043E\u044F\u0432\u043B\u044F\u0435\u0442\u0441\u044F, \u043A\u043E\u0433\u0434\u0430 \u043C\u0435\u0436\u0434\u0443 \u043E\u0434\u043D\u043E\u0439 \u043F\u0430\u0440\u043E\u0439 \u0443\u0437\u043B\u043E\u0432 \u0441\u0432\u044F\u0437\u0435\u0439 \u043D\u0435\u0441\u043A\u043E\u043B\u044C\u043A\u043E: \u0431\u0435\u0437 \u043D\u043E\u043C\u0435\u0440\u0430
 * \u0432\u0435\u0441\u044C \u043C\u0430\u0440\u0448\u0440\u0443\u0442 \u0434\u043E\u0441\u0442\u0430\u043B\u0441\u044F \u0431\u044B \u043F\u0435\u0440\u0432\u043E\u0439 \u0438\u0437 \u043D\u0438\u0445. \u041D\u0443\u043C\u0435\u0440\u0430\u0446\u0438\u044F \u0441 \u0435\u0434\u0438\u043D\u0438\u0446\u044B, \u0438 \u043F\u0435\u0440\u0432\u043E\u0439 \u043D\u043E\u043C\u0435\u0440
 * \u043D\u0435 \u043F\u0438\u0448\u0435\u0442\u0441\u044F \u2014 \u0441\u0442\u0440\u043E\u043A\u0430 \u0438 \u0442\u0430\u043A \u0447\u0438\u0442\u0430\u0435\u0442\u0441\u044F \u0433\u043B\u0430\u0437\u0430\u043C\u0438.
 */
const BEND =
	/^%%\s*bend\s+([\w\u0400-\u04FF-]+)\s+([\w\u0400-\u04FF-]+)(?:\s+#(\d+))?\s+(-?[\d.]+(?:\s+-?[\d.]+)*)\s*$/

/** `style n1 fill:#23344f,stroke:#3b82f6` — штатная директива mermaid. */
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
		// Узел принадлежит той дорожке, где его впервые упомянули.
		if (lane >= 0) node.lane = lane
		byId.set(parsed.id, node)
		nodes.push(node)
		return node
	}

	for (const raw of lines) {
		const t = raw.trim()
		// Строка с нашей меткой, которая не разобралась, — почти всегда
		// опечатка, и промолчать о ней хуже всего: человек решит, что
		// возможности нет.
		if (/^%%\s*(pos|bend)\b/.test(t) && !POS.test(t) && !BEND.test(t)) {
			warn(`не разобрал: ${t.slice(0, 48)}`)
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
			// Нечётный хвост отбрасываем: половина точки — не точка.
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
		// subgraph — это дорожка: так swimlane пишут в mermaid и сегодня,
		// поэтому собственного синтаксиса для него заводить не надо.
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
		const c = colors.get(n.key)
		if (c) n.color = c
		const p = pos.get(n.key)
		if (!p) continue
		n.mx = p.x
		n.my = p.y
	}
	// Маршрут ищет свою связь по именам концов, а среди нескольких связей
	// одной пары — по порядку объявления: тому же, в котором их считали выше.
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

// ───────────────────────────── документ целиком ──────────────────────────────

const FENCE = /^```\s*(mermaid|flow|flowchart|graph)\s*$/i

/** Любая ограда кода. Что внутри — решает `FENCE`: mermaid или просто код. */
const ANY_FENCE = /^```(.*)$/
const HEADING = /^(#{1,6})\s+(.*)$/

/*
 * Начальный блок документа — то, что в markdown называют frontmatter.
 *
 * Полного YAML здесь нет и не будет: нам нужны четыре ключа со значениями
 * из списка, и разбирать ради них чужой формат целиком значило бы принести
 * в проект парсер больше самого проекта. Читаем ровно `mm:` и вдвинутые
 * под ним `ключ: значение`; всё остальное в блоке — чужое, и мы его
 * не трогаем, но и не теряем: строки остаются в файле как были.
 */
const VIEW_VALUES: Record<string, readonly string[]> = {
	skin: ['dark', 'light'],
	theme: ['card', 'branch', 'classic'],
	grow: ['h', 'v'],
	lines: ['curvy', 'angular'],
}

/** Разобрать начальный блок. Возвращает вид и номер строки за ним. */
function parseFront(lines: string[]): { view: DocView; end: number } {
	const view: DocView = {}
	if (lines[0]?.trim() !== '---') return { view, end: 0 }
	let end = 1
	while (end < lines.length && lines[end]!.trim() !== '---') end++
	if (end >= lines.length) return { view, end: 0 } // не закрыт — это не блок
	let inside = false
	for (let i = 1; i < end; i++) {
		const line = lines[i]!
		if (/^mm:\s*$/.test(line.trim())) {
			inside = true
			continue
		}
		// Невдвинутый ключ закрывает наш раздел: дальше чужие настройки.
		if (inside && !/^\s/.test(line) && line.trim()) inside = false
		if (!inside) continue
		// Ключ — что угодно без пробелов и двоеточия: незнакомое слово должно
		// получить замечание, а не пройти мимо из-за того, что оно не латиницей.
		const m = /^\s+([^\s:]+)\s*:\s*(.+?)\s*$/.exec(line)
		if (!m) continue
		const key = m[1]!
		const val = m[2]!.replace(/^['"]|['"]$/g, '')
		const allowed = VIEW_VALUES[key]
		if (!allowed) warn(`mm: ${key} — не знаю такой настройки вида`)
		else if (!allowed.includes(val)) warn(`mm: ${key}: ${val} — можно ${allowed.join(', ')}`)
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

	// Начальный блок пропускаем целиком: он уже разобран, а в прозу ему
	// нельзя — иначе настройки вида станут заметкой первой схемы.
	let i = front.end
	// Где стоит строка заголовка: по ней блок потом переименовывают и вместе
	// с ней удаляют. Сам заголовок в границы блока не входит — его пишет
	// не `serializeBlock`, а общий обход документа.
	let headingAt = -1

	/*
	 * Текст, не ставший ни схемой, ни узлом, становится заметкой блока,
	 * рядом с которым написан. Правило одно: после заголовка проза относится
	 * к тому, что заголовок вводит, то есть к СЛЕДУЮЩЕМУ блоку; без заголовка
	 * между ними — к ПРЕДЫДУЩЕМУ, как замечание к только что нарисованному.
	 *
	 * Поэтому заголовок обнуляет «текущий блок»: пока его нет, проза копится
	 * и достаётся тому, кто появится следом.
	 */
	let cur: Block | null = null
	let pending: string[] = []

	const addNote = (b: Block, text: string) => {
		const t = text.replace(/^\n+|\s+$/g, '')
		if (t) b.note = b.note ? `${b.note}\n\n${t}` : t
	}
	/**
	 * Блок родился. Прозу, которая ждала, он забирает себе только если
	 * ждала она после заголовка: без заголовка между нею и предыдущим блоком
	 * это замечание к предыдущему, а не вступление к этому.
	 */
	const born = (b: Block) => {
		if (pending.length) addNote(cur ?? b, pending.join('\n'))
		pending = []
		cur = b
	}

	while (i < lines.length) {
		const line = lines[i]!

		const h = HEADING.exec(line)
		if (h) {
			// Проза перед заголовком принадлежала предыдущему блоку, и, если
			// его не было, пропадает: относить её к тому, что начнётся после
			// чужого заголовка, было бы враньём.
			if (cur && pending.length) addNote(cur, pending.join('\n'))
			pending = []
			cur = null
			if (h[1]!.length === 1 && !docTitle) docTitle = h[2]!.trim()
			else {
				heading = h[2]!.trim()
				headingAt = i
			}
			i++
			continue
		}

		const fence = ANY_FENCE.exec(line.trim())
		if (fence) {
			const start = i
			const mermaid = FENCE.test(line.trim())
			i++
			const body: string[] = []
			while (i < lines.length && !/^```/.test(lines[i]!.trim())) body.push(lines[i++]!)
			if (i < lines.length) i++ // закрывающий ```
			const blk = mermaid
				? parseMermaidBlock(body, heading || 'Схема', start, i)
				: parseCode(body, fence[1] ?? '', heading || 'Код', start, i)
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
			const tb = parseTable(body, heading || 'Таблица', start, i)
			tb.srcTitle = heading ? headingAt : -1
			blocks.push(tb)
			born(tb)
			heading = ''
			headingAt = -1
			continue
		}

		if (BULLET.test(line)) {
			const start = i
			const body: string[] = []
			// Блок карты — это не только строки с маркером: вдвинутые строки
			// без маркера продолжают предыдущий пункт и должны попасть сюда же,
			// иначе разбор оборвётся на первой из них.
			const partOfList = (l: string | undefined) =>
				l !== undefined && (BULLET.test(l) || /^\s+\S/.test(l))
			while (i < lines.length && (partOfList(lines[i]) || !lines[i]!.trim())) {
				if (!lines[i]!.trim() && !partOfList(lines[i + 1])) break
				body.push(lines[i++]!)
			}
			const mm = parseMindmap(body, heading || docTitle || 'Карта', start, i)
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
			// Цитата без метки — проза, какой и была: уйдёт в заметку блока.
			for (let k = start; k < i; k++) pending.push(lines[k]!)
			continue
		}

		// Всё остальное — проза. Пустые строки держим только между строками
		// текста: ведущие и хвостовые всё равно срежет `addNote`.
		if (line.trim() || pending.length) pending.push(line)
		i++
	}
	if (cur && pending.length) addNote(cur, pending.join('\n'))

	assignUids(blocks)
	// Чем блок был в файле и чем стал после разбора. По этой паре `serializeDoc`
	// потом решает, можно ли вернуть строки дословно; зачем — в `types.ts`.
	// Цена — одна лишняя запись каждого блока при открытии файла.
	for (const b of blocks) {
		b.srcLines = lines.slice(b.srcStart, b.srcEnd)
		b.srcCanon = serializeBlock(b).join('\n')
	}
	return { title: docTitle || 'Без названия', blocks, lines, warnings, view: front.view }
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
		// Между одной парой узлов может быть несколько связей — в sequence это
		// норма (два ответа подряд от A к U). Пара в uid тогда не уникальна,
		// и элементы DOM начинают переиспользоваться не теми рёбрами.
		const seen = new Map<string, number>()
		for (const e of b.edges) {
			const pair = `b${bi}|${e.from.uid}>${e.to.uid}`
			const k = seen.get(pair) ?? 0
			seen.set(pair, k + 1)
			e.uid = k === 0 ? pair : `${pair}#${k}`
		}
	})
}

// ───────────────────────────── обратно в markdown ────────────────────────────

/** Текст узла схемы в том виде, в каком он уходит в файл. */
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
	if (b.kind === 'table') return serializeTable(b)
	// Код возвращается дословно: в нём значим каждый пробел.
	if (b.kind === 'code') return [`\`\`\`${b.lang ?? ''}`, ...(b.nodes[0]?.text ?? '').split('\n'), '```']
	if (b.kind === 'sticky') {
		const mark = ['kind=sticky']
		if (b.color) mark.push(`color=${b.color}`)
		if (b.at) mark.push(`at=${Math.round(b.at.x)},${Math.round(b.at.y)}`)
		if (b.width) mark.push(`w=${b.width}`)
		if (b.height) mark.push(`h=${b.height}`)
		if (b.size) mark.push(`size=${b.size}`)
		if (b.embed) mark.push('embed=yes')
		// Тело возвращается дословно, как у кода: что человек написал внутри,
		// то и остаётся, вместе с пустыми строками и своими отступами.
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

	if (b.kind === 'mindmap' && b.root) {
		const out: string[] = []
		// Начертание линии — свойство ребра, а пишем мы узлы: собираем
		// соответствие один раз, чтобы не искать ребро на каждый пункт.
		const wireTo = new Map(b.edges.map((e) => [e.to, e.style]))
		const walkTree = (n: Node, level: number) => {
			for (const c of n.children) {
				const pad = indent.repeat(level)
				const box = c.checked === undefined ? '' : c.checked ? '[x] ' : '[ ] '
				// Метки уезжают в конец первой строки: продолжение пункта —
				// это его текст, и служебному там не место.
				const props = [c.color ? `color=${c.color}` : '', WIRE_MARK[wireTo.get(c) ?? 'solid'] ?? '']
					.filter(Boolean)
					.join(' ')
				const mark = props ? ` <!-- mm: ${props} -->` : ''
				const [head, ...rest] = c.text.split('\n')
				out.push(`${pad}- ${box}${head}${mark}`)
				// Продолжение вдвигается до колонки текста, иначе при чтении
				// оно станет отдельным пунктом.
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
	// Дорожки объявляются первыми: иначе узел попадёт в файл раньше своей
	// группы и при следующем чтении потеряет дорожку.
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
		// Пустышки живут только внутри раскладки; в файле им делать нечего.
		if (n.dummy || declared.has(nameOf(n))) continue
		out.push(`  ${nameOf(n)}${WRAP[n.shape][0]}${flowText(n.text)}${WRAP[n.shape][1]}`)
	}
	for (const n of b.nodes) {
		if (n.dummy || !n.color) continue
		const sw = swatchOf(n.color)
		if (!sw) continue
		// `color:` намеренно не пишем: цвет текста задаёт шкура, а не файл,
		// иначе подпись застывала бы светлой и пропадала на светлой бумаге.
		out.push(`  style ${nameOf(n)} fill:${sw.fill},stroke:${sw.stroke}`)
	}
	if (b.manual) {
		for (const n of b.nodes) {
			if (n.dummy || n.mx === undefined || n.my === undefined) continue
			out.push(`  %% pos ${nameOf(n)} ${Math.round(n.mx)} ${Math.round(n.my)}`)
		}
		// Счётчик идёт по всем связям пары, а не только по гнутым: номер должен
		// значить то же самое, что при чтении, — который по счёту это `a --> b`.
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
 * Строки блока для записи: свои из файла, пока блок не правили, иначе новая
 * запись. Что при этом сберегается — в `Block.srcLines`.
 */
function blockLines(b: Block): string[] {
	const now = serializeBlock(b)
	return b.srcLines && now.join('\n') === b.srcCanon ? b.srcLines : now
}

/**
 * Переписывает в исходном тексте только те строки, что принадлежат схемам.
 *
 * `drop` — блок или блоки, которых в записи не будет: так удаляется схема
 * и так же уходит листок, у которого удалили единственный узел. Списком —
 * потому что выделить и удалить можно несколько разом, а убрать блок из
 * `doc.blocks` недостаточно: его строки тогда попадут в запись как чужой
 * текст между блоками, и блок вернётся при следующем разборе.
 */
export function serializeDoc(doc: Doc, drop?: Block | Block[]): string {
	const gone = new Set<Block>(Array.isArray(drop) ? drop : drop ? [drop] : [])
	const out: string[] = []
	let cursor = 0
	for (const b of [...doc.blocks].sort((a, b2) => a.srcStart - b2.srcStart)) {
		// Выброшенный блок уходит вместе со своим заголовком: без этого
		// от удалённой схемы остаётся пустой `## Заголовок`.
		const from = gone.has(b) && b.srcTitle >= 0 ? b.srcTitle : b.srcStart
		out.push(...doc.lines.slice(cursor, from))
		if (!gone.has(b)) out.push(...blockLines(b))
		cursor = b.srcEnd
	}
	out.push(...doc.lines.slice(cursor))
	return out.join('\n').replace(/\n{3,}/g, '\n\n')
}

/**
 * Переименовать блок прямо в исходнике.
 *
 * Заголовок в границы блока не входит, поэтому `serializeBlock` его не пишет
 * и правка идёт по строке файла. Блоку без своего заголовка строка заводится,
 * и тогда всё, что ниже, съезжает на две строки — поэтому границы остальных
 * блоков поправляются здесь же.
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

// ───────────────────────────── sequenceDiagram ───────────────────────────────

/**
 * Имя участника может содержать дефис, но не может им кончаться — иначе
 * в записи без пробелов `B-->>A: текст` жадное имя съедает первый дефис
 * стрелки и участником становится «B-». Пробелы mermaid не требует, значит
 * и нам нельзя на них рассчитывать.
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
		// Блочные конструкции пока не рисуем рамкой, но и не ломаемся на них.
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

		// `Название :id, 2026-01-01, 30d` — всё после двоеточия это параметры.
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
	type Raw = { indent: number; text: string; shape: NodeShape }
	const raws: Raw[] = []

	for (const raw of lines) {
		const line = raw.replace(/%%.*$/, '')
		if (!line.trim() || /^\s*mindmap\b/.test(line)) continue
		const indent = line.length - line.trimStart().length
		let body = line.trim().replace(/::icon\([^)]*\)/g, '').replace(/:::\S+/g, '').trim()
		if (!body) continue

		//形: id((текст)), id[текст], id(текст), id{{текст}}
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
		raws.push({ indent, text: body, shape })
	}

	const first = raws[0]
	const root = makeNode(first?.text ?? title, null, first?.shape ?? 'round')
	const nodes: Node[] = [root]
	const edges: Edge[] = []
	const stack: { indent: number; node: Node }[] = [{ indent: first?.indent ?? 0, node: root }]

	for (const r of raws.slice(1)) {
		while (stack.length > 1 && r.indent <= stack[stack.length - 1]!.indent) stack.pop()
		const parent = stack[stack.length - 1]!.node
		const n = makeNode(r.text, parent, r.shape)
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

/** Выбор разбора по первому значимому слову блока. */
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

// ───────────────────────────── блок кода ────────────────────────────────────

/**
 * Блок кода — это весь кусок как есть, одним узлом.
 *
 * Разбирать его нечего и не надо: код тем и код, что значение имеет каждый
 * пробел. Поэтому текст едет в узел дословно, а язык из открывающей строки
 * запоминается отдельно, чтобы вернуть его на место при записи.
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

// ───────────────────────────── стикер ───────────────────────────────────────

/*
 * Стикер — цитата с меткой:
 *
 *     > <!-- mm: kind=sticky color=plum at=1240,-320 -->
 *     > ### Маркетинг
 *     > 1. ASO, SEO
 *
 * Почему цитата, а не своя ограда и не свой заголовок — разбор целиком
 * в docs/plan-sticky.md. Коротко: цитата рендерится везде и показывает там
 * ровно то, чем является, комментарий в рендере невидим, а списки внутри
 * остаются обычным markdown.
 *
 * Условие, без которого формат трогать нельзя: цитата БЕЗ метки остаётся
 * прозой и уходит в заметку блока, как было. Ни один уже написанный документ
 * от появления стикеров не меняет смысла.
 */

const QUOTE = /^ {0,3}>\s?(.*)$/
/** Место: два числа через запятую без пробела — метка делится по пробелам. */
const AT = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/

/*
 * Ширина. По умолчанию 240 — сторона квадрата, которым лист появляется
 * (высота ставится тем же числом), и число не наше: это их размер нового
 * листка. Нижний предел 48 — тоже их, и он не «разумный минимум», а тот,
 * ниже которого лист перестаёт быть листом: в 48 пикселях ещё помещается
 * слово, в 40 уже нет.
 *
 * Шаг кнопок «уже» и «шире» — 48, пятая часть умолчания: от 240 он за
 * четыре нажатия приводит ровно на пол, а не мимо него, и ложится на сетку
 * (docs/sticky-whimsical.md, раздел 8). Прежние 40 не делали ни того, ни
 * другого: с 240 они уводили на 200, а пол перескакивали — 80 упиралось
 * в 48 зажимом, то есть кнопка нажималась, а число приходило не её.
 */
export const STICKY_W = { min: 48, def: 240, max: 720, step: 48 }

/*
 * Пределы высоты. Верхние — те же потолки, которыми раскладка останавливает
 * рост листа, и взяты они оттуда намеренно: высота в файле, которую раскладка
 * тут же урежет, — это запись, не совпадающая с тем, что видно, а такого
 * формат не допускает. Потолков два, потому что их два и в раскладке:
 * у листка со встроенным документом он свой, вчетверо ниже. Нижний предел
 * общий с шириной: сторона у листа одна и та же мера, и пол у неё один.
 */
export const STICKY_H = { min: STICKY_W.min, max: STICKY_MAX_H, embed: STICKY_EMBED_MAX_H }

/**
 * Имя стикеру даёт первая строка тела: заголовок — его текстом, обычная
 * строка — началом. Имя нужно не для вида: по нему блок ищут в ⌘K, его же
 * показывают в режиме показа и по нему блок переименовывают.
 */
function stickyTitle(body: string[]): string {
	const first = body.find((l) => l.trim()) ?? ''
	// Стикер со встроенным документом — это одна ссылка в теле; именем ему
	// служит её текст, а не исходник со скобками.
	const link = stripLink(first)
	if (link) return link.text
	const h = HEADING.exec(first.trim())
	const t = (h ? h[2]! : first).trim().replace(/\s+/g, ' ')
	if (!t) return 'Стикер'
	return t.length > 40 ? `${t.slice(0, 40)}…` : t
}

/**
 * Цитата → стикер, либо null, если это обычная цитата. `raw` — строки уже
 * без `>`; метка обязана стоять первой строкой, иначе её пришлось бы искать
 * по всему телу и находить в тексте, который метку просто цитирует.
 */
function parseSticky(raw: string[], heading: string, srcStart: number, srcEnd: number): Block | null {
	const mk = MARK.exec(raw[0] ?? '')
	if (!mk) return null
	const pairs = markPairs(mk[1]!)
	if (!pairs.some((p) => p.key === 'kind' && p.val === 'sticky')) {
		warn('<!-- mm: … --> в цитате без kind=sticky — цитата осталась заметкой')
		return null
	}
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
			else warn(`<!-- mm: color=${val} --> — не знаю такого цвета`)
		} else if (key === 'at') {
			const m = AT.exec(val)
			if (m) at = { x: +m[1]!, y: +m[2]! }
			else warn(`<!-- mm: at=${val} --> — место пишется как at=x,y, без пробела`)
		} else if (key === 'w') {
			const n = Number(val)
			if (Number.isFinite(n) && n > 0) width = clampW(n)
			else warn(`<!-- mm: w=${val} --> — ширина пишется числом пикселей`)
		} else if (key === 'h') {
			const n = Number(val)
			// Зажимается не здесь: потолок зависит от `embed=`, а оно в метке
			// может стоять и после `h=`. Порядок записей в метке свободный,
			// и разбор не вправе делать вид, что это не так.
			if (Number.isFinite(n) && n > 0) height = n
			else warn(`<!-- mm: h=${val} --> — высота пишется числом пикселей`)
		} else if (key === 'size') {
			// `auto` — то же самое, что отсутствие записи: кегль подбирается сам.
			// Слово принимается потому, что его естественно написать руками,
			// и вычёркивать его из файла за это было бы невежливо.
			if (val === 'auto') size = undefined
			else if (stickySize(Number(val))) size = Number(val)
			else warn(`<!-- mm: size=${val} --> — кегль берётся из шкалы: ${SIZE_LIST} или auto`)
		} else if (key === 'embed') embed = val !== 'no'
		else warn(`<!-- mm: ${key}=… --> — не знаю такого свойства`)
	}
	if (height !== undefined) height = clampH(height, embed)
	const body = raw.slice(1)
	const n = makeNode(body.join('\n').replace(/^\n+|\s+$/g, ''), null, 'rect', 'sticky')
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
export const clampH = (n: number, embed = false) =>
	Math.min(embed ? STICKY_H.embed : STICKY_H.max, Math.max(STICKY_H.min, Math.round(n)))

/** Ступени шкалы одной строкой — для замечания о кривом `size=`. */
const SIZE_LIST = STICKY_SIZES.map((s) => s.fs).join(', ')

// ───────────────────────────── таблица ──────────────────────────────────────

/**
 * Таблица markdown — это уже сетка со строками и колонками, и своего
 * синтаксиса ей не нужно: заголовок, разделитель, строки. Поэтому она едет
 * в файл как была и обратима без единой служебной записи.
 *
 * Узел здесь — ячейка: `lane` это строка (нулевая — шапка), `col` — колонка.
 * Тот же приём, что у доски, поэтому и правка ячейки работает сама собой.
 */
const TABLE_ROW = /^\s*\|(.*)\|\s*$/
const TABLE_RULE = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/

/** Разбить строку таблицы на ячейки. Экранированная `\|` ячейку не делит. */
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

/** Таблица начинается здесь: строка с трубами, а под ней разделитель. */
export function isTableStart(line: string, next: string | undefined): boolean {
	return TABLE_ROW.test(line) && next !== undefined && TABLE_RULE.test(next) && next.includes('-')
}

function parseTable(lines: string[], title: string, srcStart: number, srcEnd: number): Block {
	const nodes: Node[] = []
	// Разделитель сохраняем как есть: в нём записано выравнивание колонок,
	// и переписывать его своими дефисами значило бы терять `:---:`.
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

/** Обратно в markdown: та же таблица, с тем же разделителем. */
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
		// Разделитель идёт сразу за шапкой и только там.
		if (i === 0) out.push(line(Array.from({ length: cols }, (_, c) => b.columns?.[c] || '---')))
	})
	return out
}

// ───────────────────────────── kanban ────────────────────────────────────────

/**
 * Родной синтаксис mermaid: отступ задаёт вложенность, верхний уровень —
 * колонки, вложенный — карточки.
 *
 *   kanban
 *     Сделать
 *       t1[Задача]
 *     В работе
 *       t2[Другая]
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
 * Родной синтаксис mermaid:
 *
 *   journey
 *     title Мой день
 *     section Утро
 *       Проснуться: 5: Я
 *       Завтрак: 3: Я, Кот
 *
 * Оценка 1–5 — это настроение; по ней строится кривая, без которой journey
 * ничем не отличается от обычной таблицы.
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
		if (parts[2]) n.ganttSection = parts[2] // актёры — показываем подписью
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
 * Якорь заголовка — такой же, как делает GitHub: нижний регистр, пробелы
 * в дефисы, знаки препинания прочь. Кириллица остаётся как есть: GitHub
 * и Obsidian её в якорях держат.
 */
export const slug = (s: string) =>
	s
		.toLocaleLowerCase('ru')
		.trim()
		.replace(/[^\p{L}\p{N} _-]+/gu, '')
		// Каждый пробел — свой дефис, как у GitHub: схлопывать их было бы
		// красивее, но тогда ссылка перестанет совпадать с его якорем.
		.replace(/ /g, '-')

/**
 * Куда ведёт внутренняя ссылка.
 *
 * `#алгоритм-публикации` — на блок, и это обычный якорь заголовка: он
 * работает в любой читалке markdown. `#алгоритм-публикации--check` — ещё
 * и на узел внутри него; для чужой читалки это просто несуществующий якорь,
 * то есть ссылка мягко вырождается в ссылку на документ. Та же граница,
 * что у `%% pos`: для mermaid он комментарий, для нас — координаты.
 */
export function findAnchor(doc: Doc, href: string): { block: Block; node: Node | null } | null {
	const raw = href.replace(/^#/, '').trim()
	if (!raw) return null
	const [head = '', key = ''] = raw.split('--')
	const block = doc.blocks.find((b) => slug(b.title) === head)
	if (!block) return null
	if (!key) return { block, node: null }
	const node =
		block.nodes.find((n) => n.key === key || slug(n.text) === key) ?? null
	return { block, node }
}
