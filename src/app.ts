import './style.css'
import exampleMd from './example.md?raw'
import { copyMarkdown, pasteMarkdown, type Pasted } from './clip.ts'
import { cmds, rank, type Rankable } from './cmd.ts'
import { edgePull, edgeStep } from './edge.ts'
import { openMenu, place as placeBox, type MenuItem, type MenuPick } from './menu.ts'
import { panelSlots, type Sel } from './panel.ts'
import { addKind, railSlots, type RailSel } from './rail.ts'
import { buildSvg, inlineImages, PNG_SCALE, toPng } from './export.ts'
import { outlineToMarkdown, parseOutline, toOpml, type Outline } from './outline.ts'
import {
	DOUBLE_TAP_MS,
	LONG_PRESS_MS,
	near,
	pinchStep,
	TOUCH_SLOP,
	wheelStep,
	type Pt,
} from './gesture.ts'
import { History } from './history.ts'
import { Library } from './library.ts'
import {
	barDays,
	barEnd,
	cardSlot,
	cellAt,
	dragSlop,
	dropMode,
	grabKind,
	marquee,
	past,
} from './drag.ts'
import { Prefs, type Choice } from './prefs.ts'
import { union } from './rect.ts'
import { Store } from './store.ts'
import {
	addFlowNode,
	assignUids,
	freshKey,
	connect,
	disconnect,
	makeNode,
	parseDoc,
	rebuildTree,
	removeFlowNode,
	serializeBlock,
	serializeDoc,
	setBlockTitle,
	slug,
	findAnchor,
	subtreeUids,
	clampW,
	clampH,
	STICKY_H,
	STICKY_W,
} from './md.ts'
import {
	docName as linkedDoc,
	escapeHtml,
	renderBlocks,
	renderInline,
	stripLink,
	toggleWrap,
} from './inline.ts'
import { PALETTE, PALETTE_NAMES, STICKY_DEFAULT, stickySwatch } from './palette.ts'
import type { Block, Camera, Doc, Edge, EdgeStyle, FlowDirection, Node, NodeShape, Rect } from './types.ts'
import { align, compact, distribute, dropTarget, nearest, type AlignEdge, type Dir } from './layout/arrange.ts'
import { measure, snap } from './layout/snap.ts'
import { sequenceSlotAt, sequenceSlotY, sequenceSpan } from './layout/sequence.ts'
import { FIT_FLOOR } from './layout/fit.ts'
import {
	sizeByCorner,
	STICKY_GAP,
	stepSize,
	stickySpot,
	type StickyCorner,
	type StickySide,
} from './layout/sticky.ts'
import { GRID, View } from './view.ts'

const host = document.getElementById('app')!
const canvas = document.createElement('div')
host.appendChild(canvas)
const view = new View(canvas)
const history = new History()

/*
 * Библиотека поднимается раньше холста: на первом запуске в неё кладётся
 * пример, дальше открывается то, на чём ушли в прошлый раз. Пустого экрана
 * при старте не бывает.
 */
const store = new Store(localStorage)
/** Что помнится про холст: шкура, оформление, тумблеры. Схемы — в `store`. */
const prefs = new Prefs(localStorage)
if (!store.lib.docs.length) store.setCurrent(store.create(exampleMd))
if (!store.lib.current || !store.lib.docs.some((d) => d.id === store.lib.current)) {
	store.setCurrent(store.lib.docs[0]!.id)
}

let doc: Doc = parseDoc(store.text(store.lib.current!) || exampleMd)
/**
 * Выделение — список, а `selected` это его последний элемент: тот, на который
 * нацелены одиночные действия (добавить ребёнка, пройти стрелками). Групповые
 * идут по всему списку.
 */
let selection: Node[] = []
let selected: Node | null = null
let selectedEdge: Edge | null = null
let fileHandle: FileSystemFileHandle | null = null
let fileName = 'mindmap.md'

/*
 * ───────────────────────────── поиск по модели ───────────────────────────────
 *
 * Четыре вопроса к документу: в каком блоке этот узел, в каком эта связь, кто
 * носит такой uid среди узлов и среди связей. Раньше каждый был перебором всех
 * блоков с `Array.includes` внутри. На восьмидесяти узлах это ничто, но
 * `blockOf` зовут из пятидесяти мест, в том числе из предикатов `when()`
 * реестра команд — а их пересчитывают на каждое нажатие в ⌘K.
 *
 * Теперь ответы лежат в картах. Собираются они по первому вопросу после
 * изменения документа, а не на каждое изменение: за правку буквы в подписи
 * платить перестройкой карт, которых потом никто не спросит, незачем.
 *
 * Карты строятся по осевшему документу, а `blockOf` зовут и изнутри `mutate` —
 * например, при удалении группы узлов. Поэтому промах по карте не считается
 * ответом «нет»: узел мог родиться в правке, которая ещё идёт. Промах стоит
 * того же перебора, что раньше стоил каждый вызов, и ответ запоминается.
 */
interface Index {
	block: Map<Node, Block>
	edgeBlock: Map<Edge, Block>
	node: Map<string, Node>
	edge: Map<string, Edge>
}

let cache: Index | null = null

/** Документ изменился: карты поиска больше ничего не обещают. */
function reindex() {
	cache = null
}

function index(): Index {
	if (cache) return cache
	cache = { block: new Map(), edgeBlock: new Map(), node: new Map(), edge: new Map() }
	for (const b of doc.blocks) {
		for (const n of b.nodes) {
			cache.block.set(n, b)
			cache.node.set(n.uid, n)
		}
		for (const e of b.edges) {
			cache.edgeBlock.set(e, b)
			cache.edge.set(e.uid, e)
		}
	}
	return cache
}

function blockOf(n: Node): Block | null {
	const known = index().block.get(n)
	if (known) return known
	for (const b of doc.blocks) {
		if (b.nodes.includes(n)) {
			index().block.set(n, b)
			return b
		}
	}
	return null
}
function blockOfEdge(e: Edge): Block | null {
	const known = index().edgeBlock.get(e)
	if (known) return known
	for (const b of doc.blocks) {
		if (b.edges.includes(e)) {
			index().edgeBlock.set(e, b)
			return b
		}
	}
	return null
}
// По uid спрашивают только о том, что нарисовано: uid ставит `assignUids`
// после правки, и у новорождённого узла его ещё нет. Промах здесь — это
// честное «такого нет», перебирать незачем.
function nodeById(id: string): Node | null {
	return index().node.get(id) ?? null
}
function edgeById(id: string): Edge | null {
	return index().edge.get(id) ?? null
}

// ───────────────────────────── выделение ─────────────────────────────────────

function select(n: Node | null, additive = false) {
	if (!n) selection = []
	else if (!additive) selection = [n]
	else {
		const i = selection.indexOf(n)
		if (i >= 0) selection.splice(i, 1)
		else selection.push(n)
	}
	syncSelection()
}

/** Заменить выделение целиком — для рамки и «выбрать всё». */
function selectMany(ns: Node[]) {
	selection = [...ns]
	syncSelection()
}

function syncSelection() {
	selected = selection[selection.length - 1] ?? null
	selectedEdge = null
	view.selectEdge(null)
	view.setSelected(selection.map((x) => x.uid))
	// Ручки ведут связь от одного узла, поэтому при групповом выделении их нет.
	// И только там, где им есть что делать: в карте, в схеме и у листка.
	// На доске, в ганте, в таблице и в sequence они показывались, а нажатие
	// не делало ничего — четыре «плюса», обещавшие несуществующее действие.
	//
	// У листка «плюс» значит другое: не связь, а такой же лист рядом —
	// доска плоская, связей между листками не бывает. Поэтому протяжка
	// от его точки ничего не рисует, а щелчок создаёт соседа.
	hideNextSheet()
	const hk = selected ? blockOf(selected)?.kind : null
	const dots = hk === 'mindmap' || hk === 'flow' || hk === 'sticky'
	view.showHandles(
		selection.length === 1 && dots ? selected : null,
		hk === 'mindmap' || hk === 'sticky' ? hk : 'flow'
	)
	refreshCtx()
}

function selectEdge(e: Edge | null) {
	selection = []
	selected = null
	view.setSelected([])
	view.showHandles(null)
	selectedEdge = e
	view.selectEdge(e?.uid ?? null)
	refreshCtx()
}

// ───────────────────────────── изменения документа ───────────────────────────

function mutate(fn: () => void, mergeKey?: string) {
	history.push(doc, mergeKey)
	fn()
	reindex()
	// uid карты зависит от места в дереве, поэтому после любой перестройки
	// их надо проставить заново — иначе DOM переиспользуется не для тех узлов.
	assignUids(doc.blocks)
	view.relayout(true)
	refreshCtx()
	updateStats()
	syncTextFromDoc()
	touch()
}

/**
 * Встроенные документы. У стикера с `embed` в теле лежит ссылка, а показать
 * надо то, что по ней лежит сейчас, — поэтому содержимое подставляется после
 * разбора и живёт до следующего. В файле по-прежнему ссылка: обратной записи
 * нет и быть не должно, иначе правка холста уехала бы в чужой документ.
 *
 * Глубина ровно одна. Документ, который включает сам себя, иначе вешал бы
 * отрисовку, и ловить такой случай проверкой на цикл дороже, чем честно
 * сказать: внутри стикера документ показывается как есть, со своими
 * стикерами в виде цитат.
 */
function resolveEmbeds(d: Doc) {
	for (const b of d.blocks) {
		if (b.kind !== 'sticky') continue
		if (!b.embed) {
			delete b.embedText
			continue
		}
		const link = stripLink(b.nodes[0]?.text ?? '')
		const hit = link ? docNamed(linkedDoc(link.href)) : null
		// Своё же содержимое внутрь себя не кладём: это тот самый цикл.
		b.embedText =
			hit && hit.id !== store.lib.current
				? store.text(hit.id).replace(MARK_LINE, '').replace(MARK_TAIL, '')
				: undefined
	}
}

/*
 * Метки в тексте встроенного документа — служебное, а не текст. Строку,
 * кроме метки на ней ничего не было, убираем целиком: иначе от стикера
 * внутри документа оставалась бы пустая цитата.
 */
const MARK_LINE = /^[ \t]*>?[ \t]*<!--\s*mm:[^>]*-->[ \t]*\n?/gm
const MARK_TAIL = /[ \t]*<!--\s*mm:[^>]*-->/g

/**
 * Поставить документ. Единственный путь для всех, кто меняет его целиком:
 * чтение файла, отмена, удаление блока, правка в панели markdown.
 *
 * Отличия этих случаев — во флагах, и это не мелочь. Пока путей было два,
 * второй забывал `resolveEmbeds`, и стикер со ссылкой на другой документ
 * терял содержимое от любой правки текста.
 *
 * `fit` — вписать всё в экран: открыли новый файл, и камера должна начать
 * заново. `animate` — не стирать холст, а довезти узлы на новые места:
 * для правки в панели, где человек печатает и смотрит на то же место.
 * `keepUid` — вернуть выделение на узел с этим uid, если он уцелел.
 */
function applyDoc(next: Doc, opts: { fit?: boolean; animate?: boolean; keepUid?: string | null } = {}) {
	// Окно заметки держит номер блока, а в новом документе он уже про другое.
	hideNote()
	doc = next
	reindex()
	resolveEmbeds(doc)
	selection = []
	selected = null
	selectedEdge = null
	view.setDoc(doc, opts.animate)
	if (opts.fit) view.zoomToFit()
	if (opts.keepUid) {
		for (const b of doc.blocks) {
			const n = b.nodes.find((x) => x.uid === opts.keepUid)
			if (n) {
				select(n)
				break
			}
		}
	}
	refreshCtx()
	updateStats()
	syncTextFromDoc()
	touch()
}

function undo() {
	const next = history.undo(doc)
	if (next) applyDoc(next)
}
function redo() {
	const next = history.redo(doc)
	if (next) applyDoc(next)
}

// ───────────────────────────── правка карты ──────────────────────────────────

function addTreeNode(rel: Node, mode: 'child' | 'sibling') {
	const b = blockOf(rel)
	if (!b || b.kind !== 'mindmap') return
	const parent = mode === 'child' ? rel : rel.parent
	if (!parent) return

	let created: Node | null = null
	mutate(() => {
		const node = makeNode('Новый узел', parent)
		const at = mode === 'child' ? parent.children.length : parent.children.indexOf(rel) + 1
		parent.children.splice(at, 0, node)
		b.nodes.push(node)
		connect(b, parent, node, '', 'solid', false)
		if (parent.collapsed) parent.collapsed = false
		created = node
	})
	if (created) {
		select(created)
		requestAnimationFrame(() => startEdit(created!, true))
	}
}

// ───────────────────────────── правка схемы ──────────────────────────────────

/** Штатный зазор между шагами схемы: им же меряются «пустоты». */
const FLOW_GAP = 90

/** Куда смещать новый узел, чтобы он лёг по направлению потока. */
function flowOffset(dir: FlowDirection, n: Node): { x: number; y: number } {
	const gap = FLOW_GAP
	if (dir === 'LR') return { x: n.x + n.w + gap, y: n.y }
	if (dir === 'RL') return { x: n.x - n.w - gap, y: n.y }
	if (dir === 'BT') return { x: n.x, y: n.y - n.h - gap }
	return { x: n.x, y: n.y + n.h + gap }
}

/** То же, но от стороны, с которой нажали «плюс», а не от направления схемы. */
function sideOffset(side: string, n: Node): { x: number; y: number } {
	const gap = FLOW_GAP
	if (side === 'r') return { x: n.x + n.w + gap, y: n.y }
	if (side === 'l') return { x: n.x - n.w - gap, y: n.y }
	if (side === 't') return { x: n.x, y: n.y - n.h - gap }
	return { x: n.x, y: n.y + n.h + gap }
}

/**
 * Что значит «плюс», нажатый с этой стороны узла схемы.
 *
 * По ходу потока — следующий шаг, против хода — предыдущий, поперёк — ветка
 * рядом, от тех же предшественников. Сторона иначе не значила бы ничего:
 * все четыре точки делали одно и то же, и правая в схеме сверху вниз ставила
 * шаг под узлом. Выбирать направление мышью можно только так: в
 * автоматической раскладке место узла считает алгоритм, и «справа» там —
 * это не координата, а ветка.
 */
function flowModeBySide(dir: FlowDirection, side: string): 'next' | 'prev' | 'parallel' {
	const ahead = dir === 'LR' ? 'r' : dir === 'RL' ? 'l' : dir === 'BT' ? 't' : 'b'
	const back = { l: 'r', r: 'l', t: 'b', b: 't' }[ahead]
	return side === ahead ? 'next' : side === back ? 'prev' : 'parallel'
}

function addFlowNext(from: Node, mode: 'next' | 'prev' | 'parallel', side?: string) {
	const b = blockOf(from)
	if (!b || b.kind !== 'flow') return
	let created: Node | null = null

	mutate(() => {
		const node = addFlowNode(b, 'Шаг', 'rect')
		// В автоматической раскладке координата — лишь намёк, место посчитает
		// алгоритм. Зато в схеме, разложенной руками, она и останется: там узел
		// встаёт ровно с той стороны, с которой нажали, и `mx`/`my` нужны, чтобы
		// пережить перезагрузку — в файл пишутся они, а не `x`/`y`.
		const at = side ? sideOffset(side, from) : flowOffset(b.dir, from)
		node.ax = from.ax + from.aw / 2
		node.ay = from.ay + from.ah / 2
		node.x = at.x
		node.y = at.y
		if (b.manual) {
			node.mx = at.x
			node.my = at.y
		}

		if (mode === 'next') {
			connect(b, from, node)
		} else if (mode === 'prev') {
			// Шаг перед этим: стрелка входит в выбранный узел. Чужие связи
			// не трогаем — врезаться в середину цепочки значило бы решать
			// за человека, какие из них перецепить.
			connect(b, node, from)
		} else {
			// «Рядом» — это ветка от тех же предшественников, что и у выбранного.
			const preds = b.edges.filter((e) => e.to === from).map((e) => e.from)
			if (preds.length === 0) connect(b, from, node)
			else for (const p of preds) connect(b, p, node)
		}
		created = node
	})

	if (created) {
		select(created)
		requestAnimationFrame(() => startEdit(created!, true))
	}
}

/**
 * Жирный / курсив / код применяются ко всей подписи целиком.
 * Whimsical умеет к выделенному куску, но там подпись — свой текстовый движок;
 * здесь текст узла это строка markdown, и правка куска сводилась бы к работе
 * с позициями каретки внутри contenteditable ради редкого случая.
 */
function toggleMark(mark: string) {
	forSelection((n) => {
		n.text = toggleWrap(n.text, mark)
	})
}

function duplicate(n: Node) {
	const b = blockOf(n)
	if (!b) return
	// У листка узел один, и он же весь блок: дублируется блок, а не узел, —
	// копия узла легла бы второй строкой в тот же лист. Пишется копия
	// разметкой, как всякий новый блок: так у неё по построению нет ничего,
	// чего не выражает файл.
	if (b.kind === 'sticky') {
		const at = b.at ? { x: b.at.x + STICKY_GAP, y: b.at.y + STICKY_GAP } : undefined
		appendBlock(`${serializeBlock({ ...b, at }).join('\n')}\n`)
		return
	}
	let made: Node | null = null
	mutate(() => {
		if (b.kind === 'mindmap' && n.parent) {
			const copy = makeNode(n.text, n.parent)
			n.parent.children.splice(n.parent.children.indexOf(n) + 1, 0, copy)
			rebuildTree(b)
			made = copy
		} else if (b.kind === 'flow') {
			const copy = addFlowNode(b, n.text, n.shape)
			copy.ax = n.ax
			copy.ay = n.ay
			if (b.manual) {
				copy.mx = (n.mx ?? n.x) + 40
				copy.my = (n.my ?? n.y) + 40
			}
			for (const e of b.edges.filter((x) => x.to === n)) connect(b, e.from, copy, e.label, e.style, e.arrow)
			made = copy
		}
	})
	if (made) select(made)
}

/** Сутки в миллисекундах: ими считаются сроки на диаграмме Ганта. */
const DAY = 86400000

/** Tab в доске, Ганте и sequence добавляет следующий элемент того же рода. */
function addNext(n: Node) {
	const b = blockOf(n)
	if (!b) return
	let made: Node | null = null

	mutate(() => {
		if (b.kind === 'board' || b.board === 'swimlane') {
			const copy = makeNode('Новая карточка', null, 'rect', freshKey(b))
			copy.lane = n.lane
			copy.col = n.col
			copy.ax = n.ax
			copy.ay = n.ay
			b.nodes.splice(b.nodes.indexOf(n) + 1, 0, copy)
			if (b.board === 'journey') {
				copy.score = n.score ?? 3
				// В journey колонка это шаг, поэтому новый шаг сдвигает хвост.
				copy.col = (n.col ?? 0) + 1
				for (const m of b.nodes) if (m !== copy && (m.col ?? 0) > (n.col ?? 0)) m.col = (m.col ?? 0) + 1
				b.columns = b.columns ?? []
				b.columns.splice((n.col ?? 0) + 1, 0, b.columns[n.col ?? 0] ?? '')
			}
			made = copy
		} else if (b.kind === 'gantt') {
			const copy = makeNode('Новая задача', null, 'rect', freshKey(b))
			copy.ganttStart = n.ganttEnd ?? Date.now()
			copy.ganttEnd = copy.ganttStart + 7 * DAY
			copy.ganttSection = n.ganttSection
			copy.ganttTags = []
			b.nodes.splice(b.nodes.indexOf(n) + 1, 0, copy)
			made = copy
		} else if (b.kind === 'sequence') {
			const copy = makeNode('Участник', null, 'rect', freshKey(b))
			b.nodes.splice(b.nodes.indexOf(n) + 1, 0, copy)
			made = copy
		} else if (b.kind === 'table') {
			// Строка таблицы — это все её ячейки разом: таблица с дырой
			// в строке не записывается обратно без выдумывания пустых.
			const at = (n.lane ?? 0) + 1
			for (const m of b.nodes) if ((m.lane ?? 0) >= at) m.lane = (m.lane ?? 0) + 1
			const cols = Math.max(1, (b.columns?.length ?? 0))
			for (let c = 0; c < cols; c++) {
				const cell = makeNode('', null, 'rect', freshKey(b))
				cell.lane = at
				cell.col = c
				b.nodes.push(cell)
				if (c === 0) made = cell
			}
		}
	})

	if (made) {
		select(made)
		requestAnimationFrame(() => startEdit(made!, true))
	}
}

/**
 * Следующий элемент того же рода: ребёнок в карте, шаг в схеме, карточка
 * на доске. Это и Tab, и кнопка рельса, и строка ⌘K — одно действие, которое
 * в каждом блоке называется своим словом. Род выбирает `addKind`, и решение
 * это одно на всё приложение: иначе рельс предложил бы карточку там, где Tab
 * добавляет шаг.
 */
function addElement(n: Node) {
	const b = blockOf(n)
	if (!b) return
	const k = addKind({ kind: b.kind, board: b.board })
	if (k === 'none') return
	if (k === 'child') addTreeNode(n, 'child')
	else if (k === 'step') addFlowNext(n, 'next')
	else addNext(n)
}

/** Род элемента, который добавится в блок выделенного узла. */
function addRole(): ReturnType<typeof addKind> | null {
	const b = selected ? blockOf(selected) : null
	return b ? addKind({ kind: b.kind, board: b.board }) : null
}

/** Сообщение после выделенного, между теми же участниками. */
function addMessageAfter(e: Edge) {
	const b = blockOfEdge(e)
	if (!b || b.kind !== 'sequence') return
	mutate(() => {
		const copy = { ...e, id: `${e.id}x`, uid: '', label: 'сообщение', bend: [] }
		b.edges.splice(b.edges.indexOf(e) + 1, 0, copy)
	})
}

/** Узел становится галочкой, снимает её или меняет состояние. */
function toggleCheck(n: Node) {
	// Состояние берётся у того, по кому щёлкнули, и ставится всем: иначе
	// половина выделения включится, а половина выключится.
	const next = n.checked === undefined ? false : n.checked ? undefined : true
	forSelection((x) => {
		x.checked = next
	})
}

/**
 * Применить правку ко всему выделению одним шагом истории. По шагу на узел
 * означало бы, что отмена разбирает групповое действие по частям.
 */
function forSelection(fn: (n: Node) => void, mergeKey?: string) {
	const targets = [...selection]
	if (targets.length === 0) return
	mutate(() => {
		for (const n of targets) fn(n)
	}, mergeKey)
	selectMany(targets)
}

function setColor(color: string | null) {
	forSelection((n) => {
		if (color) n.color = color
		else delete n.color
	})
}

/**
 * Ширина стикера шагом шкалы ширины (`STICKY_W.step`), `steps` — со знаком.
 * Подряд нажатые кнопки сливаются в один шаг истории: человек подгоняет
 * ширину глазом, и каждое нажатие отдельной записью сделало бы «отменить»
 * бесполезным.
 */
function stickyResize(b: Block | null, steps: number) {
	if (!b || b.kind !== 'sticky') return
	mutate(() => {
		b.width = clampW((b.width ?? STICKY_W.def) + steps * STICKY_W.step)
	}, 'sticky-w')
}

/**
 * Кегль стикера шагом по шкале, и та же кнопка возвращает подбор.
 *
 * Шагается от кегля, который сейчас на экране: его мог задать `size=`,
 * а мог подобрать автоподбор — глазу это одно число, и «на ступень крупнее»
 * значит крупнее видимого, а не записанного. Поэтому кегль спрашивается
 * у вида, и спрашивается до правки: после неё DOM уже пересчитан.
 *
 * `d === null` — вернуть подбор: запись `size=` уходит из файла, и кегль
 * снова выбирает раскладка.
 */
function stickyFont(b: Block | null, n: Node, d: number | null) {
	if (!b || b.kind !== 'sticky') return
	// Листок без коробки набран стилевым умолчанием, а оно и есть нижняя
	// ступень шкалы — это сверяется тестом по style.css.
	const cur = view.stickyFontSize(n.uid) ?? FIT_FLOOR.fs
	mutate(() => {
		if (d === null) delete b.size
		else b.size = stepSize(cur, d)
	}, 'sticky-size')
}

function setShape(shape: NodeShape) {
	forSelection((n) => {
		n.shape = shape
	})
}

/** Возврат схемы к автоматической раскладке: ручные координаты выбрасываются. */
/**
 * Перевести схему в ручной режим, а все её узлы — в координаты холста.
 *
 * Второе важнее первого. Координаты в файле живут в своей системе: блок при
 * раскладке нормализуется по минимуму, а оно уезжает от того, что схема выше
 * стала выше или ниже. Если перевести один узел, а остальных оставить,
 * он отпрыгнет на смещение блока.
 */
