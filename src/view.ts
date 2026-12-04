import { docName, escapeHtml, renderBlocks, renderInline, stripLink } from './inline.ts'
import { findAnchor, STICKY_W } from './md.ts'
import { camFor, fit, fitsScreen, rectPath, toBox, viewRect, type Fit } from './minimap.ts'
import { union } from './rect.ts'
import { branchColor, branchWidth, classicWidth, stickySwatch, swatchOf, type Skin } from './palette.ts'
import {
	arrowHead,
	crossings,
	edgePorts,
	flowGeom,
	previewPath,
	smoothPath,
	treePath,
	type Pt,
} from './layout/edges.ts'
import { layoutGantt } from './layout/gantt.ts'
import { layoutBoard } from './layout/board.ts'
import { assignFlowColumns, layoutLayered } from './layout/layered.ts'
import { layoutSequence, sequenceGeom } from './layout/sequence.ts'
import { layoutCode } from './layout/code.ts'
import { shiftDeco } from './layout/deco.ts'
import { fitSize } from './layout/fit.ts'
import { layoutSticky, stickySize } from './layout/sticky.ts'
import { layoutTable } from './layout/table.ts'
import type { Guide } from './layout/snap.ts'
import { layoutTidy } from './layout/tidy.ts'
import type { Block, Camera, Doc, Edge, LayoutOptions, Node, Rect, Size } from './types.ts'

const SVG_NS = 'http://www.w3.org/2000/svg'

const DEFAULTS: LayoutOptions = {
	gapX: 56,
	gapY: 20,
	laneGap: 64,
	nodeGap: 48,
	twoSided: true,
	vertical: false,
	lines: 'curvy',
}
/** Зазор между схемами, лежащими на одном холсте. */
const BLOCK_GAP = 140 // кратно 4

/**
 * Что показать внутри стикера. Обычный показывает своё тело; стикер
 * со ссылкой — документ, на который она ведёт. Пропавший документ виден
 * прямо: ссылка в файле осталась, вернут документ — вернётся содержимое,
 * и молчать об этом значило бы показать пустой лист вместо объяснения.
 */
function stickyBody(b: Block, n: Node): string {
	if (!b.embed) return renderBlocks(n.text)
	if (b.embedText !== undefined) return renderBlocks(b.embedText)
	const name = docName(stripLink(n.text)?.href ?? '')
	return `<div class="mm-miss">${name ? `Документа «${escapeHtml(name)}» нет в библиотеке` : 'Тело должно быть одной ссылкой на документ .md'}</div>`
}
const ANIM_MS = 380

/**
 * Шаг точечной сетки холста. Отсюда его берёт и прилипание: сетка, к которой
 * прилипают не там, где видно точки, хуже отсутствия сетки.
 *
 * Двадцать четыре — не вкус, а общий делитель того, что на холсте уже есть:
 * листок 240 = 10 × 24, зазор до соседа 24, шаг кнопок «уже / шире» 48 = 2 × 24,
 * пол ширины 48 и потолок 720 (docs/sticky-whimsical.md, шаг 8). Прежние 26
 * не держали ничего: на них ложился один лишь прежний размер листка, 260,
 * которого больше нет. У Whimsical то же число с другой стороны: точки через
 * 12, крупная каждая вторая, то есть крупный шаг — 24.
 */
export const GRID = 24

/** На сколько ЭКРАННЫХ пикселей заголовок схемы поднят над её габаритом. */
const TITLE_GAP = 8

/**
 * Насколько кружок свёртки свешивается за край узла — в МИРОВЫХ пикселях.
 *
 * Он живёт внутри узла (`right: -5px` при рамке в пиксель), значит едет
 * и тянется вместе с холстом. Измерено на зуме 1: край узла 480, кружок
 * 470–484.
 */
const FOLD_OUT = 4

/**
 * Сколько ЭКРАННЫХ пикселей между краем кружка свёртки и краем «плюса»:
 * семь — половина самого «плюса», девять — воздух между ними.
 *
 * Эти двое меряются разными линейками. Кружок свёртки масштабируется вместе
 * с холстом, «плюс» — нет, он гасит зум и всегда четырнадцать пикселей
 * на экране. Поэтому постоянным выносом их не развести: на зуме 1 он нужен
 * двадцать, а на зуме 4 кружок разрастается до пятидесяти шести пикселей
 * и те же двадцать уводят «плюс» внутрь него — ровно та беда, ради которой
 * всё и затевалось. Вынос поэтому складывается из двух частей, каждая в своей
 * мере: `FOLD_OUT` мировой, этот зазор экранный. Воздух между кружками выходит
 * ровно девять пикселей на любом зуме.
 *
 * Пока «плюс» стоял прямо на краю узла, он накрывал кружок свёртки целиком
 * вместе с его площадью нажатия, и свернуть ветку у выделенного узла было
 * нельзя вовсе: щелчок всякий раз создавал ребёнка.
 */
const HANDLE_GAP = 16

/** Сколько ждать после последнего шага зума, прежде чем отпустить слой. */
const LAYER_MS = 180

/** Окошко миникарты. Размер задаётся здесь, а не в CSS: по нему идёт счёт. */
const MINI: Size = { w: 180, h: 120 }
/**
 * Выше этого числа узлов миникарта рисует блоки, а не узлы: на такой
 * плотности отдельные узлы всё равно сливаются, и структура документа
 * говорит больше, чем каша из волосяных штрихов.
 */
const MINI_DETAIL = 800

/**
 * Подсказка прилипания одной строкой пути. Выравнивание — просто линия через
 * всех, кто на ней стоит; интервал — планка с засечками ровно по зазору,
 * который она меряет, иначе её не отличить от линии выравнивания.
 */
function guidePath(g: Guide, tick: number): string {
	if (g.axis === 'x') {
		const d = `M${g.at} ${g.from}V${g.to}`
		return g.label === undefined
			? d
			: `${d}M${g.at - tick} ${g.from}h${tick * 2}M${g.at - tick} ${g.to}h${tick * 2}`
	}
	const d = `M${g.from} ${g.at}H${g.to}`
	return g.label === undefined
		? d
		: `${d}M${g.from} ${g.at - tick}v${tick * 2}M${g.to} ${g.at - tick}v${tick * 2}`
}

/** Плавный разгон и мягкое торможение. Дешевле пружины и не промахивается мимо цели. */
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/**
 * Сколько потомков прячет ветка — это число стоит на кружке свёрнутого узла.
 * Всё поддерево, а не только прямые дети: свёрнутая ветка прячет их всех,
 * и «3» при пятнадцати скрытых узлах обещало бы не то, что развернётся.
 */
/**
 * Цвет ветки, заданный руками, — ближайший вверх по дереву, считая и сам узел.
 *
 * Вверх, а не только на корне ветки: тогда «цвет ветки» работает на любой
 * глубине. Покрасили подветку — её дети следуют за ней, а остальная ветка
 * остаётся прежней.
 */
function handTone(n: Node): string | null {
	for (let p: Node | null = n; p; p = p.parent) {
		const sw = swatchOf(p.color)
		if (sw) return sw.stroke
	}
	return null
}

function hiddenCount(n: Node): number {
	let k = n.children.length
	for (const c of n.children) k += hiddenCount(c)
	return k
}

export class View {
	readonly host: HTMLElement
	private world: HTMLElement
	private svg: SVGSVGElement
	private decoLayer: SVGGElement
	private edgeLayer: SVGGElement
	private nodeLayer: HTMLElement
	private labelLayer: HTMLElement
	private titleLayer: HTMLElement

	private els = new Map<string, HTMLElement>()
	private paths = new Map<string, SVGPathElement>()
	/** Невидимая широкая копия ребра: по ней браузер сам ловит попадание курсора. */
	private hits = new Map<string, SVGPathElement>()
	private heads = new Map<string, SVGPathElement>()
	/** Дуги по внутренним ссылкам: пара узлов и линия между ними. */
	private xlinks: { from: Node; to: Node; key: string }[] = []
	private xpaths = new Map<string, SVGPathElement>()
	private labels = new Map<string, HTMLElement>()
	private handleLayer: HTMLElement
	/** Кружки сворачивания по uid узла: сторону им ставит кадр, а не `syncDom`. */
	private folds = new Map<string, HTMLElement>()
	private bendLayer: HTMLElement
	private bendEls: HTMLElement[] = []
	private bendAt: Pt[] = []
	private handles: HTMLElement[] = []
	/** Угловые ручки размера: они есть только у листка. */
	private grips: HTMLElement[] = []
	private handleOwner: Node | null = null
	private preview: SVGPathElement
	/** Контурный силуэт перетаскиваемого узла — как у Whimsical. */
	private ghost: HTMLElement
	/** Лист, которого ещё нет: показывается при наведении на «плюс» листка. */
	private sheet: HTMLElement
	private stub: SVGPathElement
	/** Черта, показывающая, между какими соседями встанет узел. */
	private dropLine: HTMLElement
	private cellBox: HTMLElement
	private marquee: HTMLElement
	selectedEdgeId: string | null = null
	/** Узлы, которые уезжают с экрана: доигрывают исчезновение и удаляются. */
	private dying: Node[] = []

	doc: Doc | null = null
	cam: Camera = { x: 0, y: 0, z: 1 }
	opts: LayoutOptions = { ...DEFAULTS }
	/** Оформление карты: карточки или ветки без рамок. */
	theme: 'card' | 'branch' | 'classic' = 'card'
	/** Шкура: светлая или тёмная бумага. Меняет только токены, не модель. */
	skin: Skin = 'dark'

	setSkin(s: Skin) {
		this.skin = s
		const app = this.host.parentElement ?? this.host
		app.classList.toggle('skin-dark', s === 'dark')
		app.classList.toggle('skin-light', s === 'light')
		this.geomDirty = true
		this.schedule()
	}

	/** Форма дерева: направление роста и вид связей. */
	setTreeShape(patch: { vertical?: boolean; lines?: 'curvy' | 'angular' }) {
		Object.assign(this.opts, patch)
		this.relayout(true)
	}