function toManual(b: Block) {
	b.manual = true
	for (const n of b.nodes) {
		n.mx = n.x
		n.my = n.y
	}
	// Ручные координаты пересобираются от нынешних мировых на каждом жесте:
	// блок базируется по своему левому верхнему углу, и угол этот уезжает,
	// стоит крайнему узлу сдвинуться. Маршруты связей живут в той же системе
	// и пересобираются вместе с узлами — иначе на следующем жесте точка
	// изгиба отсчитывалась бы от старого угла.
	for (const e of b.edges) if (e.hand?.length) e.hand = e.bend.map((p) => ({ ...p }))
}

/**
 * Убрать точку изгиба. Когда ушла последняя, поля не остаётся вовсе: пустой
 * маршрут и отсутствие маршрута — одно и то же, и в файл от него не должно
 * оставаться строки.
 */
function dropBend(e: Edge, i: number) {
	if (!e.hand || i < 0 || i >= e.hand.length) return
	mutate(() => {
		const rest = e.hand!.filter((_, k) => k !== i)
		e.hand = rest.length ? rest : undefined
	})
	selectEdge(e)
}

/**
 * Выровнять или разложить выделенное. Только по схеме: в карте место узла
 * задаёт дерево, и двигать его руками нечем.
 */
function arrangeSelection(kind: AlignEdge | 'dx' | 'dy') {
	const b = selected ? blockOf(selected) : null
	if (!b || b.kind !== 'flow') return
	const nodes = selection.filter((n) => blockOf(n) === b && !n.dummy)
	const spread = kind === 'dx' || kind === 'dy'
	if (nodes.length < (spread ? 3 : 2)) return

	const rects = nodes.map((n) => ({ x: n.x, y: n.y, w: n.w, h: n.h }))
	const shifts = spread ? distribute(rects, kind === 'dx' ? 'x' : 'y') : align(rects, kind)
	mutate(() => {
		toManual(b)
		nodes.forEach((n, i) => {
			n.mx = n.x + shifts[i]!.dx
			n.my = n.y + shifts[i]!.dy
		})
	})
	selectMany(nodes)
}

/**
 * Убрать пустоты в ручной схеме: слои съезжаются к штатному зазору.
 *
 * Автоматической раскладке это не нужно — она перестроится сама. А в ручной
 * после удаления пары шагов остаётся дыра, и подтягивать хвост руками тоскливо.
 */
function compactBlock(b: Block) {
	const nodes = b.nodes.filter((n) => !n.dummy)
	if (nodes.length < 2) return
	const axis = b.dir === 'LR' || b.dir === 'RL' ? 'x' : 'y'
	const shifts = compact(nodes.map(rectOf), axis, FLOW_GAP)
	mutate(() => {
		toManual(b)
		nodes.forEach((n, i) => {
			n.mx = n.x + shifts[i]!.dx
			n.my = n.y + shifts[i]!.dy
		})
	})
}

/**
 * Переход по внутренней ссылке из текста узла.
 *
 * Ссылка на схему работает в любой читалке markdown, а здесь дополнительно
 * подвозит камеру; ссылка с именем узла — только здесь, и в чужой читалке
 * она просто не найдёт якоря.
 */
/**
 * Открыть соседний документ по имени из ссылки.
 *
 * Ищем по заголовку, а не по идентификатору библиотеки: идентификатор живёт
 * только в этом браузере и не переживает ни выгрузку файла, ни пересылку.
 * Имя переживает — и в чужой читалке та же ссылка откроет соседний файл,
 * то есть сделает ровно то же самое.
 */
/**
 * Документ библиотеки по имени из ссылки. Сначала точное имя, потом через
 * slug: ссылку пишут и `Разбор запроса`, и `разбор-запроса`, и оба раза
 * имеют в виду один документ.
 */
function docNamed(name: string) {
	const want = name.trim().replace(/\.md$/i, '')
	if (!want) return null
	const same = (a: string, b: string) => a.toLocaleLowerCase('ru') === b.toLocaleLowerCase('ru')
	return (
		store.lib.docs.find((d) => same(d.title, want)) ??
		store.lib.docs.find((d) => same(slug(d.title), slug(want))) ??
		null
	)
}

function openDocNamed(name: string) {
	const want = name.trim().replace(/\.md$/i, '')
	if (!want) return
	const hit = docNamed(want)
	if (!hit) {
		flash(`Документа «${want}» нет в библиотеке`)
		return
	}
	if (hit.id === store.lib.current) {
		flash('Это и есть открытый документ')
		return
	}
	library.openDoc(hit.id)
}

function jumpTo(href: string) {
	const hit = findAnchor(doc, href)
	if (!hit) {
		flash('Якоря с таким именем нет')
		return
	}
	const target = hit.node ?? hit.block.nodes.find((n) => !n.dummy)
	if (!target) return
	select(target)
	view.reveal(rectOf(target), 120)
}

/**
 * ⌘L — ссылка на схему в буфер. Именно на схему, а не на узел: у пункта
 * списка в markdown якоря нет, и такая ссылка умерла бы в GitHub и Obsidian.
 * Заголовок же — обычный якорь, он работает везде.
 */
function copyBlockLink() {
	const b = selected ? blockOf(selected) : null
	if (!b?.title) return
	const md = `[${b.title}](#${slug(b.title)})`
	void navigator.clipboard
		?.writeText(md)
		.then(() => flash(`Ссылка на «${b.title}» скопирована`))
		.catch(() => flash('Буфер недоступен'))
}

/** Прямоугольник узла в координатах холста. */
const rectOf = (n: Node): Rect => ({ x: n.x, y: n.y, w: n.w, h: n.h })

/**
 * Сдвиг выделенного стрелками: на пиксель или на шаг сетки.
 *
 * Серия нажатий складывается в один шаг истории — по ключу слияния, тому же
 * механизму, что не даёт отмене разбирать набранное слово по буквам.
 */
function nudgeSelection(dx: number, dy: number) {
	const b = selected ? blockOf(selected) : null
	if (!b || b.kind !== 'flow') return
	const nodes = selection.filter((n) => blockOf(n) === b && !n.dummy)
	if (!nodes.length) return
	mutate(() => {
		// Сдвиг в автоматической схеме переводит её в ручной режим — то же
		// правило, что у первого переноса мышью. Иначе вышло бы действие,
		// которое молча не работает: раскладка тут же вернула бы узел назад.
		toManual(b)
		for (const n of nodes) {
			n.mx = n.x + dx
			n.my = n.y + dy
		}
	}, `nudge:${nodes[0]!.uid}`)
	showMeasure()
}

/**
 * Расстояния до соседей, пока держат ⌥.
 *
 * Рисуется теми же метками, что и равные интервалы при переносе: это одно
 * и то же знание, и выглядеть оно должно одинаково. Своего слоя замеру
 * не нужно — нужен только повод их показать.
 */
function showMeasure() {
	const b = selected ? blockOf(selected) : null
	if (drag || !b || b.kind !== 'flow') return
	const others = b.nodes.filter((n) => n !== selected && !n.dummy).map(rectOf)
	view.setGuides(measure(rectOf(selected!), others))
}

/**
 * Новый узел встаёт НАД текущим: тот со всем поддеревом уходит на уровень
 * глубже. В markdown это просто вдвижка, поэтому ничего, кроме связей,
 * пересобирать не надо — дерево и есть источник.
 *
 * Корню родителя не вставить: он идёт от заголовка блока, а не от списка.
 * Узлу верхнего уровня — можно: новый родитель сам станет пунктом верхнего
 * уровня, и это законно, их в блоке может быть сколько угодно.
 */
function addParent(n: Node) {
	const b = blockOf(n)
	const parent = n.parent
	if (!b || b.kind !== 'mindmap' || !parent) return
	let created: Node | null = null
	mutate(() => {
		const node = makeNode('Новый узел', parent)
		parent.children.splice(parent.children.indexOf(n), 1, node)
		node.children = [n]
		n.parent = node
		rebuildTree(b)
		created = node
	})
	if (created) {
		select(created)
		requestAnimationFrame(() => startEdit(created!, true))
	}
}

/**
 * Сворачивание ветками. Состояние вида, в файл не пишется — как направление
 * дерева: в markdown ему негде жить.
 */
function foldAll(on: boolean) {
	const b = selected ? blockOf(selected) : null
	if (!b || b.kind !== 'mindmap') return
	for (const n of b.nodes) if (n.children.length) n.collapsed = on
	view.relayout(true)
	refreshCtx()
}

/** Свернуть всё глубже выделенного: остаётся его уровень и всё над ним. */
function foldToLevel() {
	const b = selected ? blockOf(selected) : null
	if (!b || b.kind !== 'mindmap' || !selected) return
	const depth = selected.depth
	for (const n of b.nodes) if (n.children.length) n.collapsed = n.depth >= depth
	view.relayout(true)
	refreshCtx()
}

/** Свернуть сестёр: самое полезное из сворачиваний — фокус на своей ветке. */
function foldSiblings() {
	const p = selected?.parent
	if (!selected || !p) return
	for (const s of p.children) if (s !== selected && s.children.length) s.collapsed = true
	view.relayout(true)
	refreshCtx()
}

/**
 * Фокус на ветке: оставить на виду выделенный узел с поддеревом.
 *
 * Своего состояния у фокуса нет, и это не экономия — так честнее. «Фокус» —
 * это ровно две вещи, которые у нас уже есть: свернуть всё постороннее
 * по пути к корню и вписать оставшееся в экран. Заводить под их сочетание
 * третий режим значило бы завести ещё одно состояние, из которого надо
 * выходить, — а из этого выходить не надо: развернул ветку, и всё вернулось.
 *
 * Отличие от «свернуть сестёр»: там сворачивается один уровень, здесь —
 * каждый по дороге к корню, поэтому на виду остаётся только своя ветка.
 */
function focusBranch() {
	const b = selected ? blockOf(selected) : null
	if (!selected || !b || b.kind !== 'mindmap') return
	// Путь от узла к корню: всё, что не на нём и имеет детей, сворачивается.
	const path = new Set<Node>()
	for (let n: Node | null = selected; n; n = n.parent) path.add(n)
	for (const n of b.nodes) {
		if (!n.children.length || path.has(n)) continue
		// Внутри самой ветки не трогаем: фокус показывает её целиком.
		let inside = false
		for (let a: Node | null = n; a; a = a.parent) if (a === selected) inside = true
		if (!inside) n.collapsed = true
	}
	view.relayout(true)
	refreshCtx()
	// Вписываем ветку целиком, а не выделенный узел: «вписать выделенное»
	// подвело бы камеру вплотную к одному слову.
	const box: Rect[] = []
	const walk = (n: Node) => {
		box.push({ x: n.x, y: n.y, w: n.w, h: n.h })
		if (!n.collapsed) for (const c of n.children) walk(c)
	}
	walk(selected)
	const r = union(box)
	if (r) view.zoomToFit(window.innerWidth <= 760 ? 20 : 64, r)
}

/**
 * Возврат к автоматической раскладке. Ручные маршруты связей уходят вместе
 * с ручными координатами узлов: они расставлены вокруг схемы, которой после
 * пересчёта не будет, и остались бы петлять в пустоте.
 */
function toAuto(b: Block) {
	b.manual = false
	for (const n of b.nodes) {
		n.mx = undefined
		n.my = undefined
	}
	for (const e of b.edges) e.hand = undefined
}

/**
 * Начертание линии, входящей в узел карты. Это свойство ВЕТКИ, а не узла:
 * ребро к родителю у узла дерева ровно одно, поэтому отдельной поверхности
 * для него не нужно — выбор стоит рядом с цветом ветки.
 */
function setBranchWire(b: Block, n: Node, style: EdgeStyle) {
	const e = b.edges.find((x) => x.to === n)
	if (!e || e.style === style) return
	mutate(() => {
		e.style = style
	})
	select(n)
}

function relayoutBlock(b: Block) {
	if (!b.manual) return
	mutate(() => toAuto(b))
}

function setDirection(b: Block, dir: FlowDirection) {
	if (b.dir === dir) return
	mutate(() => {
		b.dir = dir
		// Направление задаёт поток слоёв, поэтому смена направления возвращает
		// схему к автоматической раскладке — иначе кнопка не делала бы ничего.
		if (b.manual) toAuto(b)
	})
}

/**
 * Убрать блоки целиком — перезаписью файла без них.
 *
 * Тот же путь, которым удаляют схему из меню заголовка: выбросить блок из
 * `doc.blocks` мало, потому что запись берёт неохваченные строки из файла
 * дословно, и блок вернулся бы следующим же разбором.
 */
function dropBlocks(list: Block[]) {
	history.push(doc)
	applyDoc(parseDoc(serializeDoc(doc, list)))
}

function deleteSelection() {
	if (selectedEdge) {
		const b = blockOfEdge(selectedEdge)
		if (!b) return
		const e = selectedEdge
		mutate(() => disconnect(b, e))
		selectEdge(null)
		return
	}
	if (selection.length > 1) {
		const doomed = [...selection]
		// Листок и блок кода — это один узел и есть: из выделения такие
		// уходят блоком, а не узлом, иначе в файле остаётся метка с пустым
		// телом (у кода — пустая ограда).
		const whole = [...new Set(doomed.map((n) => blockOf(n)))].filter(
			(b): b is Block => !!b && (b.kind === 'sticky' || b.kind === 'code')
		)
		const cut = (n: Node) => {
			const b = blockOf(n)
			if (!b || whole.includes(b)) return
			if (b.kind === 'mindmap') {
				if (!n.parent) return
				n.parent.children.splice(n.parent.children.indexOf(n), 1)
				rebuildTree(b)
			} else removeFlowNode(b, n)
		}
		if (whole.length) {
			history.push(doc)
			for (const n of doomed) cut(n)
			// Разбор заново: исчезающую анимацию он сбрасывает, но целый блок
			// иначе из файла не убрать — см. `dropBlocks`.
			applyDoc(parseDoc(serializeDoc(doc, whole)))
			return
		}
		mutate(() => {
			for (const n of doomed) cut(n)
			view.markDying(doomed)
		})
		select(null)
		return
	}

	if (!selected) return
	const n = selected
	const b = blockOf(n)
	if (!b) return

	// Листок и блок кода — это один узел и есть: «удалить узел» в них значит
	// удалить блок. Раньше уходил только узел, а блок оставался: в файле
	// висела метка с пустым телом, на холсте — пустая бумага, и удалить её
	// было уже нечем. Замер: `⌫` на листке, `doc.blocks.length` прежний,
	// у блока ноль узлов.
	if (b.kind === 'sticky' || b.kind === 'code') {
		dropBlocks([b])
		return
	}

	// Везде, кроме карты, узел самостоятелен: достаточно убрать его и связи.
	if (b.kind !== 'mindmap') {
		mutate(() => {
			view.markDying([n])
			removeFlowNode(b, n)
		})
		select(null)
		return
	}

	if (!n.parent) return // корень карты не удаляем
	const doomed: Node[] = []
	const collect = (x: Node) => {
		doomed.push(x)
		for (const c of x.children) collect(c)
	}
	collect(n)
	const ids = new Set(doomed.map((d) => d.uid))
	const next = n.parent

	mutate(() => {
		next.children.splice(next.children.indexOf(n), 1)
		b.nodes = b.nodes.filter((x) => !ids.has(x.uid))
		b.edges = b.edges.filter((e) => !ids.has(e.from.uid) && !ids.has(e.to.uid))
		view.markDying(doomed)
	})
	select(next)
}

/**
 * Убрать шаг из цепочки, не разрывая её: входящие связи переподключаются
 * к исходящим. Удалить середину процесса и остаться с двумя обрубками —
 * почти всегда не то, чего хотели.
 */
function deleteKeepingLinks(n: Node) {
	const b = blockOf(n)
	if (!b || b.kind !== 'flow') {
		deleteSelection()
		return
	}
	mutate(() => {
		const ins = b.edges.filter((e) => e.to === n && e.from !== n)
		const outs = b.edges.filter((e) => e.from === n && e.to !== n)
		for (const i of ins) {
			for (const o of outs) {
				if (i.from === o.to) continue
				const e = connect(b, i.from, o.to)
				// Подпись достаётся от входящей связи: обычно условие написано
				// до развилки, а не после неё.
				if (e && !e.label) e.label = i.label || o.label
			}
		}
		view.markDying([n])
		removeFlowNode(b, n)
	})
	select(null)
}

function toggleCollapse(n: Node) {
	if (n.children.length === 0) return
	n.collapsed = !n.collapsed
	view.relayout(true)
}

// ───────────────────────────── правка текста ─────────────────────────────────

let editing: { node?: Node; edge?: Edge; el: HTMLElement } | null = null

function startEdit(n: Node, all = false) {
	const el = view.elementOf(n.uid)
	if (!el) return
	// Встроенный документ правят там, где он живёт. Правка на холсте ушла бы
	// в чужой файл, а человек видит перед собой стикер и правит, как ему
	// кажется, его. Поэтому вместо правки — переход.
	const b = blockOf(n)
	if (b?.kind === 'sticky' && b.embed) {
		const link = stripLink(n.text)
		if (link) openDocNamed(linkedDoc(link.href))
		return
	}
	history.push(doc, `text:${n.uid}`)
	editing = { node: n, el }
	// В правке показываем исходный markdown: иначе `**жирный**` превратился бы
	// в «жирный» и разметка потерялась бы при сохранении.
	view.showRawText(n, true)
	// Правку заводим на самом тексте, а не на первом ребёнке: у узла-задачи
	// первым идёт галочка, и выделять надо не её.
	beginContentEdit(el, (el.querySelector('.mm-text') as HTMLElement | null) ?? el, all)
}

function startEdgeEdit(e: Edge) {
	const b = blockOfEdge(e)
	if (!b) return
	if (!e.label) {
		mutate(() => {
			e.label = 'текст'
		})
	}
	history.push(doc, `label:${e.uid}`)
	requestAnimationFrame(() => {
		const el = view.labelOf(e.uid)
		if (!el) return
		editing = { edge: e, el }
		el.classList.add('editing')
		beginContentEdit(el, el, true)
	})
}

function beginContentEdit(host_: HTMLElement, textHost: HTMLElement, all: boolean) {
	host_.setAttribute('contenteditable', 'plaintext-only')
	host_.focus()
	const range = document.createRange()
	range.selectNodeContents(textHost)
	if (!all) range.collapse(false)
	const sel = window.getSelection()!
	sel.removeAllRanges()
	sel.addRange(range)
}

/**
 * Текст из правимого узла.
 *
 * Внутри узла, кроме самого текста, живут настоящие элементы: кружок
 * сворачивания у родителя карты и «показать целиком» у обрезанного листка.
 * Оба помечены `contenteditable=false`, и править их нельзя — но в
 * `textContent` они попадают наравне с текстом, а CSS, который прячет
 * «показать целиком», на `textContent` не влияет вовсе. Без этого отбора
 * правка дописывала в файл «−» и «показать целиком»: подпись кнопки
 * становилась частью документа.
 *
 * Отбор идёт по «нельзя править», а не по именам классов: это то же самое
 * правило, по которому эти элементы и помечены, и новая кнопка внутри узла
 * попадёт под него сама.
 */
function editedText(el: HTMLElement): string {
	const copy = el.cloneNode(true) as HTMLElement
	for (const part of copy.querySelectorAll('[contenteditable="false"]')) part.remove()
	return copy.textContent ?? ''
}

function endEdit(commit: boolean) {
	if (!editing) return
	const { node, edge, el } = editing
	editing = null
	el.removeAttribute('contenteditable')
	el.classList.remove('editing')
	// В plaintext-only перенос приходит обычным \n, но хвостовые пустые
	// строки надо срезать: иначе узел тихо растёт при каждой правке.
	const text = editedText(el).replace(/\r/g, '').replace(/\n+$/, '').trim()

	let changed = false
	if (node) {
		if (commit && text && text !== node.text) {
			node.text = text
			changed = true
			view.relayout(true)
		}
		view.showRawText(node, false)
	} else if (edge) {
		if (commit && text !== edge.label) {
			edge.label = text
			changed = true
			view.relayout(true)
		} else {
			el.textContent = edge.label
		}
	}
	el.blur()
	history.seal()
	updateStats()
	/*
	 * Правка текста — такая же правка документа, как всякая другая, и кончаться
	 * должна тем же, чем кончается `mutate`: показать новый markdown и завести
	 * таймер записи. Этих двух строк здесь не было, и набранный текст жил
	 * только в памяти — до следующей правки чего угодно ещё. Замер: текст
	 * зафиксирован, в модели он есть, а в localStorage через полторы секунды
	 * по-прежнему прежний, и перезагрузка его теряла. Панель markdown при
	 * этом показывала не то, что на холсте.
	 */
	if (changed) {
		syncTextFromDoc()
		touch()
	}
}

// ───────────────────────────── указатель ─────────────────────────────────────

type Drop = { target: Node; mode: 'child' | 'before' | 'after' }

type Drag =
	| { kind: 'pan'; id: number; x: number; y: number; moved: number }
	| { kind: 'maybeLink'; id: number; from: Node; side: string; sx: number; sy: number }
	| { kind: 'link'; id: number; from: Node; over: string | null }
	/** Нажали на узел, но ещё не решили: клик это или перетаскивание. */
	| { kind: 'maybe'; id: number; node: Node; sx: number; sy: number }
	/** Перенос узла карты: меняется место в дереве, не координата. */
	| { kind: 'reorder'; id: number; node: Node; banned: Set<string>; drop: Drop | null }
	/** Перенос узла схемы: меняется координата. */
	| {
			kind: 'move'
			id: number
			node: Node
			gx: number
			gy: number
			group: { n: Node; dx: number; dy: number }[]
			/** Соседи, к которым можно прилипнуть; они за жест не двигаются. */
			near: Rect[]
		}
	/** Карточка доски: меняется ячейка, а не координата. */
	| { kind: 'card'; id: number; node: Node; cell: { lane: number; col: number } | null }
	/** Полоса Ганта: сдвиг по времени и смена секции. */
	| { kind: 'bar'; id: number; node: Node; x0: number; start: number; end: number; group: { n: Node; s: number; e: number }[] }
	/** Правый край полосы Ганта: длительность. */
	| { kind: 'barResize'; id: number; node: Node; x0: number; end: number }
	/** Нажали на точку изгиба: двойной клик её убирает, так что ждём движения. */
	| { kind: 'maybeBend'; id: number; edge: Edge; at: number; add: boolean; sx: number; sy: number }
	/** Тянут точку изгиба связи. */
	| { kind: 'bend'; id: number; edge: Edge; at: number; near: Rect[] }
	/** Нажали на сообщение sequence: клик это или перестановка — решит движение. */
	| { kind: 'maybeMsg'; id: number; edge: Edge; sx: number; sy: number }
	/** Перестановка сообщения по вертикали: меняется его место в порядке. */
	| { kind: 'msg'; id: number; edge: Edge; slot: number }
	/**
	 * Перенос стикера: меняется место ЛИСТА на холсте, а не узла в блоке.
	 * Единственный жест, который двигает целый блок, — и он же единственный,
	 * которому это позволено: только у стикера место есть в файле.
	 */
	| { kind: 'sticky'; id: number; block: Block; gx: number; gy: number; near: Rect[] }
	/**
	 * Размер листка за угол. Коробка на начало жеста запомнена целиком: от неё
	 * считается неподвижный угол, и считать его от текущей было бы нельзя —
	 * поправка копилась бы кадр за кадром, как и при прилипании переноса.
	 */
	| { kind: 'size'; id: number; block: Block; corner: StickyCorner; from: Rect }
	/** Рамка выделения: тянется по фону с зажатым Shift. */
	| { kind: 'marquee'; id: number; sx: number; sy: number; add: Node[] }

let drag: Drag | null = null
/**
 * Зона у правого края полосы Ганта, за которую её растягивают, — в пикселях
 * ЭКРАНА. В мировых единицах она сжималась бы вместе с масштабом и на
 * отдалении становилась недосягаемой. Пальцу зоны мыши мало: он накрывает
 * её целиком и не видит, куда попал.
 */
const resizeEdge = () => (matchMedia('(pointer: coarse)').matches ? 22 : 12)

/** Насколько близко к линии соседа узел к ней дотягивается — в пикселях ЭКРАНА. */
const SNAP_PX = 7

/**
 * Насколько далеко от узла его ещё можно выбрать целью переноса — тоже
 * в пикселях ЭКРАНА, и по той же причине, что у полосы Ганта: целятся глазом,
 * а на общем плане узел в десять пикселей шириной, и мировой радиус там
 * означал бы, что попасть надо в саму букву.
 */
const DROP_PX = 32

/**
 * Отклик на прилипание. У Whimsical это стук трекпада в их же приложении;
 * в браузере такого нет, зато у телефона есть вибромотор — а палец как раз
 * менее точен, чем мышь.
 *
 * Дёргаем по фронту: в момент, когда прилипание появилось. Иначе телефон
 * гудел бы весь перенос. На iOS `vibrate` не поддерживается, там это просто
 * ничего не делает, и обещать обратное не надо.
 */
let wasSnapped = false
const hapticsOn = () => prefs.on('haptics')

function buzz(on: boolean) {
	if (on && !wasSnapped && hapticsOn() && coarse()) navigator.vibrate?.(8)
	wasSnapped = on
}

/** Куда сдвигает каждая стрелка. */
const NUDGE: Record<string, [number, number] | undefined> = {
	ArrowLeft: [-1, 0],
	ArrowRight: [1, 0],
	ArrowUp: [0, -1],
	ArrowDown: [0, 1],
}

/**
 * Допуск сетки — тоже экранный и меньше объектного: точки стоят часто, и с
 * большим допуском магнитным становится вообще всё.
 */
const GRID_PX = 4

/**
 * Прилипание к сетке: выключено по умолчанию и помнится между запусками.
 *
 * Выключено потому, что схема приезжает из автоматической раскладки, где
 * координаты шагу не кратны: включённая по умолчанию сетка сдвигала бы
 * каждый узел при первом же касании.
 */
let snapGrid = prefs.on('grid')

/** Сетка для прилипания — или null, когда к ней не тянем. */
const gridNow = () => (snapGrid ? { step: GRID, tol: GRID_PX / view.cam.z } : null)

/**
 * Кладёт карточку в ячейку и восстанавливает порядок внутри неё по высоте,
 * чтобы соседи не прыгали относительно того, куда её отпустили.
 */
function dropCard(b: Block, node: Node, lane: number, col: number, wy: number) {
	const isSwimlane = b.board === 'swimlane'
	mutate(() => {
		node.lane = lane
		// У дорожек колонка это слой графа, её назначает раскладка: перенос
		// шага в другую дорожку меняет исполнителя, а не место в потоке.
		if (!isSwimlane) node.col = col
		const peers = b.nodes.filter((n) => n !== node && n.lane === lane && n.col === (isSwimlane ? n.col : col))
		const before = cardSlot(peers, wy)
		const rest = b.nodes.filter((n) => n !== node)
		const at = rest.indexOf(peers[before] ?? peers[peers.length - 1] ?? node)
		rest.splice(at < 0 ? rest.length : at + (before >= peers.length ? 1 : 0), 0, node)
		b.nodes = rest
	})
}

/**
 * Куда встанет перетаскиваемый узел карты.
 *
 * Правило взято у Whimsical: верхняя и нижняя трети узла означают «стать
 * соседом до/после», середина — «стать ребёнком». Корень соседа иметь не может,
 * поэтому над ним любая зона читается как «ребёнок».
 */
function computeDrop(dragged: Node, wx: number, wy: number): Drop | null {
	const b = blockOf(dragged)
	if (!b || b.kind !== 'mindmap') return null
	const banned = subtreeUids(dragged)
	// Своё поддерево в кандидаты не идёт: узел нельзя сделать ребёнком
	// собственного ребёнка.
	const cands = view.visibleNodes().filter((n) => !banned.has(n.uid) && b.nodes.includes(n))
	const i = dropTarget({ x: wx, y: wy }, cands.map(rectOf), DROP_PX / view.cam.z)
	const n = cands[i]
	if (!n) return null

	return { target: n, mode: dropMode({ y: n.y, h: n.h, hasParent: !!n.parent }, wy) }
}

function showDrop(d: Drop | null, prev: Drop | null) {
	if (prev) view.elementOf(prev.target.uid)?.classList.remove('droptarget')
	if (!d) {
		view.setDropLine(null)
		return
	}
	if (d.mode === 'child') {
		view.elementOf(d.target.uid)?.classList.add('droptarget')
		view.setDropLine(null)
	} else {
		view.setDropLine({
			x: d.target.x,
			y: d.mode === 'before' ? d.target.y - 5 : d.target.y + d.target.h + 2,
			w: d.target.w,
		})
	}
}

function applyDrop(dragged: Node, d: Drop) {
	const b = blockOf(dragged)
	if (!b || !dragged.parent) return
	mutate(() => {
		const from = dragged.parent!
		from.children.splice(from.children.indexOf(dragged), 1)
		if (d.mode === 'child') {
			d.target.children.push(dragged)
			dragged.parent = d.target
			d.target.collapsed = false
		} else {
			const p = d.target.parent!
			const i = p.children.indexOf(d.target) + (d.mode === 'after' ? 1 : 0)
			p.children.splice(i, 0, dragged)
			dragged.parent = p
		}
		rebuildTree(b)
	})
}

function capture(id: number) {
	try {
		canvas.setPointerCapture(id)
	} catch {
		/* захват не обязателен: без него жест просто не переживёт уход курсора */
	}
}

/**
 * Освобождение тоже должно быть безобидным. `?.` здесь не спасает: метод есть
 * всегда, но бросает, если захвата не было, — и тогда исключение обрывало бы
 * завершение жеста, то есть саму правку, ради которой жест и затевался.
 */
function release(id: number) {
	try {
		canvas.releasePointerCapture(id)
	} catch {
		/* захвата не было — освобождать нечего */
	}
}

// ───────────────────────────── касания ───────────────────────────────────────

/*
 * У пальца нет ни колеса, ни Shift, ни двойного клика, поэтому три жеста
 * заменяют то, чего на тач-экране не бывает: щипок — зум, долгое нажатие —
 * Shift, двойной тап — правку текста. Всё остальное (выделение, перенос,
 * связи) указатель уже умеет: браузер шлёт за палец те же pointer-события.
 */

/** Пальцы, лежащие на холсте. Мышь сюда не попадает: указатель у неё один. */
const fingers = new Map<number, Pt>()
/** Щипок: два пальца, которые вместе ведут масштаб и панораму. */
let pinching: { a: number; b: number; prev: [Pt, Pt] } | null = null
let pressTimer = 0
/** Где лежит палец, ожидающий долгого нажатия; сдвинулся — ожидание снято. */
let pressAt: Pt | null = null
let lastTap: { t: number; x: number; y: number; id: string } | null = null
/** Когда двойной тап сам открыл правку: гасит dblclick, если браузер его синтезировал. */
let tapEditAt = 0

const ptOf = (e: PointerEvent): Pt => ({ x: e.clientX, y: e.clientY })

/**
 * Мелкие кнопки на холсте: «плюс» на кромке узла, точка изгиба связи,
 * хваталка сообщения. Все три — круги в полтора десятка пикселей, и палец
 * на них гуляет; порог протяжки у них свой, шире обычного пальцевого.
 */
const BUTTON_DRAG = new Set(['maybeLink', 'maybeBend', 'maybeMsg'])

/** Углы, за которые тянут лист. Порядок — тот же, что у ручек в виде. */
const STICKY_CORNERS: StickyCorner[] = ['tl', 'tr', 'br', 'bl']

/** Нажатие ушло дальше порога — значит, это уже перенос, а не клик. */
const moved = (e: PointerEvent, d: { sx: number; sy: number; kind: string }) =>
	past({ x: d.sx, y: d.sy }, ptOf(e), dragSlop(e.pointerType === 'touch', BUTTON_DRAG.has(d.kind)))

/**
 * Жест, который ещё ничего не изменил в документе, можно бросить на полпути:
 * палец, лёгший вторым, просит щипок, а не перенос узла. Начатую правку
 * (перенос, растяжку, рамку) бросать нельзя — она уже меняет модель.
 */
function dropPendingDrag(): boolean {
	if (!drag) return true
	if (drag.kind === 'pan') canvas.classList.remove('panning')
	else if (
		drag.kind !== 'maybe' &&
		drag.kind !== 'maybeLink' &&
		drag.kind !== 'maybeMsg' &&
		drag.kind !== 'maybeBend'
	)
		return false
	drag = null
	return true
}

/** Палец снят: щипок распадается, а оставшийся палец ведёт панораму дальше. */
function untrackTouch(e: PointerEvent) {
	fingers.delete(e.pointerId)
	clearTimeout(pressTimer)
	pressAt = null
	if (!pinching || (fingers.has(pinching.a) && fingers.has(pinching.b))) return
	pinching = null
	const rest = [...fingers.entries()][0]
	if (!rest) return
	// Холст не должен замирать под вторым пальцем, пока тот ещё на экране.
	// `moved` сразу большой: это хвост щипка, а не тап по фону, и снимать
	// выделение, когда палец оторвётся, незачем.
	drag = { kind: 'pan', id: rest[0], x: rest[1].x, y: rest[1].y, moved: 99 }
	canvas.classList.add('panning')
}

/**
 * Слушатель нажатия для пальцев. Он стоит ПЕРЕД основным, и это важно дважды:
 * щипок успевает забрать событие себе, а долгое нажатие — запомнить выделение
 * до того, как обычный тап его заменит.
 */
canvas.addEventListener('pointerdown', (e) => {
	if (e.pointerType !== 'touch') return
	fingers.set(e.pointerId, ptOf(e))
	clearTimeout(pressTimer)
	pressAt = null

	if (fingers.size > 1) {
		// Второй палец начинает щипок — основному слушателю событие не достаётся,
		// иначе он тут же переписал бы жест панорамой.
		if (fingers.size === 2 && dropPendingDrag()) {
			const [a, b] = [...fingers.keys()] as [number, number]
			pinching = { a, b, prev: [{ ...fingers.get(a)! }, { ...fingers.get(b)! }] }
		}
		e.stopImmediatePropagation()
		return
	}

	const t = e.target as HTMLElement
	const nodeEl = t.closest('.mm-node') as HTMLElement | null
	const edgeHit = t.closest('.mm-edge-hit') as SVGPathElement | null
	const id = nodeEl?.dataset.id ?? (edgeHit?.dataset.edge ? `e:${edgeHit.dataset.edge}` : '')
	const now = Date.now()
	const at = ptOf(e)

	// Двойной тап — правка текста. Одиночным её не завести: он выделяет, а
	// выделение нужно само по себе.
	const twice =
		lastTap && lastTap.id === id && now - lastTap.t < DOUBLE_TAP_MS && near(at, lastTap, TOUCH_SLOP * 2)
	if (twice && id) {
		lastTap = null
		drag = null
		tapEditAt = now
		e.stopImmediatePropagation()
		if (id.startsWith('e:')) {
			const edge = edgeById(id.slice(2))
			if (edge) {
				selectEdge(edge)
				startEdgeEdit(edge)
			}
		} else {
			const n = nodeById(id)
			if (n) {
				select(n)
				startEdit(n, true)
			}
		}
		return
	}
	lastTap = { t: now, x: at.x, y: at.y, id }

	// Долгое нажатие заменяет Shift: на узле — добавить к выделению, по фону —
	// рамка. Таймер смотрит на жест, который основной слушатель заведёт следом.
	pressAt = at
	const was = [...selection]
	pressTimer = window.setTimeout(() => {
		pressAt = null
		if (!drag || drag.id !== e.pointerId) return
		if (drag.kind === 'maybe') {
			const n = drag.node
			selectMany(was.includes(n) ? was.filter((m) => m !== n) : [...was, n])
			// Жест не обрываем: палец, не отрываясь, может потащить — и утащит
			// уже всю группу. Отпустят — останется просто добавленный узел.
		} else if (drag.kind === 'pan' && drag.moved < TOUCH_SLOP) {
			canvas.classList.remove('panning')
			drag = { kind: 'marquee', id: e.pointerId, sx: at.x, sy: at.y, add: was }
		}
	}, LONG_PRESS_MS)
})

/*
 * Наведение на «плюс» листка показывает будущего соседа, уход — убирает.
 *
 * Только мышью: у пальца наведения не бывает, и показывать предпросмотр
 * на касании значило бы мигать листом за мгновение до того, как появится
 * настоящий. Во время жеста — тоже нет: там уже что-то тащат.
 */
canvas.addEventListener('pointerover', (e) => {
	const t = e.target as HTMLElement
	if (drag || e.pointerType === 'touch' || !t.classList?.contains('mm-handle')) return
	showNextSheet(t.dataset.side ?? 'r')
})

canvas.addEventListener('pointerout', (e) => {
	if ((e.target as HTMLElement).classList?.contains('mm-handle')) hideNextSheet()
})

canvas.addEventListener('pointerdown', (e) => {
	// В показе холст не выделяет и не панорамирует, а листает: правая
	// половина вперёд, левая назад. Иначе с телефона показ не пролистать —
	// клавиш там нет.
	if (slide !== null) {
		e.preventDefault()
		showSlide(slide + (e.clientX > window.innerWidth / 2 ? 1 : -1))
		return
	}

	const t = e.target as HTMLElement
	const nodeEl = t.closest('.mm-node') as HTMLElement | null

	// Нажатие мимо того, что правят, фиксирует правку; внутри — нет. Иначе
	// пальцем не поставить курсор в текст: тап по нему же её и закрывал бы.
	if (editing && !editing.el.contains(t)) endEdit(true)

	// 1. точка на краю узла: клик создаёт ребёнка — у листка такой же лист
	// рядом, — протяжка рисует связь, и только в схеме
	if (t.classList.contains('mm-handle') && selected) {
		// Предпросмотр своё отработал: сейчас появится настоящий лист.
		hideNextSheet()
		drag = {
			kind: 'maybeLink',
			id: e.pointerId,
			from: selected,
			side: t.dataset.side ?? 'r',
			sx: e.clientX,
			sy: e.clientY,
		}
		capture(e.pointerId)
		e.preventDefault()
		return
	}

	// 1.1. угол выделенного листка: за него меняют размер. Порога протяжки
	// у ручки нет: кнопка это ручка размера или ничего, и клик по ней без
	// движения ничего не меняет — размер выйдет тот же, что был.
	if (t.classList.contains('mm-grip') && selected) {
		const b = blockOf(selected)
		const corner = STICKY_CORNERS.find((c) => c === t.dataset.corner)
		if (b?.kind === 'sticky' && corner) {
			drag = {
				kind: 'size',
				id: e.pointerId,
				block: b,
				corner,
				from: {
					x: Math.round(b.bounds.x),
					y: Math.round(b.bounds.y),
					w: Math.round(b.bounds.w),
					h: Math.round(b.bounds.h),
				},
			}
			capture(e.pointerId)
			e.preventDefault()
			return
		}
	}

	// 1.2. точка изгиба выделенной связи: тянут её саму или заводят новую
	if (t.classList.contains('mm-bend') && selectedEdge) {
		drag = {
			kind: 'maybeBend',
			id: e.pointerId,
			edge: selectedEdge,
			at: Number(t.dataset.i),
			add: t.dataset.mid === '1',
			sx: e.clientX,
			sy: e.clientY,
		}
		capture(e.pointerId)
		e.preventDefault()
		e.stopPropagation()
		return
	}

	// 1.4. кружок сворачивания — сворачиваем ветку, выделение не трогаем:
	// `toggleCollapse` работает по переданному узлу, а сворачивают чаще
	// чужую ветку — ту, что мешает смотреть на свою.
	if (t.classList.contains('mm-fold') && nodeEl) {
		const n = nodeById(nodeEl.dataset.id!)
		if (n) toggleCollapse(n)
		e.stopPropagation()
		return
	}

	// 1.5. галочка — выделяем узел и переключаем его
	if (t.classList.contains('mm-box') && nodeEl) {
		const n = nodeById(nodeEl.dataset.id!)
		if (n) {
			// Выделение идёт ПЕРЕД переключением, и это не украшение:
			// `toggleCheck` применяется ко всему выделению, поэтому без него
			// щелчок по галочке невыделенного узла менял галочки у выделенных —
			// нажал на один, изменился другой.
			//
			// Уже выделенного узла выделение не трогаем: групповое
			// переключение остаётся — выдели несколько и нажми на любую.
			if (!selection.includes(n)) select(n)
			toggleCheck(n)
		}
		e.stopPropagation()
		return
	}

	// 2. узел — выделяем и запоминаем как кандидата на перенос
	if (nodeEl && !nodeEl.hasAttribute('contenteditable')) {
		const n = nodeById(nodeEl.dataset.id!)
		// Shift добавляет к выделению или убирает из него; обычный клик по уже
		// выделенному узлу выделение не сбрасывает — иначе групповой перенос
		// был бы невозможен: нажатие само бы его и разрушило.
		if (e.shiftKey) select(n, true)
		else if (!n || !selection.includes(n)) select(n)
		if (n) {
			drag = { kind: 'maybe', id: e.pointerId, node: n, sx: e.clientX, sy: e.clientY }
			capture(e.pointerId)
		}
		e.stopPropagation()
		return
	}
	if (nodeEl) return

	// 3. ребро — выделяем (ловим по широкой прозрачной копии)
	const hit = t.closest('.mm-edge-hit') as SVGPathElement | null
	if (hit?.dataset.edge) {
		const edge = edgeById(hit.dataset.edge)
		selectEdge(edge)
		// Порядок сообщений — это содержание диаграммы, поэтому их можно
		// переставлять; у схем вертикаль ничего не значит, и там перетаскивать
		// связь незачем.
		if (edge && blockOfEdge(edge)?.kind === 'sequence') {
			drag = { kind: 'maybeMsg', id: e.pointerId, edge, sx: e.clientX, sy: e.clientY }
			capture(e.pointerId)
		}
		return
	}

	if (t.closest('.mm-label')) return

	// 4. фон: с Shift — рамка выделения, иначе панорама
	if (e.shiftKey) {
		drag = { kind: 'marquee', id: e.pointerId, sx: e.clientX, sy: e.clientY, add: [...selection] }
		capture(e.pointerId)
		return
	}
	drag = { kind: 'pan', id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 }
	canvas.classList.add('panning')
	capture(e.pointerId)
})

/**
 * Где курсор последний раз был над холстом, в экранных координатах.
 *
 * Клавиша кладёт листок под курсор, а до неё события мыши не доходят:
 * спросить «где сейчас мышь» браузер не даёт, помнить приходится самому.
 * Экранные, а не мировые: между движением мыши и нажатием клавиши камеру
 * могли увезти колесом, и мировая точка к тому времени уже не под курсором.
 */
let cursor: { x: number; y: number } | null = null

/*
 * Прокрутка у края: пока что-то тащат, холст сам едет под указателем.
 *
 * Правило и числа — в edge.ts, здесь только кадры. Кадр делает две вещи:
 * сдвигает камеру и повторяет то же самое движение указателя с последним его
 * положением. Повторяет, а не дублирует: указатель стоит на месте, но мир под
 * ним уехал, и узел обязан доехать вместе с миром — со всем прилипанием,
 * направляющими и подсветкой цели, которые уже написаны в обработчике ниже.
 * Второй код, двигающий узел сам, разошёлся бы с ними на первой же правке.
 *
 * Панорама в этот список не входит: холст при ней и так едет за указателем.
 * Рамка выделения — тоже, и это ограничение, а не недосмотр: её начало живёт
 * в экранных координатах, так что прокрутка не растила бы рамку, а возила бы
 * её по схеме целиком.
 */
const EDGE_DRAG = new Set(['move', 'sticky', 'card', 'reorder', 'link', 'msg', 'bend', 'bar', 'barResize'])

let edge: {
	x: number
	y: number
	alt: boolean
	id: number
	type: string
	pull: { x: number; y: number }
	/** Когда указатель вошёл в полосу у кромки, и когда был прошлый кадр. */
	since: number
	prev: number
	raf: number
} | null = null

/** Холст в координатах окна: полоса у кромки считается от него. */
function hostBox() {
	const r = canvas.getBoundingClientRect()
	return { x: r.left, y: r.top, w: r.width, h: r.height }
}

function edgeStop() {
	if (edge) cancelAnimationFrame(edge.raf)
	edge = null
}

function edgeWatch(e: PointerEvent) {
	if (!drag || !EDGE_DRAG.has(drag.kind)) return edgeStop()
	// Полосу расширяет палец, а не устройство: на планшете с мышью кромка
	// остаётся узкой, потому что мышью в неё попадают.
	const pull = edgePull({ x: e.clientX, y: e.clientY }, hostBox(), e.pointerType === 'touch')
	if (!pull.x && !pull.y) return edgeStop()
	const at = { x: e.clientX, y: e.clientY, alt: e.altKey, id: e.pointerId, type: e.pointerType, pull }
	// Часы задержки идут с первого кадра у кромки: ушёл и вернулся — отсчёт заново.
	if (edge) Object.assign(edge, at)
	else {
		const now = performance.now()
		edge = { ...at, since: now, prev: now, raf: requestAnimationFrame(edgeFrame) }
	}
}

function edgeFrame(now: number) {
	const d = edge
	if (!d) return
	if (!drag || !EDGE_DRAG.has(drag.kind)) return edgeStop()
	const s = edgeStep(d.pull, now - d.since, now - d.prev, hostBox())
	d.prev = now
	d.raf = requestAnimationFrame(edgeFrame)
	if (!s.dx && !s.dy) return
	view.panBy(s.dx, s.dy)
	canvas.dispatchEvent(
		new PointerEvent('pointermove', {
			pointerId: d.id,
			pointerType: d.type,
			clientX: d.x,
			clientY: d.y,
			altKey: d.alt,
		})
	)
}