	setTheme(t: 'card' | 'branch' | 'classic') {
		this.theme = t
		this.host.classList.toggle('theme-branch', t === 'branch')
		this.host.classList.toggle('theme-classic', t === 'classic')
		// Текст без рамки занимает меньше места, поэтому и зазоры другие.
		// У classic зазор по вертикали ещё меньше: подпись сидит на ветке,
		// и лишний воздух разрывает её на отдельные строки.
		const bare = t !== 'card'
		this.opts.gapX = bare ? 72 : 56
		this.opts.gapY = t === 'classic' ? 8 : bare ? 12 : 20
		this.relayout(true)
	}

	private raf = 0
	private animT0 = 0
	private animating = false
	private camDirty = true
	/**
	 * Геометрия (позиции узлов и форма рёбер) живёт в мировых координатах внутри
	 * трансформированного контейнера. Поэтому панорама и зум её НЕ меняют —
	 * достаточно переписать один transform на .mm-world. Перерисовываем узлы и
	 * рёбра только когда они реально поехали: при анимации и после раскладки.
	 */
	private geomDirty = true

	/** Масштаб, в котором слой мира растрирован сейчас, и отложенное открепление. */
	private rasterZ = 1
	private release: ReturnType<typeof setTimeout> | null = null

	/** Смещения концов связей вдоль грани, пересчитанные вместе с геометрией. */
	private ports = new Map<string, [number, number]>()

	/**
	 * Геометрия и свёрнутость, запомненные по uid. При повторном разборе файла
	 * узлы — новые объекты, но место на экране у них то же: без этой памяти
	 * каждое нажатие клавиши в редакторе markdown сбрасывало бы анимацию
	 * и схлопнутые ветки.
	 */
	private memory = new Map<string, { ax: number; ay: number; aw: number; ah: number; alive: number }>()
	private collapsedUids = new Set<string>()

	/** Панель узла висит в экранных координатах, её надо двигать за камерой. */
	onCamera: (() => void) | null = null
	/** Нажали на заголовок схемы: её номер в документе и сам элемент. */
	onBlockMenu: ((i: number, el: HTMLElement) => void) | null = null
	/** Нажали точку заметки у заголовка блока. */
	onBlockNote: ((i: number, el: HTMLElement) => void) | null = null
	private guideLayer: SVGGElement
	private guidePaths: SVGPathElement[] = []
	private guideLabels: SVGTextElement[] = []

	private mini: HTMLElement
	private miniSvg: SVGSVGElement
	private miniShapes: SVGPathElement[] = []
	private miniFrame: HTMLElement
	/** Перевод мира в окошко и габариты содержимого — считаются после раскладки. */
	private miniFit: Fit | null = null
	private miniContent: Rect | null = null
	/** Показ миникарты: «авто» — когда содержимое не влезает в экран. */
	miniMode: 'auto' | 'on' | 'off' = 'auto'
	/**
	 * Размер холста. Рамке миникарты он нужен на каждом кадре камеры, а
	 * getBoundingClientRect на кадре — это принудительный layout, поэтому
	 * размер кешируется и обновляется наблюдателем.
	 */
	private hostSize: Size = { w: 0, h: 0 }

	constructor(host: HTMLElement) {
		this.host = host
		host.classList.add('mm-host')

		this.world = document.createElement('div')
		this.world.className = 'mm-world'

		this.svg = document.createElementNS(SVG_NS, 'svg')
		this.svg.setAttribute('class', 'mm-edges')
		this.decoLayer = document.createElementNS(SVG_NS, 'g')
		this.decoLayer.setAttribute('class', 'mm-deco')
		this.svg.appendChild(this.decoLayer)
		this.edgeLayer = document.createElementNS(SVG_NS, 'g')
		this.svg.appendChild(this.edgeLayer)

		this.preview = document.createElementNS(SVG_NS, 'path')
		this.preview.setAttribute('class', 'mm-preview')
		this.preview.style.display = 'none'
		this.edgeLayer.appendChild(this.preview)

		// Направляющие прилипания живут поверх связей: это подсказка на время
		// жеста, и перекрывать её схемой незачем.
		this.guideLayer = document.createElementNS(SVG_NS, 'g')
		this.guideLayer.setAttribute('class', 'mm-guides')
		this.svg.appendChild(this.guideLayer)

		this.nodeLayer = document.createElement('div')
		this.nodeLayer.className = 'mm-nodes'
		this.labelLayer = document.createElement('div')
		this.labelLayer.className = 'mm-labels'
		// Заголовки схем: свой слой, потому что по ним нажимают, а слой
		// подписей связей кликов не ловит.
		this.titleLayer = document.createElement('div')
		this.titleLayer.className = 'mm-titles'
		this.titleLayer.addEventListener('pointerdown', (e) => e.stopPropagation())
		this.titleLayer.addEventListener('click', (e) => {
			const t = e.target as HTMLElement
			// Пока имя правят, клик принадлежит полю ввода, а не меню.
			if (t.tagName === 'INPUT') return
			const el = t.closest('[data-block]') as HTMLElement | null
			if (!el) return
			// Точка заметки живёт внутри заголовка, поэтому разбирается первой:
			// иначе щелчок по ней открыл бы меню блока.
			if (t.classList.contains('mm-note-dot')) this.onBlockNote?.(Number(el.dataset.block), t)
			else this.onBlockMenu?.(Number(el.dataset.block), el)
		})
		this.bendLayer = document.createElement('div')
		this.bendLayer.className = 'mm-bends'

		this.handleLayer = document.createElement('div')
		this.handleLayer.className = 'mm-handles'
		for (const side of ['t', 'r', 'b', 'l']) {
			const h = document.createElement('div')
			h.className = 'mm-handle'
			h.dataset.side = side
			h.style.display = 'none'
			this.handleLayer.appendChild(h)
			this.handles.push(h)
		}
		for (const corner of ['tl', 'tr', 'br', 'bl']) {
			const g = document.createElement('div')
			g.className = 'mm-grip'
			g.dataset.corner = corner
			g.style.display = 'none'
			this.handleLayer.appendChild(g)
			this.grips.push(g)
		}

		this.stub = document.createElementNS(SVG_NS, 'path')
		this.stub.setAttribute('class', 'mm-stub')
		this.stub.style.display = 'none'
		this.edgeLayer.appendChild(this.stub)

		this.ghost = document.createElement('div')
		this.ghost.className = 'mm-ghost'
		this.ghost.style.display = 'none'
		// Предпросмотр — не призрак и не подсказка: это тот же `.mm-node`
		// с теми же стилями листка, и выглядеть он должен как настоящий лист,
		// а не как его тень (docs/sticky-whimsical.md, раздел 9).
		this.sheet = document.createElement('div')
		this.sheet.className = 'mm-node mm-sheet'
		this.sheet.dataset.kind = 'sticky'
		this.sheet.dataset.shape = 'rect'
		this.sheet.style.display = 'none'
		this.marquee = document.createElement('div')
		this.marquee.className = 'mm-marquee'
		this.marquee.style.display = 'none'
		host.appendChild(this.marquee)

		this.cellBox = document.createElement('div')
		this.cellBox.className = 'mm-cellbox'
		this.cellBox.style.display = 'none'
		this.dropLine = document.createElement('div')
		this.dropLine.className = 'mm-dropline'
		this.dropLine.style.display = 'none'
		this.handleLayer.append(this.ghost, this.sheet, this.dropLine, this.cellBox)

		// Ручки изгиба идут ПОД узлами: связь входит в узел, и её последняя
		// точка, оказавшись сверху, перехватывала бы нажатие по самому узлу.
		this.world.append(
			this.svg,
			this.labelLayer,
			this.bendLayer,
			this.titleLayer,
			this.nodeLayer,
			this.handleLayer
		)
		host.appendChild(this.world)

		// Миникарта лежит поверх мира и в экранных координатах: её не касается
		// ни трансформ камеры, ни пересборка схемы.
		this.mini = document.createElement('div')
		this.mini.className = 'mm-mini'
		this.mini.style.width = `${MINI.w}px`
		this.mini.style.height = `${MINI.h}px`
		this.miniSvg = document.createElementNS(SVG_NS, 'svg')
		this.miniSvg.setAttribute('class', 'mm-mini-shape')
		this.miniSvg.setAttribute('viewBox', `0 0 ${MINI.w} ${MINI.h}`)
		this.miniFrame = document.createElement('div')
		this.miniFrame.className = 'mm-mini-frame'
		this.mini.append(this.miniSvg, this.miniFrame)
		host.appendChild(this.mini)
		this.bindMini()

		this.hostSize = { w: host.clientWidth, h: host.clientHeight }
		new ResizeObserver(() => {
			this.hostSize = { w: host.clientWidth, h: host.clientHeight }
			this.camDirty = true
			this.schedule()
		}).observe(host)
	}

	// ───────────────────────── документ ──────────────────────────────────────

	/**
	 * Подменяет документ. `animate` — для живой правки markdown: элементы DOM
	 * переиспользуются по uid, узлы доезжают на новые места, а не моргают.
	 */
	setDoc(doc: Doc, animate = false) {
		// Позиции и свёрнутость прежнего документа: сейчас `this.doc` станет
		// новым, и спрашивать будет уже некого. Это единственное место, где
		// память нужна, — поэтому и записывается она здесь, а не каждый кадр.
		if (animate) this.remember()
		this.doc = doc
		this.handleOwner = null
		this.selectedEdgeId = null
		this.dying = []

		if (animate) {
			this.restore()
		} else {
			this.els.forEach((el) => el.remove())
			this.labels.forEach((el) => el.remove())
			this.paths.forEach((el) => el.remove())
			this.heads.forEach((el) => el.remove())
			this.hits.forEach((el) => el.remove())
			this.els.clear()
			this.labels.clear()
			this.paths.clear()
			this.hits.clear()
			this.heads.clear()
			this.memory.clear()
			this.collapsedUids.clear()
			this.selectedUids.clear()
			this.foundUids.clear()
		}
		this.syncDom()
		this.relayout(animate)
	}

	/** Переносит запомненные позиции и свёрнутость на свежеразобранные узлы. */
	private restore() {
		for (const b of this.doc?.blocks ?? []) {
			for (const n of b.nodes) {
				if (this.collapsedUids.has(n.uid)) n.collapsed = true
				const m = this.memory.get(n.uid)
				if (!m) continue
				n.ax = m.ax
				n.ay = m.ay
				n.aw = m.aw
				n.ah = m.ah
				n.alive = m.alive
			}
		}
	}