canvas.addEventListener('pointermove', (e) => {
	cursor = { x: e.clientX, y: e.clientY }
	if (e.pointerType === 'touch') {
		const p = fingers.get(e.pointerId)
		if (p) {
			p.x = e.clientX
			p.y = e.clientY
		}
		// Сдвинулся — значит, это не долгое нажатие, а протяжка.
		if (pressAt && !near(p ?? pressAt, pressAt, TOUCH_SLOP)) {
			clearTimeout(pressTimer)
			pressAt = null
		}
		if (pinching) {
			const a = fingers.get(pinching.a)
			const b = fingers.get(pinching.b)
			if (a && b) {
				const step = pinchStep(pinching.prev, [a, b])
				// Сначала панорама, потом масштаб вокруг новой середины: так
				// точка между пальцами остаётся на том же месте схемы.
				view.panBy(step.dx, step.dy)
				view.zoomAt(step.cx, step.cy, step.zoom)
				pinching.prev = [{ ...a }, { ...b }]
			}
			return
		}
	}
	if (!drag || e.pointerId !== drag.id) return
	edgeWatch(e)

	if (drag.kind === 'maybeLink') {
		if (!moved(e, drag)) return
		const b = blockOf(drag.from)
		if (b?.kind !== 'flow') {
			// В карте структуру задаёт дерево, у листка доска плоская —
			// рисовать связь нечем ни там, ни там.
			drag = null
			return
		}
		drag = { kind: 'link', id: drag.id, from: drag.from, over: null }
	}

	if (drag.kind === 'maybeMsg') {
		if (!moved(e, drag)) return
		canvas.classList.add('dragging-node')
		view.markEdgeDragging(drag.edge.uid, true)
		drag = { kind: 'msg', id: drag.id, edge: drag.edge, slot: -1 }
	}

	if (drag.kind === 'msg') {
		const b = blockOfEdge(drag.edge)!
		const w = view.screenToWorld(e.clientX, e.clientY)
		drag.slot = sequenceSlotAt(b, w.y)
		const span = sequenceSpan(b)
		view.setDropLine({ x: span.x, y: sequenceSlotY(b, drag.slot), w: span.w })
		return
	}

	if (drag.kind === 'maybeBend') {
		if (!moved(e, drag)) return
		const edge = drag.edge
		const b = blockOfEdge(edge)
		if (!b) {
			drag = null
			return
		}
		history.push(doc, `bend:${edge.uid}`)
		// Маршрут руками означает ручную раскладку: иначе первый же пересчёт
		// слоёв проложил бы связь заново, и точка никуда бы не делась — просто
		// перестала бы что-либо значить. Тот же переход, что и у переноса узла.
		toManual(b)
		// Нынешний маршрут становится ручным целиком: в автоматической схеме
		// связь могла огибать слои, и обнулить этот обход ради одной новой
		// точки значило бы сломать линию на ровном месте.
		edge.hand = edge.bend.map((p) => ({ ...p }))
		const w = view.screenToWorld(e.clientX, e.clientY)
		if (drag.add) edge.hand.splice(drag.at, 0, { x: w.x, y: w.y })
		canvas.classList.add('dragging-node')
		drag = {
			kind: 'bend',
			id: drag.id,
			edge,
			at: drag.at,
			// Прилипать есть к чему: точка встаёт по краям и центрам узлов
			// и по сетке — шесть линий прямоугольника работают и для точки.
			near: b.nodes.filter((m) => !m.dummy).map((m) => ({ x: m.x, y: m.y, w: m.w, h: m.h })),
		}
	}

	if (drag.kind === 'bend') {
		const w = view.screenToWorld(e.clientX, e.clientY)
		const point = { x: w.x, y: w.y, w: 0, h: 0 }
		const s = e.altKey ? { dx: 0, dy: 0, guides: [] } : snap(point, drag.near, SNAP_PX / view.cam.z, gridNow())
		view.setGuides(s.guides)
		buzz(s.dx !== 0 || s.dy !== 0)
		const hand = drag.edge.hand
		if (hand?.[drag.at]) hand[drag.at] = { x: point.x + s.dx, y: point.y + s.dy }
		view.relayout(false, false)
		refreshCtx()
		return
	}

	// Порог: пока палец не ушёл дальше нескольких пикселей, это ещё клик.
	if (drag.kind === 'maybe') {
		if (!moved(e, drag)) return
		const n = drag.node
		const b = blockOf(n)
		// Отсчёт берётся от точки НАЖАТИЯ, а не от первого движения: иначе
		// сдвиг теряет порог в несколько пикселей, а при одном событии
		// движения получается ровно ноль.
		const w0 = view.screenToWorld(drag.sx, drag.sy)
		// Что именно начинается, решает `drag.ts` по виду блока и месту хвата.
		const grab = b
			? grabKind({
					kind: b.kind,
					swimlane: b.board === 'swimlane',
					hasParent: !!n.parent,
					atRightEdge: w0.x > n.ax + n.aw - resizeEdge() / view.cam.z,
				})
			: null
		if (!b || !grab) {
			drag = null
			return
		}
		canvas.classList.add('dragging-node')
		view.elementOf(n.uid)?.classList.add('dragging')

		if (grab === 'sticky') {
			history.push(doc, `sticky:${n.uid}`)
			drag = {
				kind: 'sticky',
				id: drag.id,
				block: b,
				// Хват за точку нажатия, а не за угол: иначе лист прыгнул бы
				// под курсор в первый же кадр.
				gx: w0.x - b.bounds.x,
				gy: w0.y - b.bounds.y,
				// Прилипать есть к чему: края остальных блоков. Стикеры
				// ставят рядком, и ровнять их на глаз — лишняя работа.
				near: doc.blocks.filter((o) => o !== b).map((o) => ({ ...o.bounds })),
			}
		} else if (grab === 'card') {
			drag = { kind: 'card', id: drag.id, node: n, cell: null }
		} else if (grab === 'barResize') {
			history.push(doc, `bar:${n.uid}`)
			drag = { kind: 'barResize', id: drag.id, node: n, x0: w0.x, end: n.ganttEnd! }
		} else if (grab === 'bar') {
			history.push(doc, `bar:${n.uid}`)
			const peers = selection.filter((m) => m !== n && blockOf(m) === b && m.ganttStart !== undefined)
			drag = {
				kind: 'bar',
				id: drag.id,
				node: n,
				x0: w0.x,
				start: n.ganttStart!,
				end: n.ganttEnd!,
				group: peers.map((m) => ({ n: m, s: m.ganttStart!, e: m.ganttEnd! })),
			}
		} else if (grab === 'reorder') {
			drag = { kind: 'reorder', id: drag.id, node: n, banned: subtreeUids(n), drop: null }
		} else {
			const w = view.screenToWorld(e.clientX, e.clientY)
			history.push(doc, `move:${n.uid}`)
			// Первый перенос переводит всю схему на ручную раскладку: смешивать
			// алгоритм и руками расставленные узлы — верный способ получить
			// непредсказуемый результат. Для уже ручной схемы это тоже не
			// впустую — см. `toManual`.
			toManual(b)
			// Остальные выделенные едут тем же смещением, сохраняя взаимное
			// расположение: иначе групповой перенос схлопнул бы их в точку.
			const peers = selection.filter((m) => m !== n && blockOf(m) === b)
			drag = {
				kind: 'move',
				id: drag.id,
				node: n,
				gx: w.x - n.x,
				gy: w.y - n.y,
				group: peers.map((m) => ({ n: m, dx: m.x - n.x, dy: m.y - n.y })),
				// Снимок соседей на начало жеста: они стоят на месте, и
				// пересобирать список на каждое движение мыши незачем.
				near: b.nodes
					.filter((m) => !m.dummy && m !== n && !peers.includes(m))
					.map((m) => ({ x: m.x, y: m.y, w: m.w, h: m.h })),
			}
		}
	}

	if (drag.kind === 'size') {
		const b = drag.block
		const w = view.screenToWorld(e.clientX, e.clientY)
		// Сетка держит и размер: угол встаёт на те же точки, по которым лист
		// ходит, и лист, поставленный на сетку, остаётся на ней после растяжки.
		// ⌥ снимает её целиком — как и при переносе, и ровно затем же.
		const g = e.altKey ? null : gridNow()
		const to = g ? { x: Math.round(w.x / g.step) * g.step, y: Math.round(w.y / g.step) * g.step } : w
		const box = sizeByCorner(drag.from, drag.corner, to, {
			wMin: STICKY_W.min,
			wMax: STICKY_W.max,
			hMin: STICKY_H.min,
			hMax: b.embed ? STICKY_H.embed : STICKY_H.max,
		})
		b.at = { x: box.x, y: box.y }
		b.width = box.w
		b.height = box.h
		// С замером, в отличие от переноса: размер только что изменился, и
		// кегль под новую коробку подбирает как раз он.
		view.relayout(false)
		refreshCtx()
		return
	}

	if (drag.kind === 'sticky') {
		const w = view.screenToWorld(e.clientX, e.clientY)
		const b = drag.block
		const want = { x: w.x - drag.gx, y: w.y - drag.gy, w: b.bounds.w, h: b.bounds.h }
		const s = e.altKey ? { dx: 0, dy: 0, guides: [] } : snap(want, drag.near, SNAP_PX / view.cam.z, gridNow())
		view.setGuides(s.guides)
		buzz(s.dx !== 0 || s.dy !== 0)
		b.at = { x: Math.round(want.x + s.dx), y: Math.round(want.y + s.dy) }
		view.relayout(false, false)
		refreshCtx()
		return
	}

	if (drag.kind === 'marquee') {
		const r = marquee({ x: drag.sx, y: drag.sy }, { x: e.clientX, y: e.clientY })
		const host = canvas.getBoundingClientRect()
		view.setMarquee({ x: r.x - host.left, y: r.y - host.top, w: r.w, h: r.h })
		const a = view.screenToWorld(r.x, r.y)
		const b2 = view.screenToWorld(r.x + r.w, r.y + r.h)
		const hit = view.nodesInRect({ x: a.x, y: a.y, w: b2.x - a.x, h: b2.y - a.y })
		selectMany([...drag.add.filter((n) => !hit.includes(n)), ...hit])
		return
	}

	if (drag.kind === 'card') {
		const b = blockOf(drag.node)!
		const w = view.screenToWorld(e.clientX, e.clientY)
		view.setGhost(drag.node, w.x - drag.node.aw / 2, w.y - drag.node.ah / 2)
		const c = cellAt(b.cells ?? [], w.x, w.y)
		drag.cell = c ? { lane: c.lane, col: c.col } : null
		view.setCellBox(c)
		return
	}

	if (drag.kind === 'bar' || drag.kind === 'barResize') {
		const b = blockOf(drag.node)!
		const w = view.screenToWorld(e.clientX, e.clientY)
		const days = barDays(drag.x0, w.x, b.pxDay ?? 1)
		if (drag.kind === 'bar') {
			drag.node.ganttStart = drag.start + days * DAY
			drag.node.ganttEnd = drag.end + days * DAY
			for (const g of drag.group) {
				g.n.ganttStart = g.s + days * DAY
				g.n.ganttEnd = g.e + days * DAY
			}
		} else {
			drag.node.ganttEnd = barEnd(drag.node.ganttStart!, drag.end, days, DAY)
		}
		view.relayout(false, false)
		refreshCtx()
		return
	}

	if (drag.kind === 'reorder') {
		const w = view.screenToWorld(e.clientX, e.clientY)
		view.setGhost(drag.node, w.x - drag.node.aw / 2, w.y - drag.node.ah / 2)
		const next = computeDrop(drag.node, w.x, w.y)
		if (next?.target !== drag.drop?.target || next?.mode !== drag.drop?.mode) {
			showDrop(next, drag.drop)
			drag.drop = next
		}
		// Культя связи от будущего родителя — видно, куда узел подключится.
		const parent = next ? (next.mode === 'child' ? next.target : next.target.parent) : null
		view.setStub(parent, parent ? parent.side : null)
		return
	}

	if (drag.kind === 'move') {
		const w = view.screenToWorld(e.clientX, e.clientY)
		const n = drag.node
		// Прилипание считается по тому месту, куда узел попал бы без него,
		// и только потом двигает: иначе поправка копилась бы кадр за кадром.
		const moving = { x: w.x - drag.gx, y: w.y - drag.gy, w: n.w, h: n.h }
		// ⌥ на время жеста снимает прилипание целиком — и объектное, и сетку.
		// Без такой отмены поставить узел чуть мимо ровного было бы нельзя,
		// а это именно то, зачем в схему лезут руками.
		const s = e.altKey
			? { dx: 0, dy: 0, guides: [] }
			: snap(moving, drag.near, SNAP_PX / view.cam.z, gridNow())
		view.setGuides(s.guides)
		buzz(s.dx !== 0 || s.dy !== 0)
		drag.node.mx = moving.x + s.dx
		drag.node.my = moving.y + s.dy
		for (const g of drag.group) {
			g.n.mx = drag.node.mx + g.dx
			g.n.my = drag.node.my + g.dy
		}
		// Без повторного замера: размеры при переносе не меняются.
		view.relayout(false, false)
		refreshCtx()
		return
	}

	if (drag.kind === 'pan') {
		const dx = e.clientX - drag.x
		const dy = e.clientY - drag.y
		drag.moved += Math.abs(dx) + Math.abs(dy)
		drag.x = e.clientX
		drag.y = e.clientY
		view.panBy(dx, dy)
		return
	}

	const p = view.screenToWorld(e.clientX, e.clientY)
	view.setPreview(drag.from, p)
	const overId = view.nodeAt(e.clientX, e.clientY)
	if (overId !== drag.over) {
		if (drag.over) view.elementOf(drag.over)?.classList.remove('droptarget')
		drag.over = overId && overId !== drag.from.uid ? overId : null
		if (drag.over) view.elementOf(drag.over)?.classList.add('droptarget')
	}
})

/**
 * Хвост жеста, правившего документ напрямую, в обход `mutate`: перенос узла,
 * полоса Ганта, точка изгиба.
 *
 * Главное здесь — `touch`. Без него ручная раскладка жила только в памяти:
 * узел перетащили, `%% pos` в текст записался, а в библиотеку текст так
 * и не ушёл — перезагрузка возвращала схему к автоматической. Остальные
 * правки идут через `mutate`, и запись у них была с самого начала.
 */
function afterDrag() {
	assignUids(doc.blocks)
	view.relayout(true)
	syncTextFromDoc()
	updateStats()
	touch()
}

function endDrag(e: PointerEvent) {
	if (e.pointerType === 'touch') untrackTouch(e)
	if (!drag || e.pointerId !== drag.id) return
	edgeStop()
	const d = drag
	drag = null
	release(e.pointerId)
	canvas.classList.remove('dragging-node')

	// был обычный клик
	if (d.kind === 'maybe' || d.kind === 'maybeMsg' || d.kind === 'maybeBend') return

	if (d.kind === 'bend') {
		view.setGuides([])
		wasSnapped = false
		afterDrag()
		return
	}

	if (d.kind === 'sticky') {
		view.setGuides([])
		wasSnapped = false
		afterDrag()
		return
	}

	if (d.kind === 'size') {
		afterDrag()
		return
	}

	if (d.kind === 'marquee') {
		view.setMarquee(null)
		return
	}

	if (d.kind === 'msg') {
		view.setDropLine(null)
		view.markEdgeDragging(d.edge.uid, false)
		const b = blockOfEdge(d.edge)!
		const from = b.edges.indexOf(d.edge)
		// Место вставки считается по исходному списку, поэтому при переносе
		// вниз индекс сдвигается на единицу после изъятия самого сообщения.
		const to = d.slot > from ? d.slot - 1 : d.slot
		if (d.slot >= 0 && to !== from) {
			mutate(() => {
				b.edges.splice(from, 1)
				b.edges.splice(to, 0, d.edge)
			})
		}
		selectEdge(d.edge)
		return
	}

	// Точку нажали, но не потянули — значит, просят новый узел. В схеме какой
	// именно, говорит сторона: по ходу потока — следующий шаг, против хода —
	// предыдущий, поперёк — ветка рядом. У карты точки стоят по оси роста,
	// и обе значат одно: ребёнка, потому что сторону ветки в двустороннем
	// дереве выбирает не человек, а раскладка — по порядку детей.
	if (d.kind === 'maybeLink') {
		const b = blockOf(d.from)
		if (b?.kind === 'mindmap') addTreeNode(d.from, 'child')
		else if (b?.kind === 'flow') addFlowNext(d.from, flowModeBySide(b.dir, d.side), d.side)
		else if (b?.kind === 'sticky') newStickyBeside(b, d.side)
		return
	}

	if (d.kind === 'reorder') {
		view.setGhost(null)
		showDrop(null, d.drop)
		view.elementOf(d.node.uid)?.classList.remove('dragging')
		if (d.drop) {
			applyDrop(d.node, d.drop)
			select(d.node)
		}
		return
	}

	if (d.kind === 'card') {
		view.setGhost(null)
		view.setCellBox(null)
		view.elementOf(d.node.uid)?.classList.remove('dragging')
		if (d.cell) {
			const w = view.screenToWorld(e.clientX, e.clientY)
			const b = blockOf(d.node)!
			const moving = selection.includes(d.node)
				? selection.filter((m) => blockOf(m) === b)
				: [d.node]
			for (const m of moving) dropCard(b, m, d.cell.lane, d.cell.col, w.y)
			selectMany(moving)
		}
		return
	}

	if (d.kind === 'bar' || d.kind === 'barResize') {
		view.elementOf(d.node.uid)?.classList.remove('dragging')
		afterDrag()
		return
	}

	if (d.kind === 'move') {
		view.setGuides([])
		wasSnapped = false
		view.elementOf(d.node.uid)?.classList.remove('dragging')
		afterDrag()
		return
	}

	if (d.kind === 'pan') {
		canvas.classList.remove('panning')
		// Палец ёрзает даже при простом тапе, поэтому «не двигался» у него
		// шире, чем у мыши: иначе тап по фону переставал бы снимать выделение.
		if (d.moved < (e.pointerType === 'touch' ? 10 : 4)) {
			select(null)
			selectEdge(null)
		}
		return
	}

	view.setPreview(null, null)
	if (d.over) view.elementOf(d.over)?.classList.remove('droptarget')

	const b = blockOf(d.from)
	if (!b || b.kind !== 'flow') return

	const target = d.over ? nodeById(d.over) : null
	if (target) {
		mutate(() => connect(b, d.from, target))
		select(target)
		return
	}

	// Бросили в пустоту — там и создаём новый шаг.
	const p = view.screenToWorld(e.clientX, e.clientY)
	let created: Node | null = null
	mutate(() => {
		const n = addFlowNode(b, 'Шаг', 'rect')
		n.ax = d.from.ax + d.from.aw / 2
		n.ay = d.from.ay + d.from.ah / 2
		n.x = p.x
		n.y = p.y
		connect(b, d.from, n)
		created = n
	})
	if (created) {
		select(created)
		requestAnimationFrame(() => startEdit(created!, true))
	}
}
/**
 * Бросить начатый жест и вернуть всё как было.
 *
 * Перенос, растяжка полосы и перестановка меняют модель прямо по ходу, но
 * каждый из них в начале кладёт снимок в историю — поэтому «как было» это
 * обычная отмена. Остальным жестам достаточно убрать за собой подсказки.
 */
function cancelDrag(): boolean {
	if (!drag) return false
	const d = drag
	drag = null
	canvas.classList.remove('dragging-node', 'panning')
	view.setGuides([])
	view.setGhost(null)
	view.setDropLine(null)
	view.setCellBox(null)
	view.setPreview(null, null)
	view.setMarquee(null)
	if (d.kind === 'msg') view.markEdgeDragging(d.edge.uid, false)
	if ('node' in d) view.elementOf(d.node.uid)?.classList.remove('dragging')
	if (d.kind === 'reorder' && d.drop) showDrop(null, d.drop)
	if (d.kind === 'move' || d.kind === 'bar' || d.kind === 'barResize') undo()
	if (d.kind === 'marquee') selectMany(d.add)
	return true
}

canvas.addEventListener('pointerup', endDrag)
canvas.addEventListener('pointercancel', endDrag)

// Внутренние ссылки в тексте узла: по ним едем сами, а не отдаём браузеру.
canvas.addEventListener('click', (e) => {
	const t = e.target as HTMLElement
	// «Показать целиком» у обрезанного стикера: тело уходит в то же окно,
	// что и заметка блока. Прокрутки внутри листа нет и не будет — холст
	// сам прокручивается колесом, и вложенная прокрутка на нём ловушка.
	const more = t.closest('.mm-more') as HTMLElement | null
	if (more) {
		e.preventDefault()
		const host_ = more.closest('.mm-node') as HTMLElement | null
		const n = host_?.dataset.id ? nodeById(host_.dataset.id) : null
		if (n) {
			hideNote()
			showPopover(renderBlocks(n.text), more)
		}
		return
	}
	const doc_ = t.closest('a.mm-doc') as HTMLElement | null
	if (doc_) {
		e.preventDefault()
		openDocNamed(doc_.dataset.doc ?? '')
		return
	}
	const a = t.closest('a.mm-jump') as HTMLAnchorElement | null
	if (!a) return
	e.preventDefault()
	jumpTo(a.getAttribute('href') ?? '')
})

canvas.addEventListener(
	'wheel',
	(e) => {
		e.preventDefault()
		// Какое из двух движений это было, решает `wheelStep` — там же единицы,
		// предел шага и защита от нечисла.
		const step = wheelStep(e)
		if (step.zoom !== 0) view.zoomAt(e.clientX, e.clientY, Math.exp(step.zoom))
		else view.panBy(step.dx, step.dy)
	},
	{ passive: false }
)

canvas.addEventListener('dblclick', (e) => {
	// Браузер может синтезировать двойной клик из двойного тапа, который мы
	// только что разобрали сами; второй раз входить в правку незачем.
	if (Date.now() - tapEditAt < 700) return
	const t = e.target as HTMLElement
	// Двойной клик по точке изгиба её убирает. Серединная точка так не
	// убирается: её ещё нет.
	if (t.classList.contains('mm-bend') && t.dataset.mid !== '1' && selectedEdge) {
		dropBend(selectedEdge, Number(t.dataset.i))
		return
	}
	const label = t.closest('.mm-label') as HTMLElement | null
	if (label?.dataset.edge) {
		const edge = edgeById(label.dataset.edge)
		if (edge) {
			selectEdge(edge)
			startEdgeEdit(edge)
		}
		return
	}
	const nodeEl = t.closest('.mm-node') as HTMLElement | null
	if (nodeEl) {
		const n = nodeById(nodeEl.dataset.id!)
		if (n) {
			select(n)
			startEdit(n, true)
		}
	}
})

/**
 * Вписать выделенное, а без выделения — схему под серединой экрана. Без этого
 * «по размеру» на документе из пяти схем отъезжает так, что читать нечего.
 */
/**
 * Шаг стрелкой по схеме. В карте стрелки ходят по дереву, и это правильно;
 * в схеме дерева нет, поэтому идём к ближайшему узлу в сторону стрелки —
 * так же, как это делает глаз.
 */
function stepTo(dir: Dir) {
	const b = selected ? blockOf(selected) : null
	if (!b || !selected) return
	const others = b.nodes.filter((n) => n !== selected && !n.dummy)
	const i = nearest(rectOf(selected), others.map(rectOf), dir)
	if (i >= 0) {
		select(others[i]!)
		view.reveal(rectOf(others[i]!))
	}
}

// ───────────────────────────── презентация ──────────────────────────────────

/*
 * Слайды у нас уже есть: это блоки документа. Поэтому показ не рисует ничего
 * нового — он прячет интерфейс, уводит камеру на границы блока и ходит по ним
 * стрелками. К модели добавляется ровно одно число, номер текущего блока,
 * и живёт оно только пока показывают: в файл показу писать нечего.
 */

/** Номер блока на экране; null — показа нет. */
let slide: number | null = null
/** Камера до показа: выйдя, человек должен увидеть документ там, где оставил. */
let camBefore: Camera | null = null

const slideAt = document.createElement('div')
slideAt.className = 'slide-at'
host.appendChild(slideAt)

function showSlide(i: number) {
	const n = doc.blocks.length
	if (!n) return
	slide = Math.max(0, Math.min(n - 1, i))
	// Поля шире обычных: на слайде схема не должна упираться в края экрана.
	view.zoomToFit(window.innerWidth <= 760 ? 24 : 96, doc.blocks[slide]!.bounds)
	slideAt.textContent = `${slide + 1} / ${n}`
}

function startPresent() {
	if (slide !== null || !doc.blocks.length) return
	camBefore = { ...view.cam }
	select(null)
	setPane(false)
	host.classList.add('presenting')
	// Полный экран может не дать браузер — показ от этого не ломается,
	// просто остаётся в окне.
	void document.documentElement.requestFullscreen?.().catch(() => {})
	showSlide(0)
}

function stopPresent() {
	if (slide === null) return
	slide = null
	host.classList.remove('presenting')
	if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
	if (camBefore) view.setCam(camBefore)
	camBefore = null
}

/*
 * Esc в полноэкранном режиме браузер забирает себе, поэтому выход ловится
 * здесь, а не клавишей: иначе человек вышел бы из полного экрана и остался
 * в показе без интерфейса.
 */
document.addEventListener('fullscreenchange', () => {
	if (!document.fullscreenElement && slide !== null) stopPresent()
})

function fitSelection() {
	const pad = window.innerWidth <= 760 ? 20 : 64
	const b = union(selection.map((n) => ({ x: n.x, y: n.y, w: n.w, h: n.h })))
	if (b) {
		view.zoomToFit(pad, b)
		return
	}
	const r = canvas.getBoundingClientRect()
	const c = view.screenToWorld(r.left + r.width / 2, r.top + r.height / 2)
	const block =
		doc.blocks.find((bl) => c.y >= bl.bounds.y && c.y <= bl.bounds.y + bl.bounds.h) ?? doc.blocks[0]
	if (block) view.zoomToFit(pad, block.bounds)
}

// ───────────────────────────── клавиатура ────────────────────────────────────

window.addEventListener('keydown', (e) => {
	// Пока курсор в редакторе markdown, холсту клавиши не достаются —
	// кроме двух общих, которые работают везде.
	if (e.target === ta) {
		const m = e.metaKey || e.ctrlKey
		if (m && e.key === '\\') {
			e.preventDefault()
			setPane(false)
		} else if (m && e.key.toLowerCase() === 's') {
			e.preventDefault()
			void save()
		}
		return
	}

	if (editing) {
		if (e.key === 'Enter' && !e.shiftKey) {
			e.preventDefault()
			const n = editing.node
			endEdit(true)
			if (n) select(n)
		} else if (e.key === 'Escape') {
			e.preventDefault()
			endEdit(false)
		}
		return
	}

	// Пока показывают, клавиатура принадлежит показу целиком: стрелки водят
	// по блокам, а не по дереву, и ничего другого в этом режиме не делают.
	if (slide !== null) {
		e.preventDefault()
		const k = e.key
		if (k === 'Escape') stopPresent()
		else if (k === 'ArrowRight' || k === 'ArrowDown' || k === ' ' || k === 'PageDown') showSlide(slide + 1)
		else if (k === 'ArrowLeft' || k === 'ArrowUp' || k === 'PageUp') showSlide(slide - 1)
		else if (k === 'Home') showSlide(0)
		else if (k === 'End') showSlide(doc.blocks.length - 1)
		return
	}

	if (e.key === 'Escape' && noteAt !== null) {
		e.preventDefault()
		hideNote()
		return
	}

	// Жест бросается первым делом: пока он идёт, остальные клавиши не к месту.
	if (e.key === 'Escape' && cancelDrag()) {
		e.preventDefault()
		return
	}

	/*
	 * Клавиша спрашивается у реестра: строка `keys` у команды и есть привязка,
	 * второго списка клавиш здесь нет. Берётся первая применимая — порядок
	 * регистрации разводит шесть разных «Tab», а `when` у каждого говорит,
	 * в каком блоке он свой.
	 *
	 * Неприменимую команду клавиша не будит и события не отнимает: ⌘D без
	 * выделения должен достаться браузеру, а не пропасть молча.
	 */
	const cmd = cmds.byKey(e)
	if (cmd) {
		e.preventDefault()
		cmd.run()
		return
	}

	if (selectedEdge) {
		// Удаление связи — общая команда «Удалить», она сработала выше.
		if (e.key === 'Tab') {
			e.preventDefault()
			addMessageAfter(selectedEdge)
		} else if (e.key === 'Enter') {
			e.preventDefault()
			startEdgeEdit(selectedEdge)
		}
		return
	}
	if (!selected) return

	const b = blockOf(selected)
	const isFlow = b?.kind === 'flow'

	// ⌥+стрелка — сдвиг на пиксель, ⌥⇧+стрелка — на шаг сетки. Стрелки без
	// модификатора заняты навигацией по дереву и останутся заняты: карта —
	// главный режим, и ходить по ней важнее. ⌘+стрелку не берём — её
	// перехватывают браузер и система.
	const nudge = NUDGE[e.key]
	if (isFlow && e.altKey && nudge) {
		e.preventDefault()
		const k = e.shiftKey ? GRID : 1
		nudgeSelection(nudge[0] * k, nudge[1] * k)
		return
	}

	// Дальше — только ходьба по схеме. Всё, что делает дело, зовётся
	// командой по своей клавише и до этого места не доходит.
	switch (e.key) {
		case 'ArrowLeft':
			e.preventDefault()
			if (isFlow) stepTo('l')
			else if (selected.parent) select(selected.parent)
			break
		case 'ArrowRight':
			e.preventDefault()
			if (isFlow) stepTo('r')
			else if (selected.children.length) {
				if (selected.collapsed) toggleCollapse(selected)
				select(selected.children[0]!)
			}
			break
		case 'ArrowUp':
		case 'ArrowDown': {
			e.preventDefault()
			if (isFlow) {
				stepTo(e.key === 'ArrowUp' ? 'u' : 'd')
				break
			}
			const p = selected.parent
			if (!p) break
			const i = p.children.indexOf(selected)
			const j = e.key === 'ArrowUp' ? i - 1 : i + 1
			if (j >= 0 && j < p.children.length) select(p.children[j]!)
			break
		}
	}
})