	/**
	 * Запомнить, где стояли узлы и что было свёрнуто. Зовётся из `setDoc`
	 * прямо перед подменой документа — там же, где `restore` это читает.
	 */
	private remember() {
		for (const n of this.allNodes()) {
			this.memory.set(n.uid, { ax: n.ax, ay: n.ay, aw: n.aw, ah: n.ah, alive: n.alive })
			if (n.collapsed) this.collapsedUids.add(n.uid)
			else this.collapsedUids.delete(n.uid)
		}
	}

	/*
	 * Видимые узлы и связи кадра.
	 *
	 * Оба списка спрашивают по нескольку раз за кадр: интерполяция, трансформы,
	 * порты, геометрия связей. Собирать их заново каждый раз — обход дерева
	 * и `Set` живых uid по каждому блоку на пустом месте, а состав меняется
	 * редко и всегда в одном месте: `syncDom` ходит ровно по тем же видимым
	 * узлам, он и сбрасывает кэш.
	 *
	 * Отсюда правило: свернули ветку, переразобрали файл, добавили узел —
	 * дальше идёт `relayout`, а он начинается с `syncDom`. Другого способа
	 * изменить состав видимого нет.
	 */
	private listNodes: Node[] | null = null
	private listEdges: { block: Block; edge: Edge }[] | null = null

	private allNodes(): Node[] {
		if (this.listNodes) return this.listNodes
		const out: Node[] = []
		for (const b of this.doc?.blocks ?? []) {
			if (b.kind === 'mindmap' && b.root) collectVisible(b.root, out)
			else for (const n of b.nodes) if (!n.dummy) out.push(n)
		}
		this.listNodes = out
		return out
	}

	private allEdges(): { block: Block; edge: Edge }[] {
		if (this.listEdges) return this.listEdges
		const out: { block: Block; edge: Edge }[] = []
		for (const b of this.doc?.blocks ?? []) {
			const live = new Set(
				b.kind === 'mindmap' && b.root ? collectVisible(b.root, []).map((n) => n.uid) : b.nodes.map((n) => n.uid)
			)
			for (const e of b.edges) {
				if (!live.has(e.from.uid) || !live.has(e.to.uid)) continue
				out.push({ block: b, edge: e })
			}
		}
		this.listEdges = out
		return out
	}

	/** Приводит DOM в соответствие с моделью: создаёт новое, помечает ушедшее. */
	private syncDom() {
		this.listNodes = null
		this.listEdges = null
		const seen = new Set<string>()

		for (const b of this.doc?.blocks ?? []) {
			const nodes = b.kind === 'mindmap' && b.root ? collectVisible(b.root, []) : b.nodes.filter((n) => !n.dummy)
			for (const n of nodes) {
				seen.add(n.uid)
				let el = this.els.get(n.uid)
				if (!el) {
					el = document.createElement('div')
					el.className = 'mm-node'
					el.dataset.id = n.uid
					const span = document.createElement('span')
					span.className = 'mm-text'
					el.appendChild(span)
					this.nodeLayer.appendChild(el)
					this.els.set(n.uid, el)
				}
				el.dataset.shape = n.shape
				el.dataset.kind = b.kind
				if (n.ganttTags?.includes('milestone')) el.dataset.shape = 'diamond'
				if (b.kind === 'mindmap') {
					el.style.setProperty('--branch', handTone(n) ?? branchColor(n.branch, this.skin))
					// Толщина подчёркивания в `classic` должна совпадать с толщиной
					// входящей ветки: это одна линия, и разнобой видно сразу.
					el.style.setProperty('--bw', `${classicWidth(n.depth)}px`)
				}
				// Стикер: бумага, чернила и ширина. Ширина идёт переменной,
				// а не инлайновым `width`, потому что замер его стирает —
				// и стирать должен, иначе высота считалась бы по прошлой
				// ширине; переменную из стилей он не трогает.
				if (b.kind === 'sticky') {
					const st = stickySwatch(b.color)
					el.style.setProperty('--sfill', st.fill)
					el.style.setProperty('--sink', st.ink)
					el.style.setProperty('--sw', `${b.width ?? STICKY_W.def}px`)
					// Высоту и кегль задают не всегда, и снимать их надо так же
					// явно, как ставить: узлы переиспользуются, и чужое значение
					// осталось бы висеть на листке, которому его не задавали.
					if (b.height) el.style.setProperty('--sh', `${b.height}px`)
					else el.style.removeProperty('--sh')
					const sz = b.size === undefined ? undefined : stickySize(b.size)
					if (sz) {
						el.style.setProperty('--sfs', `${sz.fs}px`)
						el.style.setProperty('--slh', `${sz.lh}px`)
					} else {
						el.style.removeProperty('--sfs')
						el.style.removeProperty('--slh')
					}
				}
				const sw = swatchOf(n.color)
				if (sw) {
					el.dataset.color = '1'
					el.style.setProperty('--nfill', sw.fill)
					el.style.setProperty('--nstroke', sw.stroke)
				} else if (el.dataset.color) {
					delete el.dataset.color
					el.style.removeProperty('--nfill')
					el.style.removeProperty('--nstroke')
				}
				// Глубина красит только mindmap: в схеме depth — это номер слоя,
				// и красить по нему значило бы придумывать смысл, которого нет.
				if (b.kind === 'mindmap') el.dataset.depth = String(Math.min(n.depth, 6))
				else delete el.dataset.depth
				// Шапку таблицы отличает только номер строки: стилям больше
				// неоткуда узнать, что эта клетка в нулевой.
				if (b.kind === 'table') el.dataset.row = String(n.lane ?? 0)
				else delete el.dataset.row
				// Галочка — отдельный элемент перед текстом: по ней кликают,
				// а текст остаётся непрозрачным для мыши.
				const wantBox = n.checked !== undefined
				let box = el.querySelector('.mm-box') as HTMLElement | null
				if (wantBox && !box) {
					box = document.createElement('span')
					box.className = 'mm-box'
					el.insertBefore(box, el.firstChild)
				} else if (!wantBox && box) {
					box.remove()
					box = null
				}
				if (box) box.dataset.on = n.checked ? '1' : '0'

				const span = this.textOf(el)
				// У встроенного документа источник не в узле: в узле ссылка,
				// а показывается то, что по ней нашлось. Иначе перерисовка
				// не случалась бы при смене самого документа.
				const src = b.kind === 'sticky' && b.embed ? `\u0000embed:${b.embedText ?? ''}` : n.text
				if (span.dataset.src !== src) {
					span.dataset.src = src
					// В коде разметки нет: звёздочка там звёздочка, а не курсив.
					if (b.kind === 'code') span.textContent = n.text
					// Тело стикера — кусок документа, а не подпись: в нём
					// значат и заголовок, и вложенный список.
					else if (b.kind === 'sticky') span.innerHTML = stickyBody(b, n)
					else span.innerHTML = renderInline(n.text)
					// Размер узла считается замером, а картинка приходит позже
					// сети: без повторной раскладки узел так и остался бы
					// размером с пустое место под неё.
					for (const img of span.querySelectorAll('img')) {
						img.addEventListener('load', () => this.relayout(true), { once: true })
					}
				}
				// «Показать целиком» — настоящая кнопка внутри листа: по ней
				// нажимают, и отличить нажатие по псевдоэлементу от нажатия
				// по самому стикеру было бы нечем. Видна она только когда
				// текст обрезан, и решает это стиль, а не эта ветка.
				if (b.kind === 'sticky' && !el.querySelector('.mm-more')) {
					const more = document.createElement('span')
					more.className = 'mm-more'
					more.contentEditable = 'false'
					more.textContent = 'показать целиком'
					el.appendChild(more)
				}

				// Кружок сворачивания — тоже настоящий элемент, и по той же
				// причине, что галочка: нажатие по псевдоэлементу приходит
				// на сам узел, и отличить его от нажатия по узлу нечем.
				const wantFold = b.kind === 'mindmap' && n.children.length > 0
				let fold = el.querySelector('.mm-fold') as HTMLElement | null
				if (wantFold && !fold) {
					fold = document.createElement('span')
					fold.className = 'mm-fold'
					// Внутри contenteditable-узла кружок иначе попал бы
					// в правимое содержимое и уехал бы вместе с текстом.
					fold.contentEditable = 'false'
					el.appendChild(fold)
					this.folds.set(n.uid, fold)
				} else if (!wantFold && fold) {
					fold.remove()
					this.folds.delete(n.uid)
					fold = null
				}
				// Сторона кружка — не здесь: `n.side` проставляет раскладка,
				// а `syncDom` идёт до неё. Писать сторону тут значило бы
				// отставать на один проход, и на первой же отрисовке кружки
				// левой половины двусторонней карты висели бы справа.
				if (fold) fold.textContent = n.collapsed ? String(hiddenCount(n)) : '−'

				el.classList.toggle('mm-multiline', n.text.includes('\n'))
				el.classList.toggle('mm-collapsed', n.collapsed && n.children.length > 0)
				el.classList.toggle('mm-haskids', n.children.length > 0)
			}
		}

		for (const [id, el] of this.els) {
			if (seen.has(id)) continue
			el.remove()
			this.els.delete(id)
			this.folds.delete(id)
		}

		this.collectXlinks()

		const edges = this.allEdges()
		const seenE = new Set<string>()
		for (const { block, edge } of edges) {
			seenE.add(edge.uid)
			if (!this.paths.has(edge.uid)) {
				const p = document.createElementNS(SVG_NS, 'path')
				p.setAttribute('class', 'mm-edge')
				this.edgeLayer.appendChild(p)
				this.paths.set(edge.uid, p)
			}
			// Рёбра карты не выделяются: они целиком задаются вложенностью списка.
			if (block.kind !== 'mindmap' && !this.hits.has(edge.uid)) {
				const hp = document.createElementNS(SVG_NS, 'path')
				hp.setAttribute('class', 'mm-edge-hit')
				hp.dataset.edge = edge.uid
				this.edgeLayer.appendChild(hp)
				this.hits.set(edge.uid, hp)
			}
			this.paths.get(edge.uid)!.dataset.style = edge.style
			if (edge.arrow && !this.heads.has(edge.uid)) {
				const h = document.createElementNS(SVG_NS, 'path')
				h.setAttribute('class', 'mm-head')
				this.edgeLayer.appendChild(h)
				this.heads.set(edge.uid, h)
			}
			if (edge.label) {
				let l = this.labels.get(edge.uid)
				if (!l) {
					l = document.createElement('div')
					l.className = 'mm-label'
					l.dataset.edge = edge.uid
					this.labelLayer.appendChild(l)
					this.labels.set(edge.uid, l)
				}
				if (l.textContent !== edge.label) l.textContent = edge.label
			}
		}
		for (const [id, p] of this.paths) {
			if (seenE.has(id)) continue
			p.remove()
			this.paths.delete(id)
			this.hits.get(id)?.remove()
			this.hits.delete(id)
			this.heads.get(id)?.remove()
			this.heads.delete(id)
			this.labels.get(id)?.remove()
			this.labels.delete(id)
		}
	}

	/**
	 * Замер размеров: сначала пишем весь текст, потом читаем все размеры.
	 * Один форсированный пересчёт на всю схему вместо одного на узел.
	 */
	/**
	 * Внутренний span узла, восстановленный, если его не стало.
	 *
	 * В правке узел — contenteditable, и браузер вправе снести вложенный
	 * элемент: выделили всё, набрали заново — и `.mm-text` исчез вместе
	 * с выделенным. Дальше любая пересборка падала на обращении к нему,
	 * раскладка обрывалась на середине, а узлы оставались там, где стояли
	 * до неё, — и налезали друг на друга.
	 */
	private textOf(el: HTMLElement): HTMLElement {
		let span = el.querySelector('.mm-text') as HTMLElement | null
		if (!span) {
			// Галочку задачи и кружок сворачивания сохраняем, набранный в узел
			// голый текст выбрасываем: он уже перенесён в модель, а здесь
			// остался бы вторым экземпляром.
			const box = el.querySelector('.mm-box')
			const fold = el.querySelector('.mm-fold')
			span = document.createElement('span')
			span.className = 'mm-text'
			el.replaceChildren(...(box ? [box] : []), span, ...(fold ? [fold] : []))
		}
		return span
	}

	/**
	 * Автоподбор кегля листков. Зовётся из `measure` между сбросом размеров
	 * и замером: ширина к этому времени снята до стилевой (`--sw`), значит
	 * текст переносится ровно там, где перенесётся на экране.
	 *
	 * Подбирается только листку, у которого есть коробка (`h=`) и не выбран
	 * кегль рукой (`size=`). Без коробки подбирать не из чего: высота такого
	 * листка и так по тексту, и подошла бы любая ступень, в том числе
	 * самая крупная — лист из одного слова набрало бы заголовком.
	 *
	 * На время замера снимается `min-height`: с ним `offsetHeight` вернул бы
	 * высоту коробки, а не текста, и всякая ступень выглядела бы влезшей.
	 */
	private fitStickies() {
		for (const b of this.doc?.blocks ?? []) {
			if (b.kind !== 'sticky' || b.size !== undefined || !b.height) continue
			const n = b.nodes[0]
			const el = n && this.els.get(n.uid)
			if (!el) continue
			el.style.minHeight = '0'
			const size = fitSize(b.height, (step) => {
				el.style.setProperty('--sfs', `${step.fs}px`)
				el.style.setProperty('--slh', `${step.lh}px`)
				return el.offsetHeight
			})
			// Снимаем инлайновый ноль: высоту коробки снова держат стили.
			el.style.minHeight = ''
			el.style.setProperty('--sfs', `${size.fs}px`)
			el.style.setProperty('--slh', `${size.lh}px`)
		}
	}

	private measure() {
		const nodes = this.allNodes()
		for (const n of nodes) {
			const el = this.els.get(n.uid)
			if (!el) continue
			el.style.width = ''
			el.style.height = ''
		}
		this.fitStickies()
		for (const n of nodes) {
			const el = this.els.get(n.uid)
			if (!el) continue
			// offsetWidth целочисленный и усекает дробь: при 73.4px вернёт 73,
			// и зафиксированная ширина обрежет текст на перенос. Берём с запасом.
			//
			// Кроме листка: его ширина не меряется, а задана — `--sw` и `max-width`
			// держат её ровно, и запас в пиксель тут ничего не спасает, зато сдвигает
			// кромку. А на кромке листка стоит слишком многое: зазор до соседа,
			// прилипание, место для «плюса». Пиксель, прибавленный тексту, съедал
			// у соседа целый шаг поиска — замерено на холсте.
			n.w = el.offsetWidth + (el.dataset.kind === 'sticky' ? 0 : 1)
			n.h = el.offsetHeight
		}
		for (const n of nodes) {
			const el = this.els.get(n.uid)
			if (!el) continue
			el.style.width = `${n.w}px`
			el.style.height = `${n.h}px`
		}
	}

	/** Пересчитывает раскладку всех блоков и запускает анимацию перехода. */
	relayout(animate = true, remeasure = true) {
		if (!this.doc) return
		this.syncDom()
		// Во время перетаскивания размеры не меняются — замер можно пропустить,
		// а это единственное место в кадре, которое форсирует пересчёт стилей.
		if (remeasure) this.measure()

		let cursorY = 0
		for (const b of this.doc.blocks) {
			let r: Rect
			if (b.kind === 'mindmap') r = layoutTidy(b, this.opts)
			else if (b.kind === 'sequence') r = layoutSequence(b)
			else if (b.kind === 'gantt') r = layoutGantt(b)
			else if (b.kind === 'board') r = layoutBoard(b)
			else if (b.kind === 'table') r = layoutTable(b)
			else if (b.kind === 'code') r = layoutCode(b)
			else if (b.kind === 'sticky') r = layoutSticky(b)
			else if (b.lanes?.length) {
				// Схема с дорожками: колонки считаются как слои графа,
				// а строки берутся из дорожек — это и есть swimlane.
				assignFlowColumns(b)
				r = layoutBoard(b)
			} else r = layoutLayered(b, this.opts)
			// Блок со своим местом выпадает из столбца: он стоит там, где его
			// поставили, и следующий блок не должен его обходить — иначе
			// отодвинутый вбок стикер оставлял бы в столбце дыру своей высоты.
			const free = b.at
			b.ox = -r.x + (free ? free.x : 0)
			b.oy = (free ? free.y : cursorY) - r.y
			for (const n of b.nodes) {
				n.x += b.ox
				n.y += b.oy
			}
			for (const e of b.edges) {
				for (const p of e.bend) {
					p.x += b.ox
					p.y += b.oy
				}
			}
			for (const c of b.cells ?? []) {
				c.x += b.ox
				c.y += b.oy
			}
			if (b.timeStart !== undefined) b.ganttX0 = b.ox
			shiftDeco(b.deco, b.ox, b.oy)
			b.bounds = { x: free ? free.x : 0, y: free ? free.y : cursorY, w: r.w, h: r.h }
			if (!free) cursorY += r.h + BLOCK_GAP
		}

		// Гант сам назначает размеры: ширина полосы это длительность, а не текст.
		// measure() уже записал в DOM ширину по тексту, поэтому перезаписываем.
		for (const b of this.doc.blocks) {
			if (b.kind !== 'gantt') continue
			for (const n of b.nodes) {
				const el = this.els.get(n.uid)
				if (!el) continue
				el.style.width = `${n.w}px`
				el.style.height = `${n.h}px`
			}
		}

		// Стикер выше предела обрезается, и об этом надо сказать: без метки
		// обрез выглядел бы как потерянный текст. Спрашиваем сам браузер —
		// после записи высоты `scrollHeight` и есть полная высота текста.
		for (const b of this.doc.blocks) {
			if (b.kind !== 'sticky') continue
			const n = b.nodes[0]
			const el = n && this.els.get(n.uid)
			if (!el) continue
			el.style.height = `${n.h}px`
			if (el.scrollHeight > el.clientHeight + 1) el.dataset.clip = '1'
			else delete el.dataset.clip
		}

		this.paintDeco()
		this.paintTitles()
		this.resizeEdgeSurface(cursorY)
		this.buildMini()

		const nodes = this.allNodes()
		for (const n of nodes) {
			n.sx = n.ax
			n.sy = n.ay
			n.sw = n.alive === 0 ? 0 : n.aw
			n.sh = n.alive === 0 ? 0 : n.ah
			n.sAlive = n.alive
			n.aw = n.w
			n.ah = n.h
		}

		if (!animate) {
			for (const n of nodes) {
				n.ax = n.x
				n.ay = n.y
				n.alive = 1
			}
			this.dying = []
			this.geomDirty = true
			this.paintOnce()
			return
		}
		this.animT0 = performance.now()
		this.animating = true
		this.geomDirty = true
		this.schedule()
	}

	/**
	 * Слою рёбер нужен настоящий размер: у svg нулевой ширины браузер не рисует
	 * ничего, сколько ему ни ставь overflow: visible. Поле PAD даёт запас под
	 * отрицательные координаты, группа внутри сдвинута на столько же обратно.
	 */
	private resizeEdgeSurface(contentH: number) {
		const PAD = 2000
		const b = this.contentBounds()
		const w = (b ? b.x + b.w : 0) + PAD * 2
		const h = Math.max(contentH, b ? b.y + b.h : 0) + PAD * 2
		this.svg.style.left = `${-PAD}px`
		this.svg.style.top = `${-PAD}px`
		this.svg.style.width = `${Math.ceil(w)}px`
		this.svg.style.height = `${Math.ceil(h)}px`
		this.edgeLayer.setAttribute('transform', `translate(${PAD},${PAD})`)
		this.decoLayer.setAttribute('transform', `translate(${PAD},${PAD})`)
		// Направляющие живут в том же сдвинутом слое. Без этой строки они
		// рисовались в двух тысячах пикселей от схемы — то есть за экраном:
		// прилипание работало, а линии, которые объясняют, по чему оно
		// произошло, никто ни разу не видел.
		this.guideLayer.setAttribute('transform', `translate(${PAD},${PAD})`)
	}