/*
 * ⌥ — модификатор точности: держат его, чтобы увидеть расстояния до соседей,
 * им же сдвигают стрелками и ставят узел мимо прилипания. Слушатели отдельные,
 * потому что это состояние клавиши, а не нажатие: важно и отпускание, и уход
 * фокуса из окна — иначе метки остались бы висеть.
 */
window.addEventListener('keydown', (e) => {
	if (e.key === 'Alt' && !busyTyping()) showMeasure()
})
const hideMeasure = () => {
	if (!drag) view.setGuides([])
}
window.addEventListener('keyup', (e) => {
	if (e.key === 'Alt') hideMeasure()
})
window.addEventListener('blur', hideMeasure)

// ───────────────────────────── поиск ─────────────────────────────────────────

/*
 * Документ на сотню узлов глазами уже не просматривают. Поиск ищет по тексту
 * узлов во всех схемах сразу, подсвечивает найденное и перелетает от совпадения
 * к совпадению — камера едет ровно настолько, чтобы узел оказался на экране.
 */

const find = document.createElement('div')
find.className = 'find'
find.innerHTML = `
  <input type="search" placeholder="Найти узел" spellcheck="false" />
  <span class="find-count"></span>
  <button data-f="prev" title="Предыдущее (⇧Enter)">↑</button>
  <button data-f="next" title="Следующее (Enter)">↓</button>
  <button data-f="close" title="Закрыть (Esc)">✕</button>`
host.appendChild(find)

const findInput = find.querySelector('input')!
const findCount = find.querySelector('.find-count')!
let hits: Node[] = []
let hitAt = 0

function runFind(q: string) {
	const needle = q.trim().toLowerCase()
	hits = needle
		? doc.blocks.flatMap((b) => b.nodes.filter((n) => !n.dummy && n.text.toLowerCase().includes(needle)))
		: []
	hitAt = 0
	view.setFound(hits.map((n) => n.uid))
	findCount.textContent = needle ? (hits.length ? `1 / ${hits.length}` : 'нет') : ''
	if (hits.length) goHit(0)
}

function goHit(i: number) {
	if (!hits.length) return
	hitAt = (i + hits.length) % hits.length
	const n = hits[hitAt]!
	findCount.textContent = `${hitAt + 1} / ${hits.length}`
	// Свёрнутая ветка прячет найденное; раскрываем путь до него.
	for (let p = n.parent; p; p = p.parent) p.collapsed = false
	view.relayout(true)
	select(n)
	view.reveal({ x: n.x, y: n.y, w: n.w, h: n.h }, 120)
}

function openFind(on: boolean) {
	find.classList.toggle('on', on)
	if (on) {
		findInput.focus()
		findInput.select()
		runFind(findInput.value)
	} else {
		view.setFound([])
		hits = []
		canvas.focus()
	}
}

findInput.addEventListener('input', () => runFind(findInput.value))
findInput.addEventListener('keydown', (e) => {
	if (e.key === 'Enter') {
		e.preventDefault()
		goHit(hitAt + (e.shiftKey ? -1 : 1))
	} else if (e.key === 'Escape') {
		e.preventDefault()
		openFind(false)
	}
	e.stopPropagation()
})
find.addEventListener('click', (e) => {
	const f = (e.target as HTMLElement).dataset.f
	if (f === 'next') goHit(hitAt + 1)
	else if (f === 'prev') goHit(hitAt - 1)
	else if (f === 'close') openFind(false)
})

// ───────────────────────────── буфер обмена ──────────────────────────────────

/*
 * Копирование и вставка идут через события буфера, а не через
 * `navigator.clipboard`: тот просит разрешение и работает не везде, а
 * события приходят от самого нажатия ⌘C и несут данные с собой.
 *
 * Пока правят текст, буфер не наш: внутри узла и в редакторе markdown
 * ⌘C должен копировать выделенные буквы, а не узел целиком.
 */

const busyTyping = () =>
	!!editing ||
	document.activeElement === ta ||
	document.activeElement === findInput ||
	document.activeElement === cmdkInput

/** Выделение как markdown — одинаково для ⌘C и для строки меню. */
function selectionMarkdown(): string {
	const b = selected ? blockOf(selected) : null
	return selection.length && b ? copyMarkdown(selection, b) : ''
}

function putToClipboard(e: ClipboardEvent): boolean {
	const md = selectionMarkdown()
	if (!md) return false
	e.clipboardData?.setData('text/plain', md)
	e.preventDefault()
	return true
}

/**
 * Копирование из меню. Через буфер напрямую, а не через событие `copy`:
 * нажатие на строку меню — такое же действие человека, и браузер его
 * пропускает. Обратного — чтения буфера из меню — браузер без разрешения
 * не даёт, поэтому «Вставить» в меню нет, а ⌘V работает как работал.
 */
function copySelection() {
	const md = selectionMarkdown()
	if (!md) return
	// Отказать браузер может и при живом нажатии: окно не в фокусе, страница
	// не по https, разрешение снято. Молча терять нажатие нельзя — тем более
	// что рабочий путь рядом и человек его знает.
	void navigator.clipboard
		?.writeText(md)
		.then(() => flash(`Скопировано: ${selection.length} узл.`))
		.catch(() => flash('Буфер недоступен — скопируйте через ⌘C'))
}

document.addEventListener('copy', (e) => {
	if (busyTyping()) return
	if (putToClipboard(e)) flash(`Скопировано: ${selection.length} узл.`)
})

document.addEventListener('cut', (e) => {
	if (busyTyping()) return
	if (putToClipboard(e)) deleteSelection()
})

document.addEventListener('paste', (e) => {
	if (busyTyping()) return
	const text = e.clipboardData?.getData('text/plain') ?? ''
	if (!text.trim()) return
	e.preventDefault()
	const b = selected ? blockOf(selected) : null
	let res: Pasted = { select: [], grew: false }
	mutate(() => {
		res = pasteMarkdown(doc, text, { block: b, node: selected })
	})
	if (res.grew) {
		// Новый блок дописан в конец документа — его ещё не видно.
		assignUids(doc.blocks)
		view.setDoc(doc, true)
	}
	if (res.select.length) {
		selectMany(res.select)
		const n = res.select[0]!
		view.reveal({ x: n.x, y: n.y, w: n.w, h: n.h })
	}
})

// ───────────────────────────── панель узла ───────────────────────────────────

const SHAPES: { id: NodeShape; title: string; svg: string }[] = [
	{ id: 'stadium', title: 'Начало / конец', svg: '<rect x="2" y="5" width="16" height="10" rx="5"/>' },
	{ id: 'rect', title: 'Процесс', svg: '<rect x="2" y="5" width="16" height="10" rx="1.5"/>' },
	{ id: 'round', title: 'Блок', svg: '<rect x="2" y="5" width="16" height="10" rx="3.5"/>' },
	{ id: 'diamond', title: 'Развилка', svg: '<path d="M10 3l8 7-8 7-8-7z"/>' },
	{ id: 'parallelogram', title: 'Ввод / вывод', svg: '<path d="M5 5h13l-3 10H2z"/>' },
	{ id: 'hexagon', title: 'Подготовка', svg: '<path d="M5 5h10l3 5-3 5H5l-3-5z"/>' },
	{ id: 'circle', title: 'Слияние', svg: '<circle cx="10" cy="10" r="6"/>' },
]

const DIRS: FlowDirection[] = ['TD', 'LR', 'BT', 'RL']

const ctx = document.createElement('div')
ctx.className = 'ctx'
host.appendChild(ctx)

/** Пальцем работают или мышью. Проверяем каждый раз: к планшету цепляют мышь. */
const coarse = () => matchMedia('(pointer: coarse)').matches

// ───────────────────────────── левый рельс ───────────────────────────────────

/*
 * Что можно положить на холст: сверху типы блоков, снизу элементы текущего.
 * Состав решает `rail.ts`, здесь — значки и отрисовка.
 *
 * Значки рисованные, а не из шрифта: кнопка типа должна показывать именно эту
 * диаграмму, а не «что-то прямоугольное». Узнаваемость тут и есть вся польза —
 * подписи в рельсе нет, только подсказка под курсором.
 */
const RAIL_ICON: Record<string, string> = {
	'new:map':
		'<circle cx="3.6" cy="10" r="2.1"/><path d="M5.7 10h3.1M8.8 10V5.6h2.6M8.8 10v4.4h2.6"/><rect x="11.4" y="3.2" width="5.4" height="4.8" rx="1.4"/><rect x="11.4" y="12" width="5.4" height="4.8" rx="1.4"/>',
	'new:flow':
		'<rect x="5" y="2.4" width="10" height="4.6" rx="1.3"/><path d="M10 7v4M8.6 9.9 10 11.3l1.4-1.4"/><rect x="5" y="12.4" width="10" height="4.6" rx="1.3"/>',
	'new:lanes':
		'<rect x="2" y="3.6" width="16" height="12.8" rx="1.6"/><path d="M10 3.6v12.8"/><rect x="4.2" y="8.4" width="3.6" height="3.2" rx="1"/><rect x="12.2" y="8.4" width="3.6" height="3.2" rx="1"/>',
	'new:kanban':
		'<rect x="2.2" y="3" width="4.4" height="14" rx="1.3"/><rect x="7.8" y="3" width="4.4" height="9.6" rx="1.3"/><rect x="13.4" y="3" width="4.4" height="5.6" rx="1.3"/>',
	'new:sequence':
		'<rect x="2.6" y="2.4" width="5.6" height="3.2" rx="1"/><rect x="11.8" y="2.4" width="5.6" height="3.2" rx="1"/><path d="M5.4 5.6v11.8M14.6 5.6v11.8"/><path d="M5.4 10.6h9.2M12.6 8.8l1.8 1.8-1.8 1.8"/>',
	'new:gantt':
		'<rect x="2" y="3.8" width="8.6" height="3.4" rx="1.1"/><rect x="5.6" y="8.3" width="9" height="3.4" rx="1.1"/><rect x="9" y="12.8" width="8" height="3.4" rx="1.1"/>',
	'new:code':
		'<rect x="2" y="3.5" width="16" height="13" rx="1.4"/><path d="M7.6 8 5.4 10l2.2 2M12.4 8l2.2 2-2.2 2"/>',
	'new:table':
		'<rect x="2" y="3.5" width="16" height="13" rx="1.4"/><path d="M2 8h16M8 3.5v13M13 3.5v13"/>',
	'new:sticky': '<path d="M3 3.4h14v8.6l-4.6 4.6H3z"/><path d="M17 12h-4.6v4.6"/>',
	'new:journey':
		'<path d="M2.6 13.6 7 8.2l4.4 4L17.4 5.2"/><circle cx="2.6" cy="13.6" r="1.4"/><circle cx="7" cy="8.2" r="1.4"/><circle cx="11.4" cy="12.2" r="1.4"/><circle cx="17.4" cy="5.2" r="1.4"/>',
	// Элементы: где стоит плюс относительно узла, туда элемент и встанет.
	'add-child': '<rect x="1.4" y="7" width="6.4" height="6" rx="1.6"/><path d="M14.6 6.6v6.8M11.2 10h6.8"/>',
	'add-sibling': '<rect x="7" y="1.4" width="6" height="6.4" rx="1.6"/><path d="M10 11.2v6.8M6.6 14.6h6.8"/>',
	'add-parent': '<rect x="7" y="12.2" width="6" height="6.4" rx="1.6"/><path d="M10 2v6.8M6.6 5.4h6.8"/>',
	'add-more': '<rect x="6.4" y="6.4" width="7.2" height="7.2" rx="1.8"/><circle cx="10" cy="2.6" r="1.3"/><circle cx="10" cy="17.4" r="1.3"/><circle cx="2.6" cy="10" r="1.3"/>',
	'flow-next': '<rect x="5.6" y="1.6" width="8.8" height="5.4" rx="1.3"/><path d="M10 10v8M6 14h8"/>',
	'flow-branch': '<path d="M10 2.6v5.6M10 8.2 5.4 12.8v4.6M10 8.2l4.6 4.6v4.6"/>',
	'board-card': '<rect x="1.8" y="4.6" width="8.4" height="10.8" rx="1.6"/><path d="M15 6.6v6.8M11.6 10h6.8"/>',
	'gantt-task': '<rect x="1.6" y="7.2" width="8.6" height="5.6" rx="1.4"/><path d="M15 6.6v6.8M11.6 10h6.8"/>',
	'seq-actor':
		'<rect x="2.6" y="2.6" width="6.8" height="3.6" rx="1.1"/><path d="M6 6.2v11"/><path d="M15 6.6v6.8M11.6 10h6.8"/>',
}

const rail = document.createElement('div')
rail.className = 'rail'
host.appendChild(rail)

rail.addEventListener('click', (e) => {
	const id = (e.target as HTMLElement).closest('button')?.dataset.cmd
	if (!id) return
	cmds.run(id)
	syncBar()
})

/**
 * Состав рельса зависит только от рода блока и от того, есть ли у узла
 * родитель. Этим ключом перерисовка и отсекается: `refreshCtx` зовут на каждом
 * кадре камеры, а рельсу там делать нечего.
 */
let railKey = '\u0000'

function paintRail(force = false) {
	const b = selected ? blockOf(selected) : null
	const sel: RailSel | null = b ? { kind: b.kind, board: b.board, hasParent: !!selected!.parent } : null
	const key = sel ? `${sel.kind}/${sel.board ?? ''}/${sel.hasParent}` : ''
	if (key === railKey && !force) return
	railKey = key
	rail.innerHTML = railSlots(sel)
		.map((id) => {
			if (id === '|') return '<span class="sep"></span>'
			const c = cmds.get(id)
			// На первой отрисовке реестра ещё нет: он собирается ниже по файлу.
			// Пустая кнопка там не нужна, а полную картинку даст `paintRail`
			// сразу после сборки реестра.
			if (!c) return ''
			const tip = [c.title, c.keys].filter(Boolean).join(' ')
			return `<button data-cmd="${c.id}" title="${escapeHtml(tip)}"><svg viewBox="0 0 20 20">${RAIL_ICON[c.id] ?? ''}</svg></button>`
		})
		.join('')
}

ctx.addEventListener('pointerdown', (e) => e.stopPropagation())
ctx.addEventListener('click', (e) => {
	const btn = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null
	if (!btn) return
	const { shape, dir, act, mark, tag, score, arrange } = btn.dataset
	// Свёртка не делает дело, а раскрывает меню — и только она знает, какое.
	if (btn.dataset.fold && selected) {
		const b = blockOf(selected)
		if (b) openFold(btn.dataset.fold, btn, selected, b)
		return
	}
	if (arrange) {
		arrangeSelection(arrange as AlignEdge | 'dx' | 'dy')
		return
	}
	const color = btn.getAttribute('data-color')
	if (tag && selected) {
		const n = selected
		mutate(() => {
			const list = n.ganttTags ?? []
			n.ganttTags = list.includes(tag) ? list.filter((t) => t !== tag) : [...list, tag]
			// Цвет полосы следует из отметки, поэтому пересчитываем его здесь.
			const t = n.ganttTags
			if (t.includes('crit')) n.color = 'clay'
			else if (t.includes('active')) n.color = 'blue'
			else if (t.includes('done')) n.color = 'steel'
			else delete n.color
		})
		select(n)
	} else if (score && selected) {
		const n = selected
		mutate(() => {
			n.score = Number(score)
		})
		select(n)
	} else if (color !== null && selected) setColor(color || null)
	else if (mark && selected) toggleMark(mark)
	else if (shape && selected) setShape(shape as NodeShape)
	else if (dir && selected) {
		const b = blockOf(selected)
		if (b) setDirection(b, dir as FlowDirection)
	} else if ((act === 'wider' || act === 'narrower') && selected) {
		stickyResize(blockOf(selected), act === 'wider' ? 1 : -1)
	} else if (act?.startsWith('size') && selected) {
		// `size` без знака — «Авто»: подбор вместо записанного кегля.
		stickyFont(blockOf(selected), selected, act === 'size' ? null : act === 'size+' ? 1 : -1)
	} else if (act === 'del') deleteSelection()
	else if (act === 'add' && selected) addElement(selected)
	else if (act === 'edit' && selected) startEdit(selected, true)
	else if (act === 'check' && selected) toggleCheck(selected)
	else if (act === 'link' && selected) askLink(selected)
	else if (act === 'fold' && selected) toggleCollapse(selected)
	else if (act === 'dup' && selected) duplicate(selected)
	else if (act === 'auto' && selected) {
		const b = blockOf(selected)
		if (b) relayoutBlock(b)
	} else if ((act === 'dash' || act === 'thick' || act === 'arrow') && selectedEdge) {
		const edge = selectedEdge
		const want = act === 'dash' ? 'dashed' : 'thick'
		mutate(() => {
			if (act === 'arrow') edge.arrow = !edge.arrow
			else edge.style = edge.style === want ? 'solid' : (want as EdgeStyle)
		})
		selectEdge(edge)
	} else if (act === 'label' && selectedEdge) startEdgeEdit(selectedEdge)
})

// ───────────────────────────── слоты панели узла ─────────────────────────────

/*
 * Панель рисуется по составу, который отдал `panelSlots`. Здесь — только как
 * выглядит каждый слот и что лежит в его свёртке; что кому показывать, решено
 * в `panel.ts` и проверено числами.
 */

const ICON = {
	add: '<svg viewBox="0 0 20 20"><path d="M10 4v12M4 10h12"/></svg>',
	edit: '<svg viewBox="0 0 20 20"><path d="M4 16v-3l9-9 3 3-9 9H4zM12 5l3 3"/></svg>',
	dup: '<svg viewBox="0 0 20 20"><rect x="3" y="3" width="10" height="10" rx="2"/><rect x="7" y="7" width="10" height="10" rx="2"/></svg>',
	del: '<svg viewBox="0 0 20 20"><path d="M4 6h12M8 6V4h4v2M7 6l1 10h4l1-10"/></svg>',
	check: '<svg viewBox="0 0 20 20"><rect x="3" y="3" width="14" height="14" rx="3"/><path d="M6.5 10l2.5 2.5 5-5"/></svg>',
	link: '<svg viewBox="0 0 20 20"><path d="M8 12a3 3 0 0 0 4 0l3-3a3 3 0 0 0-4-4l-1 1M12 8a3 3 0 0 0-4 0l-3 3a3 3 0 0 0 4 4l1-1"/></svg>',
	align: '<svg viewBox="0 0 20 20"><path d="M3 3v14"/><rect x="6" y="4.5" width="11" height="4.2" rx="1"/><rect x="6" y="11.3" width="7" height="4.2" rx="1"/></svg>',
}

const ARRANGE: [string, string, string][] = [
	['l', 'По левому краю', '<path d="M3 3v14"/><rect x="6" y="4.5" width="11" height="4.2" rx="1"/><rect x="6" y="11.3" width="7" height="4.2" rx="1"/>'],
	['cx', 'По центру', '<path d="M10 2v16"/><rect x="4.5" y="4.5" width="11" height="4.2" rx="1"/><rect x="6.5" y="11.3" width="7" height="4.2" rx="1"/>'],
	['r', 'По правому краю', '<path d="M17 3v14"/><rect x="3" y="4.5" width="11" height="4.2" rx="1"/><rect x="7" y="11.3" width="7" height="4.2" rx="1"/>'],
	['t', 'По верху', '<path d="M3 3h14"/><rect x="4.5" y="6" width="4.2" height="11" rx="1"/><rect x="11.3" y="6" width="4.2" height="7" rx="1"/>'],
	['cy', 'По середине', '<path d="M2 10h16"/><rect x="4.5" y="4.5" width="4.2" height="11" rx="1"/><rect x="11.3" y="6.5" width="4.2" height="7" rx="1"/>'],
	['b', 'По низу', '<path d="M3 17h14"/><rect x="4.5" y="3" width="4.2" height="11" rx="1"/><rect x="11.3" y="7" width="4.2" height="7" rx="1"/>'],
]
const SPREAD: [string, string, string][] = [
	['dx', 'Равные зазоры по горизонтали', '<rect x="2.5" y="5" width="3.6" height="10" rx="1"/><rect x="8.2" y="5" width="3.6" height="10" rx="1"/><rect x="13.9" y="5" width="3.6" height="10" rx="1"/>'],
	['dy', 'Равные зазоры по вертикали', '<rect x="5" y="2.5" width="10" height="3.6" rx="1"/><rect x="5" y="8.2" width="10" height="3.6" rx="1"/><rect x="5" y="13.9" width="10" height="3.6" rx="1"/>'],
]
const GANTT_TAGS: Record<string, string> = {
	done: 'Сделано',
	active: 'В работе',
	crit: 'Критично',
	milestone: 'Веха',
}

const svg = (body: string) => `<svg viewBox="0 0 20 20">${body}</svg>`
const btn = (attr: string, title: string, body: string, on = false, cls = '') =>
	`<button ${attr} class="${[on ? 'on' : '', cls].filter(Boolean).join(' ')}" title="${escapeHtml(title)}">${body}</button>`
/** Кнопка-свёртка: раскрывается в меню, поэтому у неё своё имя, а не действие. */
const fold = (id: string, title: string, body: string) => btn(`data-fold="${id}"`, title, body)

function slotHtml(id: string, n: Node, b: Block, isFlow: boolean): string {
	if (id === '|') return '<span class="sep"></span>'
	const has = (m: string) => n.text.trim().startsWith(m) && n.text.trim().endsWith(m)

	if (id.startsWith('tag:')) {
		const t = id.slice(4)
		return btn(`data-tag="${t}"`, GANTT_TAGS[t]!, t, !!n.ganttTags?.includes(t), 'wide')
	}
	if (id.startsWith('score:')) {
		const v = Number(id.slice(6))
		return btn(`data-score="${v}"`, `Настроение ${v}`, String(v), n.score === v)
	}
	if (id.startsWith('fold:')) {
		const k = id.slice(5)
		if (k === 'text') return fold(k, 'Ещё начертания', '⋮')
		if (k === 'shape') {
			const cur = SHAPES.find((s) => s.id === n.shape) ?? SHAPES[1]!
			// Кнопка показывает нынешнюю форму: слот помнит выбранное, и не надо
			// открывать меню, чтобы вспомнить, что сейчас стоит.
			return fold(k, `Форма: ${cur.title}`, svg(cur.svg))
		}
		if (k === 'color') {
			// У стикера цвет — свойство листа, а не узла в нём: лист один,
			// и красить внутри него нечего.
			if (b.kind === 'sticky') {
				const st = stickySwatch(b.color)
				return `<button data-fold="color" class="swatch" style="--sw-fill:${st.fill};--sw-stroke:${st.stroke}" title="Цвет бумаги"></button>`
			}
			const sw = n.color ? PALETTE[n.color] : null
			const style = sw ? ` style="--sw-fill:${sw.fill};--sw-stroke:${sw.stroke}"` : ''
			return `<button data-fold="color" class="swatch${n.color ? '' : ' none'}"${style} title="Цвет"></button>`
		}
		if (k === 'arrange') return fold(k, 'Выровнять и разложить', ICON.align)
		return fold(k, 'Ещё', '…')
	}

	switch (id) {
		case 'bold':
			return btn('data-mark="**"', 'Жирный', '<b>B</b>', has('**'))
		case 'italic':
			return btn('data-mark="*"', 'Курсив', '<i>I</i>', has('*') && !has('**'))
		case 'check':
			return btn('data-act="check"', 'Пункт списка задач', ICON.check, n.checked !== undefined)
		case 'link':
			return btn('data-act="link"', 'Ссылка', ICON.link, !!stripLink(n.text))
		case 'edit':
			return btn('data-act="edit"', 'Править текст', ICON.edit)
		case 'add':
			return btn('data-act="add"', isFlow ? 'Следующий шаг (Tab)' : 'Дочерний узел (Tab)', ICON.add)
		case 'dup':
			// Дубликат попал на панель только у листка, и значок для него был
			// нарисован давно — он жил в меню «…». Слот без своего `case`
			// рисуется пустым местом: панель молча теряет кнопку, и это
			// видно только на холсте, не в тесте состава.
			return btn('data-act="dup"', 'Дублировать (⌘D)', ICON.dup)
		case 'size-':
			return btn('data-act="size-"', 'Кегль мельче', 'A−', false, 'wide')
		case 'size':
			// Кнопка показывает нынешний кегль, а нажатие возвращает подбор:
			// «Авто» — это и состояние, и действие, как у них на панели.
			return b.size
				? btn('data-act="size"', `Кегль ${b.size} — вернуть подбор`, String(b.size), false, 'wide')
				: btn('data-act="size"', 'Кегль подбирается сам', 'Авто', false, 'wide')
		case 'size+':
			return btn('data-act="size+"', 'Кегль крупнее', 'A+', false, 'wide')
		case 'narrower':
			return btn('data-act="narrower"', 'Уже', '◂▸', false, 'wide')
		case 'wider':
			return btn('data-act="wider"', 'Шире', '◂  ▸', false, 'wide')
		case 'del':
			return btn('data-act="del"', 'Удалить (⌫)', ICON.del, false, 'danger')
	}
	return ''
}