	/**
	 * Украшения перерисовываются целиком при каждой раскладке: их немного
	 * (линии жизни, полосы секций, деления шкалы), и сверять их по одному
	 * вышло бы дороже, чем просто создать заново.
	 */
	private paintDeco() {
		this.decoLayer.textContent = ''
		for (const b of this.doc?.blocks ?? []) {
			for (const d of b.deco) {
				let el: SVGElement
				if (d.kind === 'vline' || d.kind === 'hline') {
					el = document.createElementNS(SVG_NS, 'line')
					const [x1, y1, x2, y2] =
						d.kind === 'vline' ? [d.x, d.y1, d.x, d.y2] : [d.x1, d.y, d.x2, d.y]
					el.setAttribute('x1', String(x1))
					el.setAttribute('y1', String(y1))
					el.setAttribute('x2', String(x2))
					el.setAttribute('y2', String(y2))
					el.setAttribute('class', d.dashed ? 'mm-d-line dashed' : 'mm-d-line')
				} else if (d.kind === 'band' || d.kind === 'frame') {
					el = document.createElementNS(SVG_NS, 'rect')
					el.setAttribute('x', String(d.x))
					el.setAttribute('y', String(d.y))
					el.setAttribute('width', String(Math.max(0, d.w)))
					el.setAttribute('height', String(Math.max(0, d.h)))
					el.setAttribute('rx', '6')
					el.setAttribute('class', d.kind === 'frame' ? 'mm-d-frame' : `mm-d-band ${d.tone ?? 'even'}`)
				} else if (d.kind === 'path') {
					el = document.createElementNS(SVG_NS, 'path')
					el.setAttribute('d', smoothPath(d.pts))
					el.setAttribute('class', d.accent ? 'mm-d-path accent' : 'mm-d-path')
				} else if (d.kind === 'dot') {
					el = document.createElementNS(SVG_NS, 'circle')
					el.setAttribute('cx', String(d.x))
					el.setAttribute('cy', String(d.y))
					el.setAttribute('r', String(d.r))
					el.setAttribute('class', 'mm-d-dot')
				} else {
					el = document.createElementNS(SVG_NS, 'text')
					el.setAttribute('x', String(d.x))
					el.setAttribute('y', String(d.y))
					el.setAttribute('text-anchor', d.anchor ?? 'start')
					el.setAttribute('class', d.dim ? 'mm-d-text dim' : 'mm-d-text')
					el.textContent = d.text
				}
				this.decoLayer.appendChild(el)
			}
		}
	}

	/**
	 * Заголовки схем над их габаритами.
	 *
	 * В модели они были с самого начала, но на холсте их не рисовали — и на
	 * документе из девяти схем было не понять, где какая. Заодно заголовок
	 * служит местом, откуда открывается меню блока: раньше свойства схемы
	 * висели в панели узла только потому, что другого места не было.
	 */
	private paintTitles() {
		this.titleLayer.textContent = ''
		this.doc?.blocks.forEach((b, i) => {
			if (!b.title) return
			// Имя стикера без своего `##` взято из первой строки тела — и над
			// телом оно было бы эхом той же строки. Подпись получает только
			// стикер, которому заголовок написали отдельно.
			if (b.kind === 'sticky' && b.srcTitle < 0) return
			const el = document.createElement('div')
			el.className = 'mm-title'
			el.dataset.block = String(i)
			el.dataset.x = b.bounds.x.toFixed(1)
			el.dataset.y = b.bounds.y.toFixed(1)
			el.textContent = b.title
			// Точка — весь след заметки на холсте. Показывать текст рядом
			// со схемой значило бы отдать ему место, которого у схемы нет;
			// точка говорит «здесь ещё написано» и ничего не занимает.
			if (b.note) {
				const dot = document.createElement('span')
				dot.className = 'mm-note-dot'
				dot.title = 'Заметка'
				el.appendChild(dot)
			}
			this.titleLayer.appendChild(el)
		})
		this.scaleTitles()
	}

	/**
	 * Заголовок держит экранный размер: читать его нужнее всего как раз
	 * на общем плане, где схема ужата до штрихов, а подпись вместе с ней
	 * превратилась бы в два пикселя. Деление на масштаб — тот же приём, что
	 * у ручек и направляющих.
	 *
	 * Зовётся только при смене масштаба: от панорамы заголовок едет сам,
	 * вместе со всем миром.
	 */
	private scaleTitles() {
		const k = 1 / this.cam.z
		for (const el of this.titleLayer.children as HTMLCollectionOf<HTMLElement>) {
			// Подъём на свою высоту стоит ПОСЛЕ `scale`, то есть считается
			// в экранных пикселях: иначе высота подписи прибавлялась бы
			// в мировых, и на приближении подпись сползала бы на схему.
			el.style.transform = `translate3d(${el.dataset.x}px, ${el.dataset.y}px, 0) scale(${k.toFixed(3)}) translateY(-100%) translateY(-${TITLE_GAP}px)`
		}
	}

	// ───────────────────────── камера ────────────────────────────────────────

	setCamera(c: Partial<Camera>) {
		Object.assign(this.cam, c)
		this.camDirty = true
		this.schedule()
	}

	panBy(dx: number, dy: number) {
		this.cam.x += dx
		this.cam.y += dy
		this.camDirty = true
		this.schedule()
	}

	zoomAt(screenX: number, screenY: number, factor: number) {
		const z = Math.min(4, Math.max(0.08, this.cam.z * factor))
		const k = z / this.cam.z
		// Камера живёт в координатах холста, а точка приходит в координатах
		// окна. Пока холст начинался с левого края, разница была нулевой;
		// с панелью документов слева она равна её ширине, и без этого
		// вычитания зум уезжал бы в сторону тем сильнее, чем шире панель.
		const r = this.host.getBoundingClientRect()
		const x = screenX - r.left
		const y = screenY - r.top
		this.cam.x = x - (x - this.cam.x) * k
		this.cam.y = y - (y - this.cam.y) * k
		this.cam.z = z
		this.camDirty = true
		this.schedule()
	}

	/**
	 * Линии выравнивания и метки интервала на время переноса. Пустой список —
	 * убрать все.
	 */
	setGuides(guides: Guide[]) {
		const layer = this.guideLayer
		while (this.guidePaths.length > guides.length) this.guidePaths.pop()!.remove()
		while (this.guidePaths.length < guides.length) {
			const p = document.createElementNS(SVG_NS, 'path')
			layer.appendChild(p)
			this.guidePaths.push(p)
		}
		const labelled = guides.filter((g) => g.label !== undefined)
		while (this.guideLabels.length > labelled.length) this.guideLabels.pop()!.remove()
		while (this.guideLabels.length < labelled.length) {
			const t = document.createElementNS(SVG_NS, 'text')
			t.setAttribute('class', 'mm-space-label')
			layer.appendChild(t)
			this.guideLabels.push(t)
		}

		// Засечки и подпись — подсказка экрана, а не часть рисунка, поэтому их
		// размер делится на зум: так же, как у ручек узла.
		const k = 1 / this.cam.z
		let li = 0
		for (let i = 0; i < guides.length; i++) {
			const g = guides[i]!
			const el = this.guidePaths[i]!
			const label = g.label
			const space = label !== undefined
			// Метка отступает от края узла на экранные восемь пикселей: вплотную
			// она сливается с рамкой, а в мировых единицах отступ менялся бы с зумом.
			const at = space ? g.at + 8 * k : g.at
			el.setAttribute('class', space ? 'mm-space' : 'mm-guide')
			el.setAttribute('d', guidePath({ ...g, at }, 4 * k))
			if (label === undefined) continue
			const t = this.guideLabels[li++]!
			const mid = (g.from + g.to) / 2
			const flat = g.axis === 'y'
			t.setAttribute('x', (flat ? mid : at + 6 * k).toFixed(1))
			t.setAttribute('y', (flat ? at + 13 * k : mid).toFixed(1))
			t.setAttribute('text-anchor', flat ? 'middle' : 'start')
			t.setAttribute('dominant-baseline', flat ? 'auto' : 'middle')
			t.style.fontSize = `${(11 * k).toFixed(2)}px`
			t.textContent = label
		}
	}

	/**
	 * Довести прямоугольник до экрана: если он за краем, камера переезжает
	 * ровно настолько, чтобы он оказался внутри. Камеру, которая и так его
	 * показывает, не трогаем — рывок без причины хуже, чем его отсутствие.
	 */
	reveal(r: Rect, pad = 80) {
		const host = this.host.getBoundingClientRect()
		const x0 = r.x * this.cam.z + this.cam.x
		const y0 = r.y * this.cam.z + this.cam.y
		const x1 = (r.x + r.w) * this.cam.z + this.cam.x
		const y1 = (r.y + r.h) * this.cam.z + this.cam.y
		let dx = 0
		let dy = 0
		if (x0 < pad) dx = pad - x0
		else if (x1 > host.width - pad) dx = Math.max(host.width - pad - x1, pad - x0)
		if (y0 < pad) dy = pad - y0
		else if (y1 > host.height - pad) dy = Math.max(host.height - pad - y1, pad - y0)
		if (dx || dy) this.panBy(dx, dy)
	}

	screenToWorld(sx: number, sy: number) {
		const r = this.host.getBoundingClientRect()
		return { x: (sx - r.left - this.cam.x) / this.cam.z, y: (sy - r.top - this.cam.y) / this.cam.z }
	}

	contentBounds(): Rect | null {
		return union(this.allNodes().map((n) => ({ x: n.x, y: n.y, w: n.w, h: n.h })))
	}

	/** Вписать содержимое — всё или один переданный прямоугольник. */
	/**
	 * Вернуть камеру на место. Нужно показу: он уводит камеру по блокам,
	 * а выйдя из него, человек должен увидеть документ там же, где оставил.
	 */
	setCam(c: Camera) {
		this.cam = { ...c }
		this.camDirty = true
		this.schedule()
	}

	zoomToFit(padding = 64, only?: Rect | null) {
		const b = only ?? this.contentBounds()
		if (!b || b.w <= 0 || b.h <= 0) return
		const r = this.host.getBoundingClientRect()
		const z = Math.min(2, Math.min((r.width - padding * 2) / b.w, (r.height - padding * 2) / b.h))
		this.cam.z = Math.max(0.08, z)
		this.cam.x = r.width / 2 - (b.x + b.w / 2) * this.cam.z
		this.cam.y = r.height / 2 - (b.y + b.h / 2) * this.cam.z
		this.camDirty = true
		this.schedule()
	}

	// ───────────────────────── миникарта ─────────────────────────────────────

	setMinimap(mode: 'auto' | 'on' | 'off') {
		this.miniMode = mode
		this.camDirty = true
		this.schedule()
	}