/** Что раскрывается из свёртки панели. */
function openFold(kind: string, anchor: Element, n: Node, b: Block) {
	const items: MenuItem[] = []
	if (kind === 'text') {
		// Пальцу начертание целиком сюда и уезжает, мыши — только редкое.
		if (coarse()) {
			items.push({ kind: 'cmd', id: 'mark:**', title: 'Жирный', hint: '**' })
			items.push({ kind: 'cmd', id: 'mark:*', title: 'Курсив', hint: '*' })
		}
		items.push({ kind: 'cmd', id: 'mark:`', title: 'Код', hint: '`' })
		items.push({ kind: 'cmd', id: 'mark:~~', title: 'Зачёркнутый', hint: '~~' })
	} else if (kind === 'shape') {
		items.push({
			kind: 'grid',
			id: 'shape',
			cols: 7,
			options: SHAPES.map((sh, i) => ({
				value: sh.id,
				title: `${sh.title} (${i + 1})`,
				icon: svg(sh.svg),
				on: n.shape === sh.id,
			})),
		})
	} else if (kind === 'color' && b.kind === 'sticky') {
		items.push({
			kind: 'grid',
			id: 'sticky-color',
			cols: 5,
			options: PALETTE_NAMES.map((c) => {
				const st = stickySwatch(c)
				return {
					value: c,
					title: c,
					cls: 'sw',
					style: `--sw-fill:${st.fill};--sw-stroke:${st.stroke}`,
					on: (b.color || STICKY_DEFAULT) === c,
				}
			}),
		})
	} else if (kind === 'color') {
		items.push({
			kind: 'grid',
			id: 'color',
			cols: 6,
			options: [
				{ value: '', title: 'Без цвета', cls: 'sw none', on: !n.color },
				...PALETTE_NAMES.map((c) => ({
					value: c,
					title: c,
					cls: 'sw',
					style: `--sw-fill:${PALETTE[c]!.fill};--sw-stroke:${PALETTE[c]!.stroke}`,
					on: n.color === c,
				})),
			],
		})
		// В карте цвет — это цвет ВЕТКИ: он наследуется поддеревом, и рядом
		// с ним место второму свойству ветки — начертанию линии к родителю.
		// Схеме этого ряда не нужно: там стиль связи живёт в панели самой связи.
		if (b.kind === 'mindmap' && n.parent) {
			items.push({
				kind: 'pick',
				id: 'wire',
				title: 'Линия',
				value: b.edges.find((e) => e.to === n)?.style ?? 'solid',
				options: [
					{ value: 'solid', title: 'сплошная' },
					{ value: 'dashed', title: 'пунктир' },
					{ value: 'thick', title: 'толстая' },
				],
			})
		}
	} else if (kind === 'arrange') {
		const group = selection.filter((m) => blockOf(m) === b && !m.dummy)
		items.push({
			kind: 'grid',
			id: 'arrange',
			cols: 6,
			options: ARRANGE.map(([v, title, body]) => ({ value: v, title, icon: svg(body) })),
		})
		// Раскладка равными зазорами требует троих: двоим нечего раздвигать.
		if (group.length >= 3) {
			items.push({ kind: 'head', title: 'Равные зазоры' })
			items.push({
				kind: 'grid',
				id: 'arrange',
				cols: 2,
				options: SPREAD.map(([v, title, body]) => ({ value: v, title, icon: svg(body) })),
			})
		}
	} else {
		items.push(...nodeMenu(false, n, b))
	}
	openMenu(anchor, items, (p) => onFoldPick(p, n, b))
}

function onFoldPick(p: MenuPick, n: Node, b: Block) {
	if (p.id.startsWith('mark:')) toggleMark(p.id.slice(5))
	else if (p.id === 'shape') setShape(p.value as NodeShape)
	else if (p.id === 'color') setColor(p.value || null)
	else if (p.id === 'sticky-color') mutate(() => (b.color = p.value))
	else if (p.id === 'arrange') arrangeSelection(p.value as AlignEdge | 'dx' | 'dy')
	else if (p.id === 'dir') setDirection(b, p.value as FlowDirection)
	else if (p.id === 'wire') setBranchWire(b, n, p.value as EdgeStyle)
	else if (p.id === 'edit') startEdit(n, true)
	else if (p.id === 'fold') toggleCollapse(n)
	else if (p.id === 'dup') duplicate(n)
	else if (p.id === 'copy') copySelection()
	else if (p.id === 'del') deleteSelection()
}

function refreshCtx() {
	paintRail()
	if (selectedEdge) {
		const g = view.edgeMidScreen(selectedEdge.uid)
		if (!g) {
			ctx.classList.remove('on')
			return
		}
		const seq = blockOfEdge(selectedEdge)?.kind === 'sequence'
		const st = selectedEdge.style
		ctx.innerHTML = `
			<button data-act="label" class="wide">Подпись</button>
			<span class="sep"></span>
			<button data-act="dash" class="wide ${st === 'dashed' ? 'on' : ''}" title="${seq ? 'Ответ пунктиром' : 'Пунктиром'}">- -</button>
			${seq ? '' : `<button data-act="thick" class="wide ${st === 'thick' ? 'on' : ''}" title="Толстая">━</button>`}
			${seq ? '' : `<button data-act="arrow" class="wide ${selectedEdge.arrow ? 'on' : ''}" title="Со стрелкой">→</button>`}
			<span class="sep"></span>
			<button data-act="del" class="danger" title="Удалить связь">
				<svg viewBox="0 0 20 20"><path d="M4 6h12M8 6V4h4v2M7 6l1 10h4l1-10"/></svg>
			</button>`
		place(g.x, g.y)
		return
	}

	const b = selected ? blockOf(selected) : null
	if (!selected || !b) {
		ctx.classList.remove('on')
		return
	}
	const n = selected
	const isFlow = b.kind === 'flow'
	const group = selection.filter((m) => blockOf(m) === b && !m.dummy)
	const sel: Sel = {
		kind: b.kind === 'mindmap' ? 'mindmap' : b.kind,
		board: b.board,
		count: group.length,
		manual: !!b.manual,
		coarse: coarse(),
	}

	ctx.innerHTML = panelSlots(sel)
		.map((id) => slotHtml(id, n, b, isFlow))
		.join('')

	// При группе панель встаёт над всем выделением, а не над последним узлом:
	// иначе она прыгает в сторону от того, что человек видит выбранным.
	let left = Infinity
	let right = -Infinity
	let top = Infinity
	for (const m of selection) {
		left = Math.min(left, m.ax)
		right = Math.max(right, m.ax + m.aw)
		top = Math.min(top, m.ay)
	}
	const p = view.worldToScreen((left + right) / 2, top)
	place(p.x, p.y)
}

/**
 * Адрес спрашивается прямо в панели, а не через prompt: окно браузера
 * перехватывает фокус и рвёт выделение, после чего узел приходится искать
 * заново.
 */
function askLink(n: Node) {
	const cur = stripLink(n.text)
	if (cur) {
		// Повторное нажатие снимает ссылку, оставляя текст.
		mutate(() => {
			n.text = cur.text
		})
		select(n)
		return
	}
	const p = view.nodeTopScreen(n)
	// Список соседних документов нужен до разметки: кнопка, которая умеет
	// только ответить «выбирать нечего», — это та же серая кнопка, которой нет
	// в рельсе. Нечего выбирать — нет и кнопки, остаётся поле.
	const others = store.lib.docs.filter((d) => d.id !== store.lib.current)
	// Поле текстовое, а не `url`: адресом тут бывает и соседний документ
	// (`Разбор.md`), а он никакому url не соответствует.
	//
	// Кнопка названа местом, откуда берёт: «Документ ▾» рядом с полем читался
	// переключателем рода ссылки — будто выбираешь между адресом и документом,
	// а набранное в поле пропадёт. «Из библиотеки» обещает ровно то, что делает:
	// показывает список и вставляет оттуда имя.
	ctx.innerHTML =
		'<input class="ctx-input" type="text" placeholder="https://… или Документ.md" spellcheck="false">' +
		(others.length
			? '<button data-act="link-doc" class="wide" title="Имя соседнего документа — из списка">Из библиотеки ▾</button>'
			: '') +
		'<button data-act="link-ok" class="wide">ОК</button>'
	if (p) place(p.x, p.y)
	const input = ctx.querySelector('input')!
	input.focus()
	const commit = () => {
		// Пробелы — в `%20`: с ними внутри круглых скобок ссылка перестаёт быть
		// ссылкой и у нас, и в любой читалке, а имена документов с пробелом —
		// обычное дело. Поле при этом показывает имя как есть, человеку
		// читать `%20` незачем.
		const href = input.value.trim().replace(/ /g, '%20')
		if (href) {
			mutate(() => {
				n.text = `[${n.text}](${href})`
			})
		}
		select(n)
	}
	input.addEventListener('keydown', (e) => {
		e.stopPropagation()
		if (e.key === 'Enter') commit()
		else if (e.key === 'Escape') select(n)
	})
	ctx.querySelector('[data-act="link-ok"]')!.addEventListener('click', commit)
	// Имя соседнего документа набирать руками незачем: библиотека знает их все.
	// В подсказке строки — то, что уйдёт в файл: по ней сразу видно, что выбор
	// даёт имя файла, а не какой-то внутренний «документ».
	const pickDoc = ctx.querySelector('[data-act="link-doc"]') as HTMLElement | null
	pickDoc?.addEventListener('click', () => {
		openMenu(
			pickDoc,
			others.map((d) => ({ kind: 'cmd' as const, id: d.id, title: d.title, hint: `${d.title}.md` })),
			(hit) => {
				const d = store.lib.docs.find((x) => x.id === hit.id)
				if (!d) return
				// В файл идёт имя, а не идентификатор: по имени ссылку откроет
				// и чужая читалка, у которой нашей библиотеки нет.
				input.value = `${d.title}.md`
				commit()
			}
		)
	})
}

// ───────────────────────────── меню схемы ────────────────────────────────────

/*
 * Свойства схемы целиком — направление потока, раскладка, имя, удаление —
 * живут у её заголовка. Раньше они висели в панели узла только потому, что
 * другого места не было: панель узла про узел, а это про блок.
 */
view.onBlockMenu = (i, el) => {
	const b = doc.blocks[i]
	if (!b) return
	const items: MenuItem[] = [{ kind: 'cmd', id: 'rename', title: 'Переименовать' }]
	if (b.kind === 'flow') {
		items.push({
			kind: 'pick',
			id: 'layout',
			title: 'Раскладка',
			value: b.manual ? 'manual' : 'auto',
			options: [
				{ value: 'auto', title: 'авто' },
				{ value: 'manual', title: 'руками' },
			],
		})
		items.push({
			kind: 'pick',
			id: 'dir',
			title: 'Направление',
			value: b.dir,
			options: DIRS.map((d) => ({ value: d, title: d })),
		})
	}
	if (b.kind === 'flow' && b.manual) {
		items.push({ kind: 'cmd', id: 'compact', title: 'Убрать пустоты' })
	}
	if (b.kind === 'mindmap') {
		items.push({ kind: 'cmd', id: 'fold-all', title: 'Свернуть все ветки' })
		items.push({ kind: 'cmd', id: 'unfold-all', title: 'Развернуть все ветки' })
	}
	items.push({ kind: 'rule' })
	items.push({
		kind: 'cmd',
		id: 'del',
		title: 'Удалить схему',
		danger: true,
		confirm: 'Удалить насовсем',
	})
	openMenu(el, items, (p) => {
		if (p.id === 'rename') renameBlockAt(el, b)
		else if (p.id === 'dir') setDirection(b, p.value as FlowDirection)
		else if (p.id === 'layout') {
			if (p.value === 'auto') relayoutBlock(b)
			else if (!b.manual) mutate(() => toManual(b))
		} else if (p.id === 'compact') compactBlock(b)
		else if (p.id === 'fold-all' || p.id === 'unfold-all') {
			// Команда берёт блок от выделения — выделим его первый живой узел.
			const first = b.nodes.find((n) => !n.dummy)
			if (first) select(first)
			foldAll(p.id === 'fold-all')
		} else if (p.id === 'del') dropBlocks([b])
	})
}

// ───────────────────────────── заметка блока ─────────────────────────────────

/*
 * Текст документа, не ставший ни схемой, ни узлом, раньше не доезжал до холста
 * вовсе: в файле он сохранялся, а увидеть его оттуда было нельзя. Теперь он
 * висит точкой у заголовка блока, рядом с которым написан, и открывается
 * щелчком. Формат при этом не тронут ни на символ — строки лежат там же,
 * где лежали, разбор только запомнил, чьи они.
 *
 * Идея из markmap, но привязка другая: у него карта одна и заметка садится
 * на ближайший узел, а у нас документ это блоки, и «абзац после списка»
 * относится к схеме целиком, а не к последнему её пункту.
 */

const noteBox = document.createElement('div')
noteBox.className = 'mm-note'
host.appendChild(noteBox)

/** Какой блок сейчас раскрыт; нужно, чтобы повторный щелчок гасил окно. */
let noteAt: number | null = null

/**
 * Заметка — кусок markdown, а не строка. Полного разбора здесь нет и не надо:
 * абзацы и блоки кода покрывают почти всё, что в заметках оказывается,
 * а таблица или цитата остаются строками со встроенной разметкой — читаемо.
 */
function noteHtml(src: string): string {
	const lines = src.split('\n')
	const out: string[] = []
	let i = 0
	while (i < lines.length) {
		if (/^```/.test(lines[i]!.trim())) {
			i++
			const body: string[] = []
			while (i < lines.length && !/^```/.test(lines[i]!.trim())) body.push(lines[i++]!)
			if (i < lines.length) i++
			out.push(`<pre>${escapeHtml(body.join('\n'))}</pre>`)
			continue
		}
		const para: string[] = []
		while (i < lines.length && lines[i]!.trim() && !/^```/.test(lines[i]!.trim())) para.push(lines[i++]!)
		while (i < lines.length && !lines[i]!.trim()) i++
		if (para.length) out.push(`<p>${para.map((l) => renderInline(l)).join('<br>')}</p>`)
	}
	return out.join('')
}

function hideNote() {
	noteAt = null
	noteBox.classList.remove('on')
	noteBox.textContent = ''
}

function showNote(i: number, anchor: HTMLElement) {
	if (noteAt === i) {
		hideNote()
		return
	}
	const note = doc.blocks[i]?.note
	if (!note) return
	noteAt = i
	showPopover(noteHtml(note), anchor)
}

/**
 * Окно у кнопки. Заметка блока и обрезанное тело стикера показываются одним
 * и тем же окном: вопрос у человека один — «покажи, что не влезло».
 */
function showPopover(html: string, anchor: HTMLElement) {
	noteBox.innerHTML = html
	noteBox.classList.add('on')
	// Место считает тот же `place`, что и у меню: окно у нижней кнопки
	// не должно уезжать за экран, и решать это дважды незачем.
	const r = anchor.getBoundingClientRect()
	const m = noteBox.getBoundingClientRect()
	const p = placeBox(
		{ x: r.x, y: r.y, w: r.width, h: r.height },
		{ w: m.width, h: m.height },
		{ w: window.innerWidth, h: window.innerHeight }
	)
	noteBox.style.left = `${p.x}px`
	noteBox.style.top = `${p.y}px`
}

view.onBlockNote = (i, el) => showNote(i, el)

// Нажатие мимо закрывает окно. Слушаем на перехвате: слой заголовков гасит
// всплытие, иначе щелчок по соседнему заголовку окна бы не закрыл.
document.addEventListener(
	'pointerdown',
	(e) => {
		const t = e.target as HTMLElement
		if (noteAt === null || noteBox.contains(t) || t.classList.contains('mm-note-dot')) return
		hideNote()
	},
	true
)

/**
 * Имя схемы правится на месте, как имя документа в библиотеке: окно браузера
 * перехватывает фокус и рвёт выделение, а `prompt` вдобавок нельзя отменить
 * на телефоне.
 */
function renameBlockAt(el: HTMLElement, b: Block) {
	const input = document.createElement('input')
	input.value = b.title
	input.spellcheck = false
	el.replaceChildren(input)
	input.focus()
	input.select()
	let closed = false
	const finish = (save: boolean) => {
		if (closed) return
		closed = true
		const next = input.value.trim()
		if (save && next && next !== b.title) mutate(() => setBlockTitle(doc, b, next))
		// Иначе подпись просто рисуется заново — поле было её временной заменой.
		else view.relayout(false, false)
	}
	input.addEventListener('keydown', (e) => {
		e.stopPropagation()
		if (e.key === 'Enter') finish(true)
		else if (e.key === 'Escape') finish(false)
	})
	input.addEventListener('blur', () => finish(true))
}

/**
 * Что можно сделать с выделенными узлами. Один список на две поверхности:
 * «…» в панели и правый клик — это один и тот же вопрос, заданный двумя
 * способами. Свойства схемы целиком сюда не входят: они у её заголовка.
 */
function nodeMenu(withDelete: boolean, n: Node, b: Block): MenuItem[] {
	const items: MenuItem[] = []
	// Свёртка ветки живёт здесь, а не кнопкой на панели: почему — в `panel.ts`.
	// Словом она и называет себя сама, а кнопка называлась значком, который
	// в свёрнутом виде был тем же плюсом, что и «добавить».
	if (b.kind === 'mindmap' && n.children.length) {
		items.push({
			kind: 'cmd',
			id: 'fold',
			title: n.collapsed ? 'Развернуть ветку' : 'Свернуть ветку',
			hint: 'Space',
		})
		items.push({ kind: 'rule' })
	}
	items.push(
		{ kind: 'cmd', id: 'edit', title: 'Править', hint: 'F2' },
		{ kind: 'cmd', id: 'copy', title: 'Копировать', hint: '⌘C' },
		{ kind: 'cmd', id: 'dup', title: 'Дублировать', hint: '⌘D' }
	)
	if (withDelete) {
		items.push({ kind: 'rule' })
		items.push({ kind: 'cmd', id: 'del', title: 'Удалить', hint: '⌫', danger: true })
	}
	return items
}

/*
 * Правый клик — не отдельная поверхность, а короткий путь к уже собранным:
 * по узлу открывается то же, что в «…», по пустому холсту — то же, что
 * в «Добавить». Поэтому и кода здесь почти нет.
 */
canvas.addEventListener('contextmenu', (e) => {
	// Пока правят текст, меню браузера нужнее: в нём словарь и подстановки.
	if (busyTyping()) return
	e.preventDefault()
	const at = { x: e.clientX, y: e.clientY, w: 0, h: 0 }
	const id = view.nodeAt(e.clientX, e.clientY)
	const n = id ? nodeById(id) : null
	if (!n) {
		openMenu(at, TEMPLATES.map(([tid]) => itemOf(`new:${tid}`)), onPick)
		return
	}
	// Клик по узлу вне выделения выделяет его: иначе непонятно, к чему
	// относится меню.
	if (!selection.includes(n)) select(n)
	const b = blockOf(n)
	if (b) openMenu(at, nodeMenu(true, n, b), (p) => onFoldPick(p, n, b))
})

function place(cxPx: number, cyPx: number) {
	ctx.classList.add('on')
	const r = ctx.getBoundingClientRect()
	// Панель держится в пределах холста, а не окна: открытый редактор markdown
	// занимает часть окна, и панели там делать нечего.
	const area = canvas.getBoundingClientRect()
	const x = Math.max(area.left + 8, Math.min(area.right - r.width - 8, cxPx - r.width / 2))
	const y = Math.max(8, cyPx - r.height - 14)
	ctx.style.left = `${x}px`
	ctx.style.top = `${y}px`
}

// Панель висит в экранных координатах, поэтому следует за камерой.
view.onCamera = () => refreshCtx()

// ───────────────────────────── файл ──────────────────────────────────────────

function load(md: string) {
	history.clear()
	const next = parseDoc(md)
	applyDoc(next, { fit: true })
	applyDocView(next)
}

/**
 * Вид, заданный самим документом, перекрывает то, что помнит браузер.
 *
 * Только при открытии документа, а не при каждом разборе: иначе человек
 * не смог бы переключить тему на документе, который её задал, — следующая
 * же правка текста вернула бы всё обратно. Документ говорит, каким его
 * задумали; дальше смотрят как хотят.
 *
 * В `localStorage` это не пишется: там остаётся выбор человека, к которому
 * он вернётся на документе без своих настроек.
 */
function applyDocView(d: Doc) {
	if (d.view.skin) view.setSkin(d.view.skin)
	if (d.view.theme) view.setTheme(d.view.theme)
	if (d.view.grow) {
		view.opts.vertical = d.view.grow === 'v'
		view.relayout(true)
	}
	if (d.view.lines) {
		view.opts.lines = d.view.lines
		view.relayout(true)
	}
}

/**
 * Открытый файл — в markdown. Чужой план (OPML, FreeMind) превращается
 * в список, и дальше с ним работает обычный разбор: это и есть импорт,
 * отдельного пути для него не нужно.
 *
 * Связь с файлом при этом рвётся: перечитывать и сохранять обратно в чужой
 * формат мы не умеем и обещать не станем. Документ становится нашим.
 */
function textToMarkdown(name: string, text: string): { md: string; own: boolean } {
	if (!/\.(opml|mm)$/i.test(name)) return { md: text, own: true }
	const roots = parseOutline(text)
	if (!roots.length) return { md: text, own: true }
	// Корень у плана обычно один и служит заголовком — тогда берём его имя
	// документу, а детей списком: иначе вся карта оказалась бы одной веткой.
	const single = roots.length === 1 && roots[0]!.kids.length > 0
	const title = single ? roots[0]!.text : name.replace(/\.[^.]+$/, '')
	return { md: outlineToMarkdown(single ? roots[0]!.kids : roots, title), own: false }
}

async function open() {
	const picker = (window as unknown as { showOpenFilePicker?: Function }).showOpenFilePicker
	if (picker) {
		try {
			const [handle] = await picker({
				types: [
					{
						description: 'Карта или план',
						accept: { 'text/markdown': ['.md', '.markdown'], 'text/xml': ['.opml', '.mm'] },
					},
				],
			})
			const f = await handle.getFile()
			const { md, own } = textToMarkdown(handle.name, await f.text())
			fileHandle = own ? handle : null
			fileName = own ? handle.name : `${handle.name.replace(/\.[^.]+$/, '')}.md`
			fileSeen = f.lastModified
			load(md)
			if (!own) flash('План прочитан; сохранится как .md')
		} catch {
			/* диалог закрыт */
		}
		return
	}
	const input = document.createElement('input')
	input.type = 'file'
	input.accept = '.md,.markdown,.opml,.mm,text/markdown'
	input.onchange = async () => {
		const f = input.files?.[0]
		if (!f) return
		const { md, own } = textToMarkdown(f.name, await f.text())
		fileName = own ? f.name : `${f.name.replace(/\.[^.]+$/, '')}.md`
		load(md)
		if (!own) flash('План прочитан; сохранится как .md')
	}
	input.click()
}

/** Отдать файл пользователю. Единственный способ, который работает везде. */
function download(blob: Blob, name: string) {
	const a = document.createElement('a')
	a.href = URL.createObjectURL(blob)
	a.download = name
	a.click()
	URL.revokeObjectURL(a.href)
}

/** Имя файла из названия документа: по нему его потом и ищут. */
function docName() {
	const title = store.lib.docs.find((d) => d.id === store.lib.current)?.title ?? 'схема'
	return title.replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80)
}

/**
 * В какой шкуре выгружать. «Как на экране» — по умолчанию; светлая нужна
 * чаще, чем кажется: тёмная картинка в светлом документе выглядит дырой.
 */
const exportSkin = () => prefs.get('exportSkin')

/**
 * Собрать SVG, при необходимости временно переключив шкуру.
 *
 * Цвета берутся из вычисленных стилей живого холста — другого источника
 * правды для них нет и заводить второй нельзя, он разойдётся. Поэтому
 * «выгрузить в светлой» это буквально «переключить, снять, вернуть»;
 * человек видит мигание на один кадр, зато цвета ровно те же, что
 * на экране в той шкуре.
 */
function withSkin<T>(fn: () => T): T {
	const want = exportSkin()
	const was = view.skin
	if (want === 'as-is' || want === was) return fn()
	view.setSkin(want as 'dark' | 'light')
	// Чтение вычисленного стиля заставляет браузер применить класс сразу.
	void getComputedStyle(canvas).getPropertyValue('--paper')
	try {
		return fn()
	} finally {
		view.setSkin(was)
	}
}

function buildExportSvg(): string {
	return withSkin(() => {
		const paper = getComputedStyle(canvas).getPropertyValue('--paper').trim() || '#ffffff'
		return buildSvg(canvas, view.cam, paper)
	})
}

async function exportImage(kind: 'svg' | 'png') {
	const svg = buildExportSvg()
	if (kind === 'svg') {
		download(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), `${docName()}.svg`)
		flash('SVG выгружен')
		return
	}
	try {
		const { blob, scale } = await toPng(await inlineImages(svg))
		download(blob, `${docName()}.png`)
		// Масштаб назван только когда он не тот, что просили: PNG в 0,6×
		// это не то же самое, что в 2×, и человек вправе знать, почему.
		flash(scale < PNG_SCALE ? `PNG выгружен в ${times(scale)}× — больше канваса браузер не даёт` : 'PNG выгружен')
	} catch {
		flash('PNG не собрался — выгрузите SVG')
	}
}

/** Масштаб словами человека: 0,61 вместо 0.6060865. */
const times = (s: number) => s.toFixed(2).replace(/\.?0+$/, '').replace('.', ',')

/**
 * PNG в буфер обмена. Картинку чаще вставляют в переписку или в документ,
 * чем кладут файлом на диск, а через файл этот путь идёт в три движения.
 */
async function copyImage() {
	try {
		const { blob, scale } = await toPng(await inlineImages(buildExportSvg()))
		await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
		flash(scale < PNG_SCALE ? `PNG скопирован в ${times(scale)}× — больше канваса браузер не даёт` : 'PNG скопирован')
	} catch {
		// Браузер отдаёт буфер только по действию человека и только на https;
		// промолчать тут значило бы оставить человека гадать.
		flash('Буфер недоступен — выгрузите файлом')
	}
}

async function save() {
	const md = serializeDoc(doc)
	if (fileHandle) {
		const w = await fileHandle.createWritable()
		await w.write(md)
		await w.close()
		// Своя запись тоже меняет отметку времени; запоминаем её сразу,
		// иначе наблюдатель примет её за чужую правку и перечитает файл.
		fileSeen = (await fileHandle.getFile()).lastModified
		flash(`Сохранено в ${fileName}`)
		return
	}
	download(new Blob([md], { type: 'text/markdown' }), fileName)
	flash('Файл выгружен')
}

// ───────────────────────────── библиотека ────────────────────────────────────

let saveTimer = 0

/**
 * Правка откладывает запись: пока рисуют, писать в хранилище на каждое
 * движение незачем, а терять работу от перезагрузки — обидно. Полсекунды
 * тишины — и документ в библиотеке.
 */
function touch() {
	clearTimeout(saveTimer)
	saveTimer = window.setTimeout(() => library.save(), 500)
}

const library = new Library(host, store, {
	read: () => serializeDoc(doc),
	open: (md) => load(md),
	shift: (dx) => view.panBy(-dx, 0),
	remember: (open) => prefs.setOn('libOpen', open),
})
if (prefs.on('libOpen')) library.toggle(true)

/**
 * Открытый файл меняется и снаружи: его правит редактор, который человек
 * держит рядом, или агент, которому отдали .md. Раз в полторы секунды
 * сверяем отметку времени и перечитываем.
 *
 * Камера при этом не трогается, и в этом весь смысл: видно, как чужая правка
 * ложится на то же место, а не как схему заново вписали в экран.
 */
let fileSeen = 0
async function watchFile() {
	if (!fileHandle || editing) return
	try {
		const f = await fileHandle.getFile()
		if (!fileSeen || f.lastModified === fileSeen) {
			fileSeen = f.lastModified
			return
		}
		fileSeen = f.lastModified
		const md = await f.text()
		// Своя же запись возвращается тем же текстом — перечитывать нечего.
		if (md === serializeDoc(doc)) return
		history.push(doc, 'file')
		applyDoc(parseDoc(md))
		flash(`${fileName} перечитан`)
	} catch {
		/* файл унесли или доступ отозвали — попробуем на следующем круге */
	}
}
setInterval(watchFile, 1500)

// ───────────────────────────── ⌘K ────────────────────────────────────────────

/*
 * Одно поле на всё: команды, документы и узлы в одном списке с группами.
 *
 * Своей логики у него нет — и в этом смысл. Команды берутся из реестра,
 * документы из библиотеки, узлы из открытого документа; ⌘K только показывает
 * и зовёт. Поэтому он не может разойтись с панелями: разойтись не с чем.
 */

interface Entry extends Rankable {
	group: string
	keys?: string
	run: () => void
}

/** Сколько строк показывать в каждой группе: длиннее — уже не список, а свалка. */
const CMDK_PER_GROUP = 8
const GROUPS = ['Команды', 'Документы', 'Узлы']

const cmdk = document.createElement('div')
cmdk.className = 'cmdk'
cmdk.innerHTML =
	'<input type="search" placeholder="Команда, документ или узел" spellcheck="false">' +
	'<div class="cmdk-list"></div>'
host.appendChild(cmdk)
const cmdkInput = cmdk.querySelector('input')!
const cmdkList = cmdk.querySelector('.cmdk-list')!

let cmdkOpen = false
let cmdkHits: Entry[] = []
let cmdkAt = 0

/** Пять последних — именно они делают поле быстрым. */
const recent = (): string[] => prefs.recent()

function remember(id: string) {
	const list = [id, ...recent().filter((x) => x !== id)].slice(0, 5)
	prefs.setRecent(list)
}

function cmdkEntries(): Entry[] {
	const out: Entry[] = []
	for (const c of cmds.all()) {
		// Свёртки в список не идут: их содержимое и так в нём, строкой на вещь.
		if (c.fold || !cmds.usable(c)) continue
		out.push({
			id: `cmd:${c.id}`,
			title: c.title,
			alt: c.alt,
			group: 'Команды',
			keys: c.keys,
			run: () => cmds.run(c.id),
		})
	}
	for (const d of store.lib.docs) {
		if (d.id === store.lib.current) continue
		out.push({ id: `doc:${d.id}`, title: d.title, group: 'Документы', run: () => library.openDoc(d.id) })
	}
	for (const b of doc.blocks) {
		for (const n of b.nodes) {
			if (n.dummy || !n.text.trim()) continue
			out.push({
				id: `node:${n.uid}`,
				title: n.text.split('\n')[0]!.trim(),
				group: 'Узлы',
				keys: b.title,
				run: () => {
					select(n)
					view.reveal({ x: n.x, y: n.y, w: n.w, h: n.h })
				},
			})
		}
	}
	return out
}

function paintCmdk() {
	const q = cmdkInput.value.trim()
	const all = rank(cmdkEntries(), cmdkInput.value, recent())
	const groups: [string, Entry[]][] = []
	const shown = new Set<string>()

	// Недавнее идёт своей группой наверху и только при пустом поле: как
	// только начали набирать, порядок решает совпадение, а не память.
	if (!q) {
		const last = recent()
			.map((id) => all.find((x) => x.id === id))
			.filter((x): x is Entry => x !== undefined)
		if (last.length) {
			groups.push(['Недавнее', last])
			for (const e of last) shown.add(e.id)
		}
	}
	for (const g of GROUPS) {
		const part = all.filter((x) => x.group === g && !shown.has(x.id)).slice(0, CMDK_PER_GROUP)
		if (part.length) groups.push([g, part])
	}

	cmdkHits = []
	let html = ''
	for (const [name, part] of groups) {
		html += `<div class="cmdk-head">${name}</div>`
		for (const e of part) {
			const i = cmdkHits.push(e) - 1
			html +=
				`<button data-i="${i}">${escapeHtml(e.title)}` +
				(e.keys ? `<span class="cmdk-keys">${escapeHtml(e.keys)}</span>` : '') +
				'</button>'
		}
	}
	cmdkList.innerHTML = html || '<div class="cmdk-head">Ничего не нашлось</div>'
	cmdkAt = 0
	markCmdk()
}

function markCmdk() {
	const btns = [...cmdkList.querySelectorAll('button')]
	btns.forEach((b, i) => b.classList.toggle('at', i === cmdkAt))
	btns[cmdkAt]?.scrollIntoView({ block: 'nearest' })
}

function openCmdk() {
	cmdkOpen = true
	cmdk.classList.add('on')
	cmdkInput.value = ''
	paintCmdk()
	cmdkInput.focus()
}

function closeCmdk() {
	cmdkOpen = false
	cmdk.classList.remove('on')
	cmdkInput.blur()
}

function runCmdk(i: number) {
	const e = cmdkHits[i]
	if (!e) return
	remember(e.id)
	closeCmdk()
	e.run()
}

cmdkInput.addEventListener('input', paintCmdk)
cmdkInput.addEventListener('keydown', (e) => {
	// Пока поле открыто, клавиши принадлежат ему: иначе буква уедет в холст
	// шорткатом — на этом уже обжигались с поиском.
	e.stopPropagation()
	if (e.key === 'Escape') closeCmdk()
	else if (e.key === 'Enter') runCmdk(cmdkAt)
	else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
		e.preventDefault()
		const n = cmdkHits.length
		if (!n) return
		cmdkAt = (cmdkAt + (e.key === 'ArrowDown' ? 1 : n - 1)) % n
		markCmdk()
	}
})
cmdkList.addEventListener('click', (e) => {
	const b = (e.target as HTMLElement).closest('button')
	if (b) runCmdk(Number(b.dataset.i))
})
document.addEventListener('pointerdown', (e) => {
	if (cmdkOpen && !cmdk.contains(e.target as HTMLElement)) closeCmdk()
})

// ───────────────────────────── верхняя панель ────────────────────────────────

/*
 * Верхняя панель собирается из реестра: кнопка — это ссылка на команду,
 * а не ветка в обработчике. Поэтому то же самое действие дальше покажут
 * меню, правый клик и ⌘K, не переписывая его заново.
 */

/** Что делает «Шкура», «Оформление» и прочие тумблеры — отдельными функциями. */
/*
 * Верхняя панель — про документ, а не про всё сразу. Вид холста уехал
 * в меню «Вид», файловое — в «Файл», создание блоков — в «+». Каждая строка
 * меню та же команда реестра, что и кнопка: одно действие описано один раз.
 */

function setSkin(v: 'dark' | 'light') {
	view.setSkin(v)
	prefs.set('skin', v)
}

function setTheme(v: 'card' | 'branch' | 'classic') {
	view.setTheme(v)
	prefs.set('theme', v)
}

/**
 * Направление роста дерева и форма связей — состояние вида, а не свойство
 * узла: в markdown им негде жить, и помнятся они рядом с темой и шкурой.
 * Поэтому и живут в меню «Вид», а не в панели над узлом, где попадались
 * на глаза при каждом выделении.
 */
function setGrow(v: 'h' | 'v') {
	view.setTreeShape({ vertical: v === 'v' })
	prefs.set('grow', v)
	refreshCtx()
}

function setLines(v: 'curvy' | 'angular') {
	view.setTreeShape({ lines: v })
	prefs.set('lines', v)
	refreshCtx()
}

function toggleSides() {
	view.opts.twoSided = !view.opts.twoSided
	view.relayout(true)
}

function toggleMinimap() {
	// Два состояния вместо трёх: «авто» и так прячет окошко, когда всё видно,
	// а «всегда» отличалось бы от него только на мелком документе.
	view.setMinimap(view.miniMode === 'off' ? 'auto' : 'off')
	prefs.set('minimap', view.miniMode)
}

function toggleGrid() {
	snapGrid = !snapGrid
	prefs.setOn('grid', snapGrid)
}

/**
 * Новый блок добавляется текстом, а не сборкой модели руками.
 *
 * Так он по построению выразим в markdown — а это единственное требование,
 * которое у нас к содержимому и есть. Заодно образец показывает, как тип
 * выглядит в исходнике: его правят, а не угадывают.
 */
function appendBlock(md: string): Node | null {
	history.push(doc)
	const next = parseDoc(serializeDoc(doc).replace(/\s+$/, '') + '\n\n' + md)
	applyDoc(next)
	const fresh = next.blocks[next.blocks.length - 1]?.nodes.find((n) => !n.dummy) ?? null
	if (fresh) select(fresh)
	return fresh
}

/**
 * То же, но с «вписать всё»: кнопка рельса не знает, куда блок встанет,
 * и показать его камерой — единственный способ не потерять созданное.
 * Листку под курсором камера не нужна: он и так перед глазами.
 */
function addBlock(md: string) {
	appendBlock(md)
	view.zoomToFit()
}

/** Образцы блоков для «+»: минимальный рабочий пример каждого типа. */
const today = new Date().toISOString().slice(0, 10)
const TEMPLATES: [string, string, string][] = [
	['map', 'Карта', '## Новая карта\n\n- Идея\n  - Первая ветка\n  - Вторая ветка\n'],
	[
		'flow',
		'Схема',
		'## Новая схема\n\n```mermaid\nflowchart TD\n  a([Начало]) --> b[Шаг]\n  b --> c{Развилка}\n```\n',
	],
	[
		'lanes',
		'Дорожки',
		'## Дорожки\n\n```mermaid\nflowchart LR\n  subgraph Первый\n    l1[Шаг]\n  end\n  subgraph Второй\n    l2[Шаг]\n  end\n  l1 --> l2\n```\n',
	],
	[
		'kanban',
		'Доска',
		'## Доска задач\n\n```mermaid\nkanban\n  Бэклог\n    k1[Задача]\n  В работе\n  Готово\n```\n',
	],
	[
		'sequence',
		'Обмен сообщениями',
		'## Обмен сообщениями\n\n```mermaid\nsequenceDiagram\n  participant A as Клиент\n  participant B as Сервис\n  A ->> B: Запрос\n  B -->> A: Ответ\n```\n',
	],
	[
		'gantt',
		'План работ',
		`## План работ\n\n\`\`\`mermaid\ngantt\n  title План\n  dateFormat YYYY-MM-DD\n  section Этап\n  Первая задача :a1, ${today}, 14d\n  Вторая задача :a2, after a1, 10d\n\`\`\`\n`,
	],
	[
		'code',
		'Блок кода',
		'## Блок кода\n\n```sh\nnpm run check\n```\n',
	],
	[
		'table',
		'Таблица',
		'## Таблица\n\n| Что | Почему |\n| --- | --- |\n| раз | два |\n| три | четыре |\n',
	],
	[
		'sticky',
		'Стикер',
		// Без своего `## Заголовка`: имя стикеру даёт первая строка тела,
		// и заголовок над ним был бы эхом той же строки.
		//
		// Квадрат 240 × 240 пишется в файл числами, а не остаётся умолчанием
		// кода: это размер, который человек видит и тянет за угол, и формат
		// про него знать обязан. Высота — нижняя граница: текста больше —
		// лист растёт вниз.
		'> <!-- mm: kind=sticky color=mustard w=240 h=240 -->\n> Новый стикер\n',
	],
	[
		'journey',
		'Путь пользователя',
		'## Путь пользователя\n\n```mermaid\njourney\n  title Путь\n  section Знакомство\n    Пришёл: 3: Гость\n    Разобрался: 5: Гость\n```\n',
	],
]

/**
 * Новый листок под курсором, сразу в правке.
 *
 * Режима «выбрал инструмент и ткни» у нас нет и не будет — почему, написано
 * в шапке `rail.ts`. Клавише он и не нужен: листок рождается одним нажатием
 * там, где курсор, и второго щелчка не ждёт. Из того же следует и разница
 * с кнопкой рельса: у неё курсор над рельсом, а не над холстом, и листок
 * от неё встаёт в поток документа, как всякий новый блок.
 *
 * Серединой под курсор, а не углом: лист 240 × 240, и углом он уехал бы
 * вправо вниз мимо того места, на которое смотрят.
 */
/** Слова нового листка: они сразу в правке и выделены — их сразу и заменяют. */
const STICKY_NEW = 'Новый стикер'

function newSticky() {
	const r = canvas.getBoundingClientRect()
	const p = cursor ?? { x: r.left + r.width / 2, y: r.top + r.height / 2 }
	const w = view.screenToWorld(p.x, p.y)
	// На сетку, когда она включена: протяжка кладёт листок на сетку, и
	// рождаться ему мимо неё незачем. Иначе — целые пиксели: дробь формат
	// допускает, но в файле её читать человеку.
	const put = (v: number) => (snapGrid ? Math.round(v / GRID) * GRID : Math.round(v))
	const d = STICKY_W.def
	const at = `${put(w.x - d / 2)},${put(w.y - d / 2)}`
	const made = appendBlock(
		`> <!-- mm: kind=sticky color=${STICKY_DEFAULT} at=${at} w=${d} h=${d} -->\n> ${STICKY_NEW}\n`
	)
	if (made) startEdit(made, true)
}

/**
 * Такой же лист рядом — по «плюсу» на кромке выделенного (раздел 9 разбора).
 *
 * «Такой же» — это цвет, ширина и кегль исходного, а высота — та, которую
 * видно: обещан тот же размер, а вытянуть лист мог и текст. Высота идёт
 * в файл числом, и это не вывод из содержимого, а выбор размера: ровно так
 * же его выбирает клавиша `N`, когда пишет новому листку квадрат 240.
 *
 * Не переносится только тело: ни слова, ни метка `embed` — у нового листка
 * в теле не ссылка на документ, а слова, которые тут же и правят.
 *
 * Место не кладётся на сетку, даже когда она включена: оно отмерено от
 * кромки исходного ровным зазором, и округлять отмеренное значило бы
 * обещать зазор 24, а давать «как сядет». У листка по умолчанию округление
 * не сдвинуло бы ничего — и 240, и 24 кратны шагу сетки (шаг 8), — но
 * листку, которому ширину задали руками (`w=250`), сосед обязан встать
 * через те же 24, а не через то, что останется до ближайшей точки.
 */
function nextSheet(b: Block, side: string) {
	const s: StickySide = side === 't' || side === 'b' || side === 'l' ? side : 'r'
	const w = b.width ?? STICKY_W.def
	const h = clampH(b.bounds.h)
	// Кромка исходного — целыми: в файле лежат целые, и зазор обещан ровный.
	const from = { x: Math.round(b.bounds.x), y: Math.round(b.bounds.y), w, h: Math.round(b.bounds.h) }
	const taken = doc.blocks.filter((o) => o !== b).map((o) => o.bounds)
	const at = stickySpot(from, { w, h }, s, taken)
	return { ...at, w, h }
}

/**
 * Предпросмотр будущего соседа — пока курсор на «плюсе» (раздел 9 разбора).
 *
 * У них это не призрак и не полупрозрачная подсказка: на холсте появляется
 * лист в полную силу, той же заливки и того же размера, на своём будущем
 * месте, — и первое время его принимаешь за уже созданный. Смысл в том, что
 * место соседа считается не по прямой от кромки: занятое оно обходит шагами,
 * и без показа нажатие кладёт лист не туда, куда смотрят.
 *
 * Место берётся той же `nextSheet`, которой его берёт и само создание:
 * двух правил тут быть не может.
 */
function showNextSheet(side: string) {
	const b = selected ? blockOf(selected) : null
	if (!b || b.kind !== 'sticky' || !selected) return
	view.setSheet(selected, nextSheet(b, side), STICKY_NEW)
}

function hideNextSheet() {
	view.setSheet(null, null)
}

function newStickyBeside(b: Block, side: string) {
	const n = b.nodes[0]
	if (!n) return
	const { w, h, ...at } = nextSheet(b, side)
	const copy: Block = { ...b, at, width: w, height: h, embed: false, nodes: [{ ...n, text: STICKY_NEW }] }
	const made = appendBlock(`${serializeBlock(copy).join('\n')}\n`)
	if (made) startEdit(made, true)
}

/** Кнопка панели, под которой раскрывается её меню. */
const anchorOf = (id: string) => bar.querySelector(`[data-cmd="${id}"]`)!

/** Строка меню из команды реестра: подпись, подсказка и состояние — оттуда. */
function itemOf(id: string): MenuItem {
	const c = cmds.get(id)!
	return { kind: 'cmd', id, title: c.title, hint: c.keys ?? c.hint, on: c.on?.() }
}

/** Выбор одного из нескольких: значение дописывается к имени команды. */
function pickOf(id: string, title: string, value: string, options: [string, string][]): MenuItem {
	return { kind: 'pick', id, title, value, options: options.map(([v, t]) => ({ value: v, title: t })) }
}

const onPick = (p: MenuPick) => {
	cmds.run(p.value === undefined ? p.id : `${p.id}:${p.value}`)
	syncBar()
}

/**
 * Карты документа — в OPML, формат, который понимают XMind, FreeMind,
 * MindManager и Workflowy. Схемы, доски и Гант туда не идут: плана из них
 * не выходит, а выдумывать для них вложенность значило бы врать.
 */
function exportOpml() {
	const toOutline = (n: Node): Outline => ({ text: n.text, kids: n.children.map(toOutline) })
	const roots: Outline[] = []
	for (const b of doc.blocks) {
		if (b.kind !== 'mindmap' || !b.root) continue
		// Заголовок блока — корень его ветви: в плане с несколькими картами
		// иначе не понять, где кончается одна и начинается другая.
		roots.push({ text: b.title, kids: b.root.children.map(toOutline) })
	}
	if (!roots.length) {
		flash('В документе нет карт — OPML собирать не из чего')
		return
	}
	download(
		new Blob([toOpml(doc.title, roots)], { type: 'text/xml;charset=utf-8' }),
		`${docName()}.opml`
	)
	flash('OPML выгружен')
}

function setExportSkin(v: Choice<'exportSkin'>) {
	prefs.set('exportSkin', v)
}

function fileMenu() {
	openMenu(
		anchorOf('file'),
		[
			itemOf('open'),
			itemOf('save'),
			{ kind: 'rule' },
			itemOf('png'),
			itemOf('svg'),
			itemOf('copy-png'),
			itemOf('opml'),
			pickOf('skin-export', 'Шкура', exportSkin(), [
				['as-is', 'как есть'],
				['light', 'светлая'],
				['dark', 'тёмная'],
			]),
		],
		onPick
	)
}

function viewMenu() {
	openMenu(
		anchorOf('view'),
		[
			pickOf('skin', 'Шкура', view.skin, [
				['dark', 'тёмная'],
				['light', 'светлая'],
			]),
			pickOf('theme', 'Оформление', view.theme, [
				['card', 'карточки'],
				['branch', 'ветки'],
				['classic', 'классика'],
			]),
			pickOf('grow', 'Дерево', view.opts.vertical ? 'v' : 'h', [
				['h', 'вбок'],
				['v', 'вниз'],
			]),
			pickOf('lines', 'Связи', view.opts.lines, [
				['curvy', 'кривые'],
				['angular', 'ломаные'],
			]),
			{ kind: 'rule' },
			itemOf('sides'),
			itemOf('mini'),
			itemOf('grid'),
			// Отклик есть только там, где есть вибромотор: на мыши строка
			// обещала бы то, чего не будет.
			...(coarse() ? [itemOf('haptics')] : []),
			{ kind: 'rule' },
			itemOf('fit'),
			itemOf('fitsel'),
			itemOf('present'),
		],
		onPick
	)
}

/**
 * Меню документов под бутербродом.
 *
 * Сменить документ — самое частое, что делают с библиотекой, и ради этого
 * раньше приходилось раскрывать панель на четверть экрана. Здесь список сразу,
 * а панель осталась тем, чем и была: местом, где документы переименовывают,
 * раскладывают по проектам и удаляют.
 */