	/** Узлы блока так, как их видно: свёрнутая ветка свёрнута и в окошке. */
	private miniRects(b: Block): Rect[] {
		const out: Node[] = []
		if (b.kind === 'mindmap' && b.root) collectVisible(b.root, out)
		else for (const n of b.nodes) if (!n.dummy) out.push(n)
		return out.map((n) => ({ x: n.x, y: n.y, w: n.w, h: n.h }))
	}

	/** Пересобрать схему в окошке. Зовётся после раскладки, а не на кадре. */
	private buildMini() {
		const blocks = this.doc?.blocks ?? []
		this.miniContent = this.contentBounds()
		this.camDirty = true
		if (!this.miniContent) {
			this.miniFit = null
			this.setMiniShapes([])
			return
		}
		const t = fit(this.miniContent, MINI)
		this.miniFit = t
		const total = blocks.reduce((s, b) => s + b.nodes.length, 0)
		this.setMiniShapes(blocks.map((b) => rectPath(total > MINI_DETAIL ? [b.bounds] : this.miniRects(b), t)))
	}

	private setMiniShapes(paths: string[]) {
		while (this.miniShapes.length > paths.length) this.miniShapes.pop()!.remove()
		while (this.miniShapes.length < paths.length) {
			const p = document.createElementNS(SVG_NS, 'path')
			p.setAttribute('class', 'mm-mini-block')
			this.miniSvg.appendChild(p)
			this.miniShapes.push(p)
		}
		paths.forEach((d, i) => this.miniShapes[i]!.setAttribute('d', d))
	}

	/** Рамка видимого куска — всё, что считается при движении камеры. */
	private paintMini() {
		const t = this.miniFit
		const content = this.miniContent
		const show =
			!!t &&
			!!content &&
			this.miniMode !== 'off' &&
			this.hostSize.w > 0 &&
			(this.miniMode === 'on' || !fitsScreen(content, this.hostSize, this.cam.z))
		this.mini.classList.toggle('on', show)
		if (!show || !t) return
		const r = toBox(viewRect(this.cam, this.hostSize), t)
		this.miniFrame.style.transform = `translate3d(${r.x.toFixed(1)}px, ${r.y.toFixed(1)}px, 0)`
		this.miniFrame.style.width = `${Math.max(3, r.w).toFixed(1)}px`
		this.miniFrame.style.height = `${Math.max(3, r.h).toFixed(1)}px`
	}

	private bindMini() {
		// Клик — прыжок камерой, тяга — панорама: прицел один и тот же.
		const jump = (e: PointerEvent) => {
			const t = this.miniFit
			if (!t) return
			const b = this.mini.getBoundingClientRect()
			this.setCamera(camFor(e.clientX - b.left, e.clientY - b.top, t, this.hostSize, this.cam.z))
		}
		this.mini.addEventListener('pointerdown', (e) => {
			// Иначе жест достанется холсту и станет панорамой или рамкой выделения.
			e.stopPropagation()
			e.preventDefault()
			this.mini.setPointerCapture(e.pointerId)
			jump(e)
		})
		this.mini.addEventListener('pointermove', (e) => {
			if (this.mini.hasPointerCapture(e.pointerId)) jump(e)
		})
		this.mini.addEventListener('pointerup', (e) => this.mini.releasePointerCapture(e.pointerId))
		// Колесо над окошком — не зум холста в точку, которой под ним нет.
		this.mini.addEventListener('wheel', (e) => e.stopPropagation())
	}

	// ───────────────────────── отрисовка ─────────────────────────────────────

	private schedule() {
		if (this.raf) return
		this.raf = requestAnimationFrame(() => {
			this.raf = 0
			this.frame()
		})
	}

	private frame() {
		if (this.animating) {
			const t = Math.min(1, (performance.now() - this.animT0) / ANIM_MS)
			const e = ease(t)
			for (const n of this.allNodes()) {
				n.ax = lerp(n.sx, n.x, e)
				n.ay = lerp(n.sy, n.y, e)
				n.alive = lerp(n.sAlive, 1, e)
			}
			for (const n of this.dying) n.alive = lerp(n.sAlive, 0, e)
			this.geomDirty = true
			if (t >= 1) {
				this.animating = false
				this.dying = []
			}
		}

		this.paintOnce()

		if (this.animating) this.schedule()
	}

	/**
	 * Закрепить слой мира на время, пока меняется масштаб, и отпустить, когда
	 * перестал.
	 *
	 * `will-change: transform` держит слой растрированным один раз и дальше
	 * просто растягивает готовую картинку. Пока зум идёт, это ровно то, что
	 * нужно: перерисовывать содержимое на каждый щелчок колеса дорого. Но
	 * оставить закрепление насовсем значит смотреть на растянутый растр: при
	 * четырёхкратном приближении граница шириной в пиксель размазывается
	 * в шесть, а стрелки идут ступеньками. Поэтому через миг после остановки
	 * закрепление снимается, и браузер перерисовывает слой в текущем масштабе.
	 *
	 * Панорамы это не касается: растр от сдвига не меняется, и трогать слой
	 * из-за неё незачем.
	 */
	private holdLayer() {
		this.world.style.willChange = 'transform'
		if (this.release) clearTimeout(this.release)
		this.release = setTimeout(() => {
			this.world.style.willChange = ''
			this.release = null
		}, LAYER_MS)
	}

	private paintOnce() {
		if (this.camDirty) {
			if (this.cam.z !== this.rasterZ) {
				this.rasterZ = this.cam.z
				this.holdLayer()
				this.scaleTitles()
			}
			this.world.style.transform = `translate3d(${this.cam.x}px, ${this.cam.y}px, 0) scale(${this.cam.z})`
			// Точечная сетка живёт в экранных координатах, поэтому её, в отличие
			// от содержимого, двигать приходится руками. Полшага назад — потому
			// что точка стоит в середине своей клетки: без этого сдвига точки
			// пришлись бы на 12, 36, 60, и прилипание к шагу 24 попадало бы
			// ровно между ними.
			const step = GRID * this.cam.z
			this.host.style.backgroundSize = `${step}px ${step}px`
			this.host.style.backgroundPosition = `${this.cam.x - step / 2}px ${this.cam.y - step / 2}px`
			this.camDirty = false
			this.positionHandles()
			this.positionBends()
			this.paintMini()
			this.onCamera?.()
		}
		if (!this.geomDirty) return
		this.geomDirty = false

		for (const n of this.allNodes()) {
			const el = this.els.get(n.uid)
			if (!el) continue
			const s = 0.72 + 0.28 * n.alive
			el.style.transform = `translate3d(${n.ax.toFixed(1)}px, ${n.ay.toFixed(1)}px, 0) scale(${s.toFixed(3)})`
			el.style.opacity = n.alive < 1 ? n.alive.toFixed(2) : ''
			// Кружок сворачивания висит с той стороны, куда растут дети, —
			// а её знает только что отработавшая раскладка.
			const fold = this.folds.get(n.uid)
			if (fold) {
				fold.dataset.side = this.opts.vertical ? (n.side === 1 ? 'b' : 't') : n.side === 1 ? 'r' : 'l'
			}
		}
		for (const n of this.dying) {
			const el = this.els.get(n.uid)
			if (!el) continue
			el.style.opacity = n.alive.toFixed(2)
		}

		this.positionHandles()

		// Порты считаются разом по всем связям схем: смещение каждого конца
		// зависит от того, сколько соседей упирается в ту же грань.
		const flow: Edge[] = []
		for (const { block, edge } of this.allEdges()) {
			if (block.kind !== 'mindmap' && block.kind !== 'sequence') flow.push(edge)
		}
		this.ports = edgePorts(flow)

		/** Ломаные связей схем — по ним ищутся пересечения, когда все готовы. */
		const shapes: { uid: string; pts: Pt[] }[] = []

		for (const { block, edge } of this.allEdges()) {
			const p = this.paths.get(edge.uid)
			if (!p) continue
			if (block.kind === 'sequence') {
				const g = sequenceGeom(block, edge)
				const d = edge.selfLoop
					? `M${g.x1},${g.y - 10}h${g.selfW}v20h${-g.selfW}`
					: `M${g.x1},${g.y}H${g.x2}`
				p.setAttribute('d', d)
				this.hits.get(edge.uid)?.setAttribute('d', d)
				const h = this.heads.get(edge.uid)
				if (h) {
					const tipX = edge.selfLoop ? g.x1 : g.x2
					const ang = edge.selfLoop ? 180 : g.x2 > g.x1 ? 0 : 180
					h.setAttribute('d', arrowHead({ x: tipX, y: edge.selfLoop ? g.y + 10 : g.y }, ang))
				}
				const l = this.labels.get(edge.uid)
				if (l) {
					l.style.display = ''
					l.style.transform = `translate3d(${((g.x1 + g.x2) / 2).toFixed(1)}px, ${(g.y - 12).toFixed(1)}px, 0) translate(-50%, -50%)`
				}
			} else if (block.kind === 'mindmap') {
				p.setAttribute(
					'd',
					treePath(
						edge.from,
						edge.to,
						this.opts.vertical,
						this.opts.lines === 'angular',
						// В «classic» подчёркивание под подписью — часть ветки,
						// и рисует его та же линия. Толщины нужны обе: ветка
						// целится в середину подчёркивания, а у родителя
						// с ребёнком оно разной толщины.
						this.theme === 'classic'
							? { from: classicWidth(edge.from.depth), to: classicWidth(edge.to.depth) }
							: null
					)
				)
				// Цвет, выбранный руками, виден в обеих темах: в «карточках»
				// линии иначе серые все до одной, и красить ветку было бы
				// некуда. Толщина по глубине остаётся приметой «веток».
				const hand = handTone(edge.to)
				if (this.theme === 'branch' || this.theme === 'classic') {
					p.style.stroke = hand ?? branchColor(edge.to.branch, this.skin)
					p.style.strokeWidth = String(
						this.theme === 'classic' ? classicWidth(edge.to.depth) : branchWidth(edge.to.depth)
					)
				} else if (hand) {
					p.style.stroke = hand
					p.style.strokeWidth = ''
				} else if (p.style.stroke) {
					p.style.stroke = ''
					p.style.strokeWidth = ''
				}
				const l = this.labels.get(edge.uid)
				if (l) l.style.display = 'none'
			} else {
				const g = flowGeom(edge, this.ports.get(edge.uid))
				p.setAttribute('d', g.d)
				this.hits.get(edge.uid)?.setAttribute('d', g.d)
				shapes.push({ uid: edge.uid, pts: g.pts })
				// Ручки изгиба считаются из той же геометрии, что и сама линия:
				// середины её участков ниоткуда больше не достать.
				if (edge.uid === this.selectedEdgeId && block.kind === 'flow') {
					this.syncBends(edge.bend, g.mids)
				}
				const h = this.heads.get(edge.uid)
				if (h) h.setAttribute('d', arrowHead(g.tip, g.angle))
				const l = this.labels.get(edge.uid)
				if (l) {
					l.style.display = ''
					l.style.transform = `translate3d(${g.mid.x.toFixed(1)}px, ${g.mid.y.toFixed(1)}px, 0) translate(-50%, -50%)`
				}
			}
			const a = Math.min(edge.from.alive, edge.to.alive)
			p.style.opacity = a < 1 ? a.toFixed(2) : ''
			const h = this.heads.get(edge.uid)
			if (h) h.style.opacity = a < 1 ? a.toFixed(2) : ''
		}

		this.drawXlinks()
		// Пока схема едет, разрывы не считаются: проверка пересечений попарная,
		// а на лету они всё равно неверны — штрих оказался бы не на той линии,
		// по которой его считали. Поэтому в движении разрывов нет, а на
		// последнем кадре они появляются разом.
		if (this.animating) this.clearBreaks()
		else this.drawBreaks(shapes)
	}

	/**
	 * Дуги по внутренним ссылкам: `[текст](#якорь)` в подписи узла — это
	 * связь между ветками, просто записанная тем, что markdown уже умеет.
	 *
	 * Своего ребра у неё нет и быть не может: рёбра карты задаёт вложенность
	 * списка, и лишнее сломало бы и дерево, и запись в файл. Поэтому дуга
	 * живёт только на экране и считается заново при каждой пересборке.
	 */
	private collectXlinks() {
		this.xlinks = []
		const doc = this.doc
		if (!doc) return
		const seen = new Set<string>()
		for (const b of doc.blocks) {
			for (const n of b.nodes) {
				if (n.dummy || !n.text.includes('](#')) continue
				for (const m of n.text.matchAll(/\[[^\]]+\]\((#[^)\s]+)\)/g)) {
					const hit = findAnchor(doc, m[1]!)
					const to = hit?.node ?? hit?.block.nodes.find((x) => !x.dummy)
					if (!to || to === n) continue
					// Связь, которая уже нарисована деревом, второй линией
					// не рисуется: это была бы вторая линия о том же самом.
					if (b.edges.some((e) => (e.from === n && e.to === to) || (e.from === to && e.to === n))) continue
					const key = `${n.uid}~${to.uid}`
					if (seen.has(key)) continue
					seen.add(key)
					this.xlinks.push({ from: n, to, key })
				}
			}
		}
		for (const [key, el] of this.xpaths) {
			if (seen.has(key)) continue
			el.remove()
			this.xpaths.delete(key)
		}
	}

	/** Одно временное ребро на все дуги: заводится при первой же. */
	private probe: Edge | null = null

	/** Рисование дуг: та же геометрия, что у связей схемы, но пунктиром. */
	private drawXlinks() {
		for (const { from, to, key } of this.xlinks) {
			let el = this.xpaths.get(key)
			if (!el) {
				el = document.createElementNS(SVG_NS, 'path')
				el.setAttribute('class', 'mm-xlink')
				this.edgeLayer.appendChild(el)
				this.xpaths.set(key, el)
			}
			// Временное ребро: `flowGeom` считает по экранным рамкам узлов,
			// а своего ребра у ссылки нет и заводить его нельзя. Объект один
			// на все дуги и все кадры — читают у него только концы, а новый
			// на каждую дугу был бы мусором в горячем цикле.
			const probe = (this.probe ??= {
				id: key,
				uid: key,
				from,
				to,
				label: '',
				style: 'dashed',
				arrow: true,
				bend: [],
			})
			probe.id = probe.uid = key
			probe.from = from
			probe.to = to
			el.setAttribute('d', flowGeom(probe).d)
			const a = Math.min(from.alive, to.alive)
			el.style.opacity = a < 1 ? a.toFixed(2) : ''
		}
	}

	/**
	 * Разрывы на пересечениях. У каждой связи свой разрывающий штрих, который
	 * лежит прямо перед ней: он закрашивает бумагой то, что нарисовано раньше,
	 * а сама связь ложится поверх. Отсюда и читается, какая линия идёт верхом.
	 */
	private clearBreaks() {
		if (!this.breaks.size) return
		for (const br of this.breaks.values()) br.remove()
		this.breaks.clear()
	}

	private drawBreaks(shapes: { uid: string; pts: Pt[] }[]) {
		const hits = crossings(shapes)
		for (const [uid, br] of this.breaks) {
			if (!hits.has(uid)) {
				br.remove()
				this.breaks.delete(uid)
			}
		}
		for (const [uid, pts] of hits) {
			const path = this.paths.get(uid)
			if (!path) continue
			let br = this.breaks.get(uid)
			if (!br) {
				br = document.createElementNS(SVG_NS, 'path')
				br.setAttribute('class', 'mm-break')
				this.breaks.set(uid, br)
			}
			// Штрих ставится поперёк своей же линии, поэтому направление берём
			// у ближайшего её отрезка.
			const line = shapes.find((s) => s.uid === uid)!.pts
			const d: string[] = []
			for (const p of pts) {
				let best = 0
				let bestD = Infinity
				for (let i = 1; i < line.length; i++) {
					const dd = Math.hypot(line[i]!.x - p.x, line[i]!.y - p.y)
					if (dd < bestD) {
						bestD = dd
						best = i
					}
				}
				const a = line[best - 1] ?? line[0]!
				const b = line[best] ?? a
				const len = Math.hypot(b.x - a.x, b.y - a.y) || 1
				const tx = ((b.x - a.x) / len) * 5
				const ty = ((b.y - a.y) / len) * 5
				d.push(`M${(p.x - tx).toFixed(1)},${(p.y - ty).toFixed(1)}L${(p.x + tx).toFixed(1)},${(p.y + ty).toFixed(1)}`)
			}
			br.setAttribute('d', d.join(''))
			if (br.nextSibling !== path) this.edgeLayer.insertBefore(br, path)
		}
	}

	// ───────────────────────── интерактив ───────────────────────────────────

	selectEdge(id: string | null) {
		if (this.selectedEdgeId) this.paths.get(this.selectedEdgeId)?.classList.remove('sel')
		this.selectedEdgeId = id
		if (id) this.paths.get(id)?.classList.add('sel')
		// Ручки прежней связи убираются сразу, а новые поставит ближайший кадр:
		// их места берутся из геометрии, а она считается именно там.
		else this.syncBends([], [])
		this.geomDirty = true
		this.schedule()
	}

	/**
	 * Ручки изгиба выделенной связи: по кружку на каждой точке маршрута и по
	 * полупрозрачному — в середине каждого участка. Первые двигают точку,
	 * вторые её добавляют, и обе разновидности — один и тот же элемент с
	 * разным классом: отличать их по месту пришлось бы и здесь, и в `app.ts`.
	 */
	private syncBends(pts: Pt[], mids: Pt[]) {
		const want = pts.length + mids.length
		while (this.bendEls.length > want) this.bendEls.pop()!.remove()
		while (this.bendEls.length < want) {
			const el = document.createElement('div')
			el.className = 'mm-bend'
			this.bendLayer.appendChild(el)
			this.bendEls.push(el)
		}
		this.bendAt = [...pts, ...mids]
		this.bendEls.forEach((el, i) => {
			const mid = i >= pts.length
			el.classList.toggle('mid', mid)
			el.dataset.i = String(mid ? i - pts.length : i)
			el.dataset.mid = mid ? '1' : ''
		})
		this.positionBends()
	}

	private positionBends() {
		const k = 1 / this.cam.z
		this.bendEls.forEach((el, i) => {
			const p = this.bendAt[i]
			if (!p) return
			el.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${k.toFixed(3)})`
		})
	}

	/**
	 * Точки на сторонах узла. У карты их две — влево и вправо, потому что дерево
	 * растёт по горизонтали и вертикальные точки означали бы несуществующее
	 * действие. У схемы все четыре: поток может идти в любую сторону.
	 *
	 * У листка тоже все четыре, и значат они не связь, а такой же лист рядом:
	 * доска плоская, связей между листками не бывает.
	 */
	showHandles(n: Node | null, kind: 'mindmap' | 'flow' | 'sticky' = 'flow') {
		this.handleOwner = n
		// Точки стоят по оси роста: у вертикального дерева ребёнок появляется
		// снизу, и боковые точки означали бы несуществующее действие.
		const sides =
			kind === 'mindmap' ? (this.opts.vertical ? ['t', 'b'] : ['l', 'r']) : ['t', 'r', 'b', 'l']
		for (const h of this.handles) {
			h.style.display = n && sides.includes(h.dataset.side!) ? '' : 'none'
		}
		// Размер руками меняют только у листка: у узла карты и схемы его
		// задаёт текст, и ручка обещала бы то, чего формат не хранит.
		for (const g of this.grips) g.style.display = n && kind === 'sticky' ? '' : 'none'
		if (n) this.positionHandles()
	}

	private positionHandles() {
		const n = this.handleOwner
		if (!n) return
		// Ручки должны остаться одного размера на экране, поэтому гасим зум.
		const k = 1 / this.cam.z
		// Вынос считается в мировых пикселях, как и сами `at`, но сложен
		// из двух разных мер: свес кружка свёртки едет с холстом, а зазор
		// до «плюса» экранный и потому растёт на отдалении.
		const out = FOLD_OUT + HANDLE_GAP * k
		const at: Record<string, [number, number]> = {
			t: [n.ax + n.aw / 2, n.ay - out],
			r: [n.ax + n.aw + out, n.ay + n.ah / 2],
			b: [n.ax + n.aw / 2, n.ay + n.ah + out],
			l: [n.ax - out, n.ay + n.ah / 2],
		}
		for (const h of this.handles) {
			const [x, y] = at[h.dataset.side!]!
			h.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${k.toFixed(3)})`
		}
		// Ручки размера стоят ровно на углах, без выноса: тянут за угол листа,
		// и ручка, отодвинутая от него, врала бы, где этот угол.
		const corners: Record<string, [number, number]> = {
			tl: [n.ax, n.ay],
			tr: [n.ax + n.aw, n.ay],
			br: [n.ax + n.aw, n.ay + n.ah],
			bl: [n.ax, n.ay + n.ah],
		}
		for (const g of this.grips) {
			const [x, y] = corners[g.dataset.corner!]!
			g.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${k.toFixed(3)})`
		}
	}

	/** Линия-подсказка, которая тянется за курсором при создании связи. */
	setPreview(from: Node | null, to: { x: number; y: number } | null) {
		if (!from || !to) {
			this.preview.style.display = 'none'
			return
		}
		this.preview.setAttribute('d', previewPath(from, to))
		this.preview.style.display = ''
	}

	/**
	 * Лист, который появится по «плюсу», — на своём будущем месте.
	 *
	 * Вид берётся у исходного листка, и берётся не похожими значениями,
	 * а теми же самыми: бумага, чернила, кегль и интерлиньяж читаются
	 * с его собственного элемента — там их оставили `syncDom` и подбор
	 * кегля. Поэтому предпросмотр не может разойтись с тем, что появится:
	 * расходиться нечему, свойства одни.
	 *
	 * Размер и место приходят от того же правила, которым «плюс» кладёт
	 * соседа, — иначе предпросмотр показывал бы одно, а нажатие делало
	 * другое, и это было бы хуже, чем не показывать ничего.
	 */
	setSheet(src: Node | null, at: Rect | null, text = '') {
		const el = src && this.els.get(src.uid)
		if (!el || !at) {
			this.sheet.style.display = 'none'
			return
		}
		for (const key of ['--sfill', '--sink', '--sfs', '--slh']) {
			const v = el.style.getPropertyValue(key)
			if (v) this.sheet.style.setProperty(key, v)
			else this.sheet.style.removeProperty(key)
		}
		this.sheet.style.setProperty('--sw', `${at.w}px`)
		this.sheet.style.setProperty('--sh', `${at.h}px`)
		this.sheet.innerHTML = `<span class="mm-text">${renderInline(text)}</span>`
		this.sheet.style.display = ''
		this.sheet.style.transform = `translate3d(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px, 0)`
	}

	/**
	 * Полупрозрачная копия перетаскиваемого узла под курсором.
	 * Не контур, а именно копия — так сразу видно, что именно переносишь,
	 * когда на холсте десятки похожих блоков.
	 */
	setGhost(n: Node | null, x = 0, y = 0) {
		if (!n) {
			this.ghost.style.display = 'none'
			this.setStub(null, null)
			return
		}
		const src = this.els.get(n.uid)
		this.ghost.className = `mm-ghost ${src?.className.replace('mm-node', '').replace('dragging', '').trim() ?? ''}`
		this.ghost.dataset.shape = n.shape
		this.ghost.dataset.kind = src?.dataset.kind ?? 'mindmap'
		if (src?.dataset.depth) this.ghost.dataset.depth = src.dataset.depth
		else delete this.ghost.dataset.depth
		this.ghost.innerHTML = `<span class="mm-text">${renderInline(n.text)}</span>`
		this.ghost.style.display = ''
		this.ghost.style.width = `${n.aw}px`
		this.ghost.style.height = `${n.ah}px`
		this.ghost.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`
		this.ghostRect = { x, y, w: n.aw, h: n.ah }
	}

	private ghostRect: Rect | null = null

	/** Кусок связи от будущего родителя к призраку — предпросмотр подключения. */
	setStub(parent: Node | null, side: -1 | 1 | null) {
		if (!parent || !this.ghostRect || side === null) {
			this.stub.style.display = 'none'
			return
		}
		const g = this.ghostRect
		const x2 = side === 1 ? g.x : g.x + g.w
		const y2 = g.y + g.h / 2
		const x1 = side === 1 ? parent.ax + parent.aw : parent.ax
		const y1 = parent.ay + parent.ah / 2
		const bend = Math.max(30, Math.abs(x2 - x1) * 0.5)
		this.stub.setAttribute(
			'd',
			`M${x1.toFixed(1)},${y1.toFixed(1)}C${(x1 + bend * side).toFixed(1)},${y1.toFixed(1)} ${(x2 - bend * side).toFixed(1)},${y2.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}`
		)
		this.stub.style.display = ''
	}

	/**
	 * Выделение целиком живёт здесь: приложение сообщает набор uid, вид сам
	 * снимает старые отметки и ставит новые. Раньше класс навешивало
	 * приложение, и при переходе на устойчивые uid оно осталось на старом
	 * ключе — кольцо выделения не рисовалось вообще, а казалось, что рисуется,
	 * из-за панели и точек рядом с узлом.
	 */
	/** Подсветка найденного — отдельно от выделения: искать можно и не выбирая. */
	setFound(uids: string[]) {
		const next = new Set(uids)
		for (const uid of this.foundUids) {
			if (!next.has(uid)) this.els.get(uid)?.classList.remove('found')
		}
		for (const uid of next) this.els.get(uid)?.classList.add('found')
		this.foundUids = next
	}

	setSelected(uids: string[]) {
		const next = new Set(uids)
		for (const uid of this.selectedUids) {
			if (!next.has(uid)) this.els.get(uid)?.classList.remove('selected')
		}
		for (const uid of next) this.els.get(uid)?.classList.add('selected')
		this.selectedUids = next
	}

	private selectedUids = new Set<string>()
	private foundUids = new Set<string>()
	/** Разрывающие штрихи на пересечениях — по одному на связь. */
	private breaks = new Map<string, SVGPathElement>()

	/** Прямоугольник рамки выделения, в экранных координатах. */
	setMarquee(r: { x: number; y: number; w: number; h: number } | null) {
		if (!r) {
			this.marquee.style.display = 'none'
			return
		}
		this.marquee.style.display = ''
		this.marquee.style.transform = `translate3d(${r.x}px, ${r.y}px, 0)`
		this.marquee.style.width = `${r.w}px`
		this.marquee.style.height = `${r.h}px`
	}

	/** Видимые узлы, попавшие в мировой прямоугольник. */
	nodesInRect(r: { x: number; y: number; w: number; h: number }): Node[] {
		return this.allNodes().filter(
			(n) => n.x < r.x + r.w && r.x < n.x + n.w && n.y < r.y + r.h && r.y < n.y + n.h
		)
	}

	/** Гасит сообщение, которое сейчас переставляют. */
	markEdgeDragging(uid: string, on: boolean) {
		this.paths.get(uid)?.classList.toggle('dragging', on)
		this.heads.get(uid)?.classList.toggle('dragging', on)
		this.labels.get(uid)?.classList.toggle('dragging', on)
	}

	/** Подсветка ячейки, в которую ляжет карточка. */
	setCellBox(r: { x: number; y: number; w: number; h: number } | null) {
		if (!r) {
			this.cellBox.style.display = 'none'
			return
		}
		this.cellBox.style.display = ''
		this.cellBox.style.width = `${r.w}px`
		this.cellBox.style.height = `${r.h}px`
		this.cellBox.style.transform = `translate3d(${r.x.toFixed(1)}px, ${r.y.toFixed(1)}px, 0)`
	}

	/** Горизонтальная черта места вставки между соседями. */
	setDropLine(r: { x: number; y: number; w: number } | null) {
		if (!r) {
			this.dropLine.style.display = 'none'
			return
		}
		this.dropLine.style.display = ''
		this.dropLine.style.width = `${Math.max(r.w, 40)}px`
		this.dropLine.style.transform = `translate3d(${r.x.toFixed(1)}px, ${r.y.toFixed(1)}px, 0)`
	}

	/** Все видимые узлы с геометрией — для расчёта цели перетаскивания. */
	visibleNodes(): Node[] {
		return this.allNodes()
	}

	blockOfNode(n: Node): Block | null {
		for (const b of this.doc?.blocks ?? []) if (b.nodes.includes(n)) return b
		return null
	}

	/** Перед правкой показываем исходный markdown, а не отрисованный результат. */
	showRawText(n: Node, raw: boolean) {
		const el = this.els.get(n.uid)
		if (!el) return
		const span = this.textOf(el)
		if (raw) span.textContent = n.text
		else {
			span.dataset.src = n.text
			span.innerHTML = renderInline(n.text)
		}
	}

	labelOf(edgeId: string) {
		return this.labels.get(edgeId)
	}

	/** Мир → экран: для панелей, которые живут вне трансформированного холста. */
	worldToScreen(x: number, y: number) {
		const r = this.host.getBoundingClientRect()
		return { x: r.left + x * this.cam.z + this.cam.x, y: r.top + y * this.cam.z + this.cam.y }
	}

	nodeTopScreen(n: Node) {
		return this.worldToScreen(n.ax + n.aw / 2, n.ay)
	}

	edgeMidScreen(edgeId: string) {
		for (const { block, edge } of this.allEdges()) {
			if (edge.uid !== edgeId) continue
			if (block.kind === 'mindmap') return null
			const g = flowGeom(edge, this.ports.get(edge.uid))
			return this.worldToScreen(g.mid.x, g.mid.y)
		}
		return null
	}

	/** Узел под точкой экрана — для завершения протяжки связи. */
	nodeAt(clientX: number, clientY: number): string | null {
		const el = document.elementFromPoint(clientX, clientY)
		const node = (el as HTMLElement | null)?.closest('.mm-node') as HTMLElement | null
		return node?.dataset.id ?? null
	}

	/** Узел готовится исчезнуть: доигрываем и удаляем после анимации. */
	markDying(nodes: Node[]) {
		for (const n of nodes) {
			n.sAlive = n.alive
			this.dying.push(n)
		}
	}

	/**
	 * Кегль, которым листок набран сейчас: записанный `size=` или подобранный
	 * автоматически — на экране это одно и то же число, и шагать панель
	 * должна от него. `null` — кегля в DOM нет: листок не нарисован или
	 * набран стилевым умолчанием.
	 */
	stickyFontSize(id: string): number | null {
		const el = this.els.get(id)
		if (!el) return null
		const v = parseFloat(el.style.getPropertyValue('--sfs'))
		return Number.isFinite(v) ? v : null
	}

	elementOf(id: string) {
		return this.els.get(id)
	}
}

function collectVisible(n: Node, out: Node[]): Node[] {
	out.push(n)
	if (!n.collapsed) for (const c of n.children) collectVisible(c, out)
	return out
}