const DOCS_IN_MENU = 8

function docsMenu() {
	const cur = store.lib.current
	const recent = [...store.lib.docs].sort((a, b) => b.updated - a.updated)
	const items: MenuItem[] = recent.slice(0, DOCS_IN_MENU).map((d) => ({
		kind: 'cmd',
		id: `doc:${d.id}`,
		title: d.title,
		on: d.id === cur,
	}))
	// Длиннее восьми строк список перестаёт читаться глазом; остальное
	// ищут в панели или в ⌘K, и строка об этом честно говорит, сколько там.
	if (recent.length > DOCS_IN_MENU) {
		items.push({ kind: 'head', title: `и ещё ${recent.length - DOCS_IN_MENU} в панели` })
	}
	items.push({ kind: 'rule' }, itemOf('new-doc'), itemOf('lib'))
	openMenu(anchorOf('docs'), items, (p) => {
		if (p.id.startsWith('doc:')) library.openDoc(p.id.slice(4))
		else onPick(p)
	})
}

cmds.add(
	{ id: 'docs', title: 'Документы', alt: 'файлы библиотека бутерброд', fold: true, run: docsMenu },
	{
		id: 'lib',
		title: 'Панель документов',
		keys: '⌘B',
		alt: 'библиотека проекты',
		on: () => library.shown,
		run: () => library.toggle(),
	},
	{ id: 'new-doc', title: 'Новый документ', alt: 'создать файл', run: () => library.newDoc() },
	{ id: 'file', title: 'Файл', fold: true, run: fileMenu },
	{ id: 'open', title: 'Открыть файл', alt: 'md opml freemind план импорт', run: () => void open() },
	{ id: 'save', title: 'Сохранить', keys: '⌘S', run: () => void save() },
	{ id: 'png', title: 'Выгрузить PNG', run: () => void exportImage('png') },
	{ id: 'svg', title: 'Выгрузить SVG', run: () => void exportImage('svg') },
	{ id: 'copy-png', title: 'Скопировать PNG', alt: 'буфер картинка', run: () => void copyImage() },
	{ id: 'opml', title: 'Выгрузить OPML', alt: 'xmind freemind план', run: exportOpml },
	{ id: 'skin-export:as-is', title: 'Выгружать как на экране', run: () => setExportSkin('as-is') },
	{ id: 'skin-export:light', title: 'Выгружать в светлой шкуре', run: () => setExportSkin('light') },
	{ id: 'skin-export:dark', title: 'Выгружать в тёмной шкуре', run: () => setExportSkin('dark') },
	{ id: 'undo', title: 'Отменить', keys: '⌘Z', run: () => undo() },
	{ id: 'redo', title: 'Вернуть', keys: '⌘⇧Z', run: () => redo() },
	{ id: 'view', title: 'Вид', fold: true, run: viewMenu },
	{ id: 'md', title: 'Код .md', keys: '⌘\\', alt: 'markdown исходник', run: () => setPane(!paneOpen) },
	{
		id: 'cmdk',
		title: 'Команды',
		keys: '⌘K',
		alt: 'поиск палитра',
		run: () => (cmdkOpen ? closeCmdk() : openCmdk()),
	},
	{ id: 'find', title: 'Найти на схеме', keys: '⌘F', alt: 'поиск искать', run: () => openFind(true) },
	{ id: 'skin:dark', title: 'Шкура: тёмная', run: () => setSkin('dark') },
	{ id: 'skin:light', title: 'Шкура: светлая', run: () => setSkin('light') },
	{ id: 'theme:card', title: 'Оформление: карточки', run: () => setTheme('card') },
	{ id: 'theme:branch', title: 'Оформление: ветки', run: () => setTheme('branch') },
	{ id: 'theme:classic', title: 'Оформление: классическое', run: () => setTheme('classic') },
	{ id: 'grow:h', title: 'Дерево вбок', run: () => setGrow('h') },
	{ id: 'grow:v', title: 'Дерево вниз', run: () => setGrow('v') },
	{ id: 'lines:curvy', title: 'Связи кривыми', run: () => setLines('curvy') },
	{ id: 'lines:angular', title: 'Связи ломаными', run: () => setLines('angular') },
	{ id: 'sides', title: 'Две стороны', on: () => view.opts.twoSided, run: toggleSides },
	{ id: 'mini', title: 'Миникарта', on: () => view.miniMode !== 'off', run: toggleMinimap },
	{
		id: 'grid',
		title: 'Сетка',
		hint: '⌥ — поставить свободно',
		alt: 'привязка',
		on: () => snapGrid,
		run: toggleGrid,
	},
	{ id: 'fit', title: 'Вписать всё', keys: 'F', run: () => view.zoomToFit() },
	{
		id: 'present',
		title: 'Презентация',
		keys: 'P',
		hint: 'Блоки документа как слайды; стрелки листают, Esc выходит',
		alt: 'слайды показ доклад',
		when: () => doc.blocks.length > 0,
		run: startPresent,
	},
	{
		id: 'haptics',
		title: 'Отклик при прилипании',
		on: hapticsOn,
		run: () => prefs.setOn('haptics', !hapticsOn()),
	},
	{
		id: 'link-block',
		title: 'Скопировать ссылку на схему',
		keys: '⌘L',
		alt: 'anchor якорь',
		when: () => !!selected,
		run: copyBlockLink,
	},
	// Первые настоящие `when`: в схеме сворачивать нечего, дерева там нет.
	{
		id: 'fold',
		title: 'Свернуть ветку',
		keys: 'Space',
		alt: 'развернуть раскрыть спрятать детей',
		on: () => !!selected?.collapsed,
		when: () => !!selected?.children.length && blockOf(selected)?.kind === 'mindmap',
		run: () => selected && toggleCollapse(selected),
	},
	{
		id: 'fold-all',
		title: 'Свернуть все ветки',
		when: () => !!selected && blockOf(selected)?.kind === 'mindmap',
		run: () => foldAll(true),
	},
	{
		id: 'unfold-all',
		title: 'Развернуть все ветки',
		when: () => !!selected && blockOf(selected)?.kind === 'mindmap',
		run: () => foldAll(false),
	},
	{
		id: 'fold-level',
		title: 'Свернуть глубже выделенного',
		when: () => !!selected && blockOf(selected)?.kind === 'mindmap',
		run: foldToLevel,
	},
	{
		id: 'focus',
		title: 'Фокус на ветке',
		keys: '.',
		hint: 'Свернуть всё постороннее по пути к корню и вписать ветку',
		alt: 'сосредоточиться одна ветка',
		when: () => !!selected && blockOf(selected)?.kind === 'mindmap',
		run: focusBranch,
	},
	{
		id: 'fold-siblings',
		title: 'Свернуть сестринские ветки',
		keys: '⇧Space',
		when: () => !!selected?.parent && blockOf(selected)!.kind === 'mindmap',
		run: foldSiblings,
	},
	{
		id: 'edit-text',
		title: 'Править текст',
		keys: 'F2',
		alt: 'переименовать изменить',
		when: () => !!selected,
		run: () => selected && startEdit(selected, true),
	},
	{
		id: 'duplicate',
		title: 'Дублировать',
		keys: '⌘D',
		alt: 'копия повторить',
		when: () => !!selected,
		run: () => selected && duplicate(selected),
	},
	// Удаляет и узлы, и связь: что выделено, то и уйдёт. Поэтому `when`
	// спрашивает про оба выделения — у связи своей команды нет.
	{
		id: 'delete',
		title: 'Удалить',
		keys: '⌫',
		alt: 'стереть убрать delete',
		when: () => !!selected || !!selectedEdge,
		run: deleteSelection,
	},
	{
		id: 'delete-keep',
		title: 'Удалить, не разрывая цепочку',
		keys: '⌘⌫',
		hint: 'Соседи выделенного соединятся между собой',
		alt: 'вырезать склеить',
		when: () => !!selected,
		run: () => selected && deleteKeepingLinks(selected),
	},
	{
		id: 'select-all',
		title: 'Выделить всю схему',
		keys: '⌘A',
		alt: 'все узлы целиком',
		run: () => {
			const b = selected ? blockOf(selected) : doc.blocks[0]
			if (b) selectMany(b.nodes.filter((n) => !n.dummy))
		},
	},
	// Элементы рельса. Действие у первых пяти одно и то же — «следующий того же
	// рода»; разные у них только имя и блок, в котором они есть. Имя тут и есть
	// содержание: «добавить карточку» ищут в ⌘K именно так, а не «добавить узел».
	{
		id: 'add-child',
		title: 'Добавить ребёнка',
		keys: 'Tab',
		when: () => addRole() === 'child',
		run: () => selected && addElement(selected),
	},
	{
		id: 'flow-next',
		title: 'Добавить шаг',
		keys: 'Tab',
		when: () => addRole() === 'step',
		run: () => selected && addElement(selected),
	},
	{
		id: 'board-card',
		title: 'Добавить карточку',
		keys: 'Tab / Enter',
		when: () => addRole() === 'card',
		run: () => selected && addElement(selected),
	},
	{
		id: 'gantt-task',
		title: 'Добавить задачу',
		keys: 'Tab / Enter',
		when: () => addRole() === 'task',
		run: () => selected && addElement(selected),
	},
	{
		id: 'table-row',
		title: 'Добавить строку',
		keys: 'Tab / Enter',
		when: () => addRole() === 'row',
		run: () => selected && addElement(selected),
	},
	{
		id: 'seq-actor',
		title: 'Добавить участника',
		keys: 'Tab / Enter',
		when: () => addRole() === 'actor',
		run: () => selected && addElement(selected),
	},
	{
		id: 'add-sibling',
		title: 'Добавить соседа',
		keys: 'Enter',
		when: () => addRole() === 'child' && !!selected?.parent,
		run: () => selected && addTreeNode(selected, 'sibling'),
	},
	{
		id: 'root-child',
		title: 'Добавить ветку от корня',
		keys: 'Enter',
		hint: 'У корня соседа быть не может, и Enter добавляет ему ребёнка',
		when: () => addRole() === 'child' && !selected?.parent,
		run: () => selected && addTreeNode(selected, 'child'),
	},
	{
		id: 'flow-branch',
		title: 'Добавить ветку',
		keys: 'Enter',
		hint: 'От тех же предшественников, что и у выделенного',
		when: () => addRole() === 'step',
		run: () => selected && addFlowNext(selected, 'parallel'),
	},
	{
		id: 'add-parent',
		title: 'Вставить узел над этим',
		keys: '⌥Enter',
		when: () => !!selected?.parent && blockOf(selected)!.kind === 'mindmap',
		run: () => selected && addParent(selected),
	},
	{
		id: 'add-more',
		title: 'Куда ещё добавить',
		fold: true,
		when: () => addRole() === 'child' && !!selected?.parent,
		run: () => {
			const at = rail.querySelector('[data-cmd="add-more"]')
			if (at) openMenu(at, [itemOf('add-sibling'), itemOf('add-parent')], onPick)
		},
	},
	// Форма узла цифрой: быстрее, чем целиться в сетку форм. Цифра та же, что
	// по порядку в сетке, — иначе две записи об одном разошлись бы снова.
	...SHAPES.map((sh, i) => ({
		id: `shape:${sh.id}`,
		title: `Форма: ${sh.title.toLocaleLowerCase('ru')}`,
		keys: String(i + 1),
		when: () => !!selected && blockOf(selected)?.kind === 'flow',
		run: () => setShape(sh.id),
	})),
	{ id: 'fitsel', title: 'Вписать выделенное', keys: '⇧F', run: () => fitSelection() },
	{
		id: 'new-sticky',
		title: 'Листок под курсором',
		keys: 'N',
		hint: 'Появляется там, где курсор, и сразу в правке',
		alt: 'стикер заметка новый note',
		run: newSticky,
	},
	...TEMPLATES.map(([id, title, md]) => ({ id: `new:${id}`, title, run: () => addBlock(md) }))
)

/** Порядок кнопок панели; «|» — разделитель группы. */
const BAR = ['docs', '|', 'file', '|', 'undo', 'redo', '|', 'view', '|', 'md', 'cmdk']

/** Кнопки панели со значком вместо подписи: подпись уходит в подсказку. */
const BAR_ICON: Record<string, string> = {
	docs: '<svg viewBox="0 0 20 20"><path d="M3 5.5h14M3 10h14M3 14.5h14"/></svg>',
}

const bar = document.createElement('div')
bar.className = 'bar top'
bar.innerHTML =
	BAR.map((id) => {
		if (id === '|') return '<span class="sep"></span>'
		const c = cmds.get(id)!
		const icon = BAR_ICON[c.id]
		// У значка подсказка обязана назвать кнопку: подписи у неё нет.
		const tip = icon ? [c.title, c.keys].filter(Boolean).join(' ') : (c.hint ?? c.keys)
		const label = escapeHtml(c.title) + (c.fold ? ' <span class="caret">▾</span>' : '')
		return `<button data-cmd="${c.id}"${icon ? ' class="icon"' : ''}${tip ? ` title="${escapeHtml(tip)}"` : ''}>${icon ?? label}</button>`
	}).join('') + '<span class="sep"></span><span class="stat" id="stat"></span>'
host.appendChild(bar)

/**
 * Нажатое состояние тумблеров видно глазом: кнопка, которая что-то включает
 * и ничем об этом не сообщает, заставляет проверять догадку делом.
 */
function syncBar() {
	for (const el of bar.querySelectorAll<HTMLButtonElement>('[data-cmd]')) {
		const c = cmds.get(el.dataset.cmd!)
		el.classList.toggle('on', c?.on?.() === true)
	}
}
syncBar()

/*
 * Рельс зовёт команды по имени, а имена эти лежат в двух файлах. Опечатка
 * должна падать на запуске, а не в тот момент, когда впервые выделили задачу
 * Ганта и на месте кнопки оказалась пустота.
 */
for (const s of [
	{ kind: 'mindmap', hasParent: true },
	{ kind: 'flow', hasParent: false },
	{ kind: 'flow', board: 'swimlane', hasParent: false },
	{ kind: 'board', hasParent: false },
	{ kind: 'gantt', hasParent: false },
	{ kind: 'sequence', hasParent: false },
] satisfies RailSel[]) {
	for (const id of railSlots(s)) {
		if (id !== '|' && !cmds.get(id)) throw new Error(`рельс зовёт неизвестную команду ${id}`)
	}
}
paintRail(true)

bar.addEventListener('click', (e) => {
	const id = (e.target as HTMLElement).closest('button')?.dataset.cmd
	if (!id) return
	cmds.run(id)
	syncBar()
})

// Нажатие по сводке раскрывает замечания: иначе их число ни о чём
// не говорит, а искать непонятую строку в файле глазами — работа.
bar.addEventListener('click', (e) => {
	const stat = (e.target as HTMLElement).closest('#stat')
	if (!stat || !doc.warnings.length) return
	openMenu(stat, [{ kind: 'head', title: 'Разбор не понял' }, ...doc.warnings.map((w, i) => ({ kind: 'cmd' as const, id: `w${i}`, title: w }))], () => {})
})

const hint = document.createElement('div')
hint.className = 'hint'
hint.innerHTML = `
  <b>Карта:</b> <kbd>Tab</kbd> ребёнок · <kbd>Enter</kbd> сосед · <kbd>Space</kbd> свернуть ·
  в меню «Вид» — направление дерева и форма связей<br>
  <b>Схема:</b> <kbd>Tab</kbd> шаг · <kbd>1</kbd>–<kbd>7</kbd> форма · тянуть за кружок — связь ·
  <kbd>⌥</kbd> — расстояния, <kbd>⌥</kbd>+стрелки — сдвиг, <kbd>⌥⇧</kbd> — на шаг сетки<br>
  <b>Доска:</b> тянуть карточку между колонками<br>
  <b>Гант:</b> тянуть полосу — даты, правый край — длительность<br>
  <b>Sequence:</b> тянуть сообщение вверх-вниз — порядок<br>
  <b>Выделение:</b> <kbd>⇧</kbd>+клик — добавить · <kbd>⇧</kbd>+тянуть фон — рамка ·
  <kbd>⌘A</kbd> — всё<br>
  <b>Общее:</b> правый клик — меню · клик по заголовку схемы — меню блока ·
  двойной клик — правка ·
  <kbd>⇧Enter</kbd> перенос строки ·
  <kbd>Tab</kbd> добавить · <kbd>⌫</kbd> удалить ·
  <kbd>N</kbd> листок под курсором ·
  <kbd>F</kbd> вписать · <kbd>⌘</kbd>+колесо — зум`
host.appendChild(hint)

// Пальцу те же подсказки бесполезны: клавиш у него нет. Показывается ровно
// одна из двух — какая, решает CSS по тому, чем работают.
const touchHint = document.createElement('div')
touchHint.className = 'hint touch'
touchHint.innerHTML = `
  <b>Холст:</b> палец — панорама · два пальца — масштаб<br>
  <b>Узел:</b> тап — выбрать · двойной тап — правка ·
  долгое нажатие — добавить к выделению<br>
  <b>Фон:</b> долгое нажатие и тяга — рамка выделения<br>
  <b>Связь:</b> тянуть за кружок выбранного узла · двойной тап по связи — подпись<br>
  <b>Остальное:</b> в панели над выбранным узлом · тап по подсказке — скрыть`
host.appendChild(touchHint)

// На телефоне подсказка занимает шестую часть экрана, и прочитать её хватает
// одного раза. Тап убирает её насовсем — решение переживает перезагрузку.
if (!prefs.on('hint')) touchHint.remove()
touchHint.addEventListener('click', () => {
	touchHint.remove()
	prefs.setOn('hint', false)
})

let flashTimer = 0

function flash(text: string) {
	const stat = document.getElementById('stat')
	// Сводка появляется вместе с верхней панелью, а сообщить что-то могут
	// и раньше: библиотека пишет пример в хранилище до того, как есть куда
	// это показать. Тогда сообщение теряется — но не роняет запуск.
	if (!stat) return
	stat.textContent = text
	// Прежний таймер снимается: иначе второе сообщение подряд гасло бы
	// по остатку от первого, то есть мелькнуло бы и пропало.
	clearTimeout(flashTimer)
	flashTimer = window.setTimeout(updateStats, 1600)
}

/*
 * Переполненную квоту хранилище переживает молча — но человеку сказать надо:
 * иначе он правит документ, который уже не сохраняется. Сначала спрашиваем,
 * как прошёл запуск (на первом запуске в хранилище пишется пример, и сводки
 * тогда ещё нет), потом подписываемся на дальнейшие срывы.
 */
const NO_ROOM = 'Не сохраняется: в браузере нет места'
if (!store.live) flash(NO_ROOM)
store.onStuck = () => flash(NO_ROOM)

function updateStats() {
	const nodes = doc.blocks.reduce((a, b) => a + b.nodes.filter((n) => !n.dummy).length, 0)
	const edges = doc.blocks.reduce((a, b) => a + b.edges.length, 0)
	const stat = document.getElementById('stat')
	if (!stat) return
	stat.textContent = `${doc.blocks.length} схем · ${nodes} узлов · ${edges} связей`
	// Замечания разбора живут там же, где счётчики: это та же сводка про
	// документ. Громче нельзя — они не ошибки, а тише некуда: сейчас
	// непонятая метка пропадает совсем.
	const n = doc.warnings.length
	stat.classList.toggle('warn', n > 0)
	if (n) stat.textContent += ` · ${n} ${plural(n, 'замечание', 'замечания', 'замечаний')}`
}

/** Русский счёт: 1 замечание, 2 замечания, 5 замечаний. */
function plural(n: number, one: string, few: string, many: string): string {
	const a = Math.abs(n) % 100
	if (a > 10 && a < 20) return many
	const b = a % 10
	return b === 1 ? one : b >= 2 && b <= 4 ? few : many
}

// ───────────────────────────── панель markdown ───────────────────────────────

/**
 * Редактор исходника рядом с холстом. Связь двусторонняя: правка текста
 * перерисовывает схему, правка схемы переписывает текст.
 *
 * Без петли это работает за счёт двух вещей: текст из документа не пишется,
 * пока поле в фокусе (иначе курсор прыгал бы на каждом символе), а разбор
 * отложен — он идёт не на каждую букву, а когда печатать перестали.
 */
const pane = document.createElement('aside')
pane.className = 'mdpane'
pane.innerHTML = `
  <div class="mdpane-grip"></div>
  <div class="mdpane-head"><span>markdown</span><button data-a="close" title="Скрыть">✕</button></div>
  <textarea spellcheck="false"></textarea>`
host.appendChild(pane)

const ta = pane.querySelector('textarea')!
let paneWidth = 420
let paneOpen = false
let applyTimer = 0

function setPane(open: boolean) {
	paneOpen = open
	// На телефоне редактор занимает экран целиком: полоса в треть ширины
	// бесполезна и для текста, и для оставшегося холста.
	host.style.setProperty('--pane', open ? `${Math.min(paneWidth, window.innerWidth)}px` : '0px')
	pane.classList.toggle('on', open)
	if (open) syncTextFromDoc(true)
}

function syncTextFromDoc(force = false) {
	if (!paneOpen) return
	if (!force && document.activeElement === ta) return
	const md = serializeDoc(doc)
	if (ta.value !== md) ta.value = md
}

function applyFromText() {
	// Камеру не трогаем и холст не стираем: человек печатает и смотрит
	// на то же место, узлы должны доехать, а не моргнуть.
	const keepUid = selected?.uid ?? null
	applyDoc(parseDoc(ta.value), { animate: true, keepUid })
}

ta.addEventListener('input', () => {
	clearTimeout(applyTimer)
	applyTimer = window.setTimeout(() => {
		history.push(doc, 'md-edit')
		applyFromText()
	}, 220)
})

ta.addEventListener('keydown', (e) => {
	// Tab внутри редактора — это отступ, а не переход по фокусу.
	if (e.key !== 'Tab') return
	e.preventDefault()
	const { selectionStart: a, selectionEnd: b } = ta
	ta.setRangeText('  ', a, b, 'end')
	ta.dispatchEvent(new Event('input'))
})

pane.querySelector('[data-a="close"]')!.addEventListener('click', () => setPane(false))

// ручка ширины
const grip = pane.querySelector('.mdpane-grip') as HTMLElement
grip.addEventListener('pointerdown', (e) => {
	grip.setPointerCapture(e.pointerId)
	const move = (ev: PointerEvent) => {
		paneWidth = Math.max(260, Math.min(900, window.innerWidth - ev.clientX))
		host.style.setProperty('--pane', `${paneWidth}px`)
	}
	const up = (ev: PointerEvent) => {
		try {
			grip.releasePointerCapture(ev.pointerId)
		} catch {
			/* захвата не было */
		}
		grip.removeEventListener('pointermove', move)
		grip.removeEventListener('pointerup', up)
	}
	grip.addEventListener('pointermove', move)
	grip.addEventListener('pointerup', up)
})

// ───────────────────────────── старт ─────────────────────────────────────────

view.opts.vertical = prefs.get('grow') === 'v'
view.opts.lines = prefs.get('lines')
view.setSkin(prefs.get('skin'))
view.setTheme(prefs.get('theme'))
view.setMinimap(prefs.get('minimap'))
// Первый документ встаёт на холст в обход `applyDoc`: камера при старте
// вписывает иначе, чем при открытии файла, и писать в хранилище то, что
// из него только что прочитали, незачем. Вложения разрешаются здесь же —
// без этого стикер со ссылкой на другой документ показывал бы
// «нет в библиотеке» до первой правки.
resolveEmbeds(doc)
view.setDoc(doc)
// На телефоне «вписать всё» ужимает девять схем до нечитаемого размера.
// Там открываемся на первой — остальные в двух движениях пальца.
view.zoomToFit(window.innerWidth <= 760 ? 20 : 64, window.innerWidth <= 760 ? doc.blocks[0]?.bounds : null)
updateStats()
window.addEventListener('resize', () => {
	// Экранная клавиатура на телефоне приходит тем же resize. Вписывать по
	// нему всю схему значит увезти камеру от текста, который в этот момент
	// правят, — ровно в тот миг, когда на него смотрят.
	if (!editing) view.zoomToFit()
})

/**
 * Клавиатура занимает нижнюю половину экрана и накрывает то, что правят.
 * Видимую часть окна браузер отдаёт в visualViewport — по ней и сдвигаем
 * камеру, чтобы узел остался над клавиатурой.
 */
window.visualViewport?.addEventListener('resize', () => {
	const vv = window.visualViewport!
	if (!editing) return
	const r = editing.el.getBoundingClientRect()
	const limit = vv.offsetTop + vv.height - 24
	if (r.bottom > limit) view.panBy(0, limit - r.bottom)
})
;(window as unknown as { mm: unknown }).mm = {
	view,
	history,
	get doc() {
		return doc
	},
	load,
}
