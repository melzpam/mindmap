import { docName, escapeHtml, renderBlocks, renderInline, stripLink } from './inline.ts'
import { findAnchor, resolveLinks, STICKY_W } from './md.ts'
import { camFor, fit, fitsScreen, keepSeen, outOfSight, rectPath, toBox, viewRect, type Fit } from './minimap.ts'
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
	type GeomBox,
	type Pt,
} from './layout/edges.ts'
import { linkGeom } from './layout/links.ts'
import { layoutGantt } from './layout/gantt.ts'
import { layoutBoard } from './layout/board.ts'
import { cardRows, layoutCards } from './layout/cards.ts'
import { assignFlowColumns, layoutLayered } from './layout/layered.ts'
import { layoutSequence, sequenceGeom } from './layout/sequence.ts'
import { layoutCode } from './layout/code.ts'
import { shiftDeco } from './layout/deco.ts'
import { FIT_FLOOR, FIT_TOP, fitSize, type Size as FitStep } from './layout/fit.ts'
import { layoutSticky, stickySize } from './layout/sticky.ts'
import { layoutTable } from './layout/table.ts'
import type { Guide } from './layout/snap.ts'
import { layoutTidy } from './layout/tidy.ts'
import type { Block, Camera, Doc, Edge, EdgeStyle, LayoutOptions, Link, Node, Rect, Size } from './types.ts'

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
/** The gap between diagrams lying on one canvas. */
const BLOCK_GAP = 140 // a multiple of 4

/** How far along its line a name slides, per step of the bunch. */
const FAN_LABEL = 22

/**
 * Where a link's name stands: at the middle of the line, and for a line of a
 * bunch a step further along it — see the call for why.
 */
function labelAt(l: Link, g: { mid: Pt; tip: Pt; pts: Pt[] }): Pt {
	if (!l.fan || l.fan.n < 2 || g.pts.length < 1) return g.mid
	const a = g.pts[0]!
	const dx = g.tip.x - a.x
	const dy = g.tip.y - a.y
	const len = Math.hypot(dx, dy)
	if (len < 1) return g.mid
	// Along the bunch's own axis, not along each line's direction: the lines of a
	// bunch run opposite ways, and a name sliding along its own line would take
	// both to one and the same point — which is exactly what had to be undone.
	const way = dy !== 0 ? Math.sign(dy) : Math.sign(dx) || 1
	const k = ((l.fan.i - (l.fan.n - 1) / 2) * FAN_LABEL * way) / len
	return { x: g.mid.x + dx * k, y: g.mid.y + dy * k }
}

/**
 * The head at the near end of a two-headed link, or nothing.
 *
 * The angle is taken from the line's own first stretch rather than from the
 * geometry's `angle`: that one belongs to the far end, and a head at the near one
 * must point the other way — into the box the line leaves.
 */
function backHead(l: Link, g: { tip: Pt; pts: Pt[] }): string {
	if (!l.back || g.pts.length < 2) return ''
	const a = g.pts[0]!
	const b = g.pts[1]!
	return arrowHead(a, (Math.atan2(a.y - b.y, a.x - b.x) * 180) / Math.PI)
}

/**
 * What to show inside a sticky. An ordinary one shows its body; a sticky with a
 * link shows the document it leads to. A missing document is shown plainly: the
 * link stayed in the file, bring the document back and the contents come back,
 * and keeping quiet would mean showing an empty sheet instead of an explanation.
 */
function stickyBody(b: Block, n: Node): string {
	if (!b.embed) return renderBlocks(n.text)
	if (b.embedText !== undefined) return renderBlocks(b.embedText)
	const name = docName(stripLink(n.text)?.href ?? '')
	return `<div class="mm-miss">${name ? `There is no document "${escapeHtml(name)}" in the library` : 'The body must be a single link to a .md document'}</div>`
}
const ANIM_MS = 380

/**
 * The step of the canvas's dot grid. Snapping takes it from here: a grid that is
 * snapped to somewhere other than where the dots show is worse than no grid.
 *
 * Twenty-four is not taste but the common divisor of what is already on the
 * canvas: a sticky of 240 = 10 × 24, a gap to the neighbour of 24, the step of the
 * "narrower / wider" buttons 48 = 2 × 24, the width floor 48 and the ceiling 720
 * (docs/sticky-whimsical.md, step 8). The former 26 held nothing: only the former
 * sticky size of 260 lay on it, and that is gone. Whimsical has the same number
 * from the other side: dots every 12, every second one large, so the big step is 24.
 */
export const GRID = 24

/** By how many SCREEN pixels a diagram's heading is raised above its bounds. */
const TITLE_GAP = 8

/*
 * The document's own heading over the content: how wide the words are set and
 * how far above the picture they stand. The width is the body's, held between
 * these two — a one-block document would give a heading as narrow as the block,
 * and a poster four thousand wide would give a line nobody can read along.
 */
const HEAD_MIN = 280
const HEAD_MAX = 720
const HEAD_GAP = 40

/**
 * How far the fold circle hangs past a node's edge — in WORLD pixels.
 *
 * It lives inside the node (`right: -5px` with a one-pixel border), so it travels
 * and stretches together with the canvas. Measured at zoom 1: the node's edge 480,
 * 470–484.
 */
const FOLD_OUT = 4

/**
 * How many SCREEN pixels between the fold circle's edge and the "plus" edge:
 * seven is half of the "plus" itself, nine is the air between them.
 *
 * These two are measured by different rulers. The fold circle scales together with
 * the canvas, the "plus" does not — it cancels the zoom and is always fourteen
 * pixels on screen. So a constant offset cannot separate them: at zoom 1 it needs
 * to be twenty, while at zoom 4 the circle grows to fifty-six pixels and the same
 * twenty take the "plus" inside it — exactly the trouble all of this was started
 * for. So the offset is made of two parts, each in its own measure: `FOLD_OUT` in
 * world units, this gap in screen units. The air between the circles comes out as
 * exactly nine pixels at any zoom.
 *
 * While the "plus" stood right on the node's edge, it covered the fold circle
 * whole together with its press area, and a selected node's branch could not be
 * folded at all: a click created a child every time.
 */
const HANDLE_GAP = 16

/** How long to wait after the last zoom step before releasing the layer. */
const LAYER_MS = 180

/** The minimap's viewport. The size is set here, not in CSS: the maths uses it. */
const MINI: Size = { w: 180, h: 120 }
/**
 * Above this number of nodes the minimap draws blocks rather than nodes: at such
 * a density separate nodes merge anyway, and the document's structure says more
 * than a mess of hairline strokes.
 */
const MINI_DETAIL = 800

/**
 * The snapping hint as a single path string. Alignment is simply a line through
 * everyone standing on it; an interval is a bar with ticks exactly at the gap it
 * measures, otherwise it cannot be told from an alignment line.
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

/** A smooth start and a soft stop. Cheaper than a spring and it never overshoots. */
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/**
 * How many descendants a branch hides — this number stands on a folded node's
 * circle. The whole subtree, not only the direct children: a folded branch hides
 * them all, and "3" with fifteen hidden nodes would promise the wrong thing.
 */
/**
 * A branch colour set by hand — the nearest one up the tree, the node included.
 *
 * Up, not only at the branch's root: then "a branch's colour" works at any depth.
 * Colour a sub-branch and its children follow it, while the rest of the branch
 * stays as it was.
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
	/** What the document's own heading takes up, or null while it is not drawn. */
	private headRect: Rect | null = null

	private els = new Map<string, HTMLElement>()
	private paths = new Map<string, SVGPathElement>()
	/** An invisible wide copy of an edge: the browser catches the cursor by it. */
	private hits = new Map<string, SVGPathElement>()
	private heads = new Map<string, SVGPathElement>()
	/** The arcs of internal links: a pair of nodes and the line between them. */
	private xlinks: { from: Node; to: Node; key: string }[] = []
	private xpaths = new Map<string, SVGPathElement>()
	private labels = new Map<string, HTMLElement>()
	/**
	 * The picked type size of a sheet, by the node's uid.
	 *
	 * The picking lives in the measurement, and the measurement does not run every
	 * frame: during a drag it is skipped so as not to compute styles for nothing.
	 * The DOM rebuild runs always, though — and it is the one that sets `--sfs` from
	 * the model, where the picked size is not. While the pick was kept in the DOM
	 * alone, that pair wiped it on every frame of a drag: measured — on all the
	 * sheets at once `--sfs` is empty and the size drops to the styled 13, and after
	 * the release it jumps back.
	 *
	 * So the pick lies here: `fitStickies` writes to it, `syncDom` reads from it, and
	 * no frame can lose it.
	 */
	private fitted = new Map<string, FitStep>()
	private handleLayer: HTMLElement
	/** Fold circles by node uid: their side is set by the frame, not by `syncDom`. */
	private folds = new Map<string, HTMLElement>()
	private bendLayer: HTMLElement
	private bendEls: HTMLElement[] = []
	private bendAt: Pt[] = []
	private handles: HTMLElement[] = []
	/** The corner size handles: only a sticky has them. */
	private grips: HTMLElement[] = []
	private handleOwner: Node | null = null
	private preview: SVGPathElement
	/** The outline silhouette of a dragged node — as in Whimsical. */
	private ghost: HTMLElement
	/** A sheet that is not there yet: shown on hover over a sticky's "plus". */
	private sheet: HTMLElement
	private stub: SVGPathElement
	/** The mark showing which neighbours the node will stand between. */
	private dropLine: HTMLElement
	private cellBox: HTMLElement
	private marquee: HTMLElement
	selectedEdgeId: string | null = null
	/** Nodes leaving the screen: they play out their disappearance and are removed. */
	private dying: Node[] = []

	doc: Doc | null = null
	cam: Camera = { x: 0, y: 0, z: 1 }
	opts: LayoutOptions = { ...DEFAULTS }
	/** The map's styling: cards, or branches with no frames. */
	theme: 'card' | 'branch' | 'classic' = 'card'
	/** The skin: light or dark paper. It changes only the tokens, not the model. */
	skin: Skin = 'dark'

	setSkin(s: Skin) {
		this.skin = s
		const app = this.host.parentElement ?? this.host
		app.classList.toggle('skin-dark', s === 'dark')
		app.classList.toggle('skin-light', s === 'light')
		this.geomDirty = true
		this.schedule()
	}

	/** The tree's form: the direction of growth and the kind of edges. */
	setTreeShape(patch: { vertical?: boolean; lines?: 'curvy' | 'angular' }) {
		Object.assign(this.opts, patch)
		this.relayout(true)
	}

	setTheme(t: 'card' | 'branch' | 'classic') {
		this.theme = t
		this.host.classList.toggle('theme-branch', t === 'branch')
		this.host.classList.toggle('theme-classic', t === 'classic')
		// Text with no frame takes less room, so the gaps are different too.
		// In classic the vertical gap is smaller still: the label sits on the branch,
		// and extra air tears it apart into separate lines.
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
	 * The geometry (node positions and edge shapes) lives in world coordinates inside
	 * a transformed container. So panning and zooming do NOT change it — it is enough
	 * to rewrite one transform on .mm-world. We redraw the nodes and the edges only
	 * when they really moved: during animation and after layout.
	 */
	private geomDirty = true

	/** The scale the world layer is rasterised at now, and the deferred release. */
	private rasterZ = 1
	private release: ReturnType<typeof setTimeout> | null = null

	/** The edge ends' offsets along a face, recomputed together with the geometry. */
	private ports = new Map<string, [number, number]>()

	/**
	 * The geometry and the folded state, remembered by uid. On a re-parse of the file
	 * the nodes are new objects, but their place on screen is the same: without this
	 * memory every keypress in the markdown editor would reset the animation and the
	 * collapsed branches.
	 */
	private memory = new Map<string, { ax: number; ay: number; aw: number; ah: number; alive: number }>()
	private collapsedUids = new Set<string>()

	/** A node's panel hangs in screen coordinates, it has to follow the camera. */
	onCamera: (() => void) | null = null
	/** A diagram's heading was pressed: its number in the document and the element. */
	onBlockMenu: ((i: number, el: HTMLElement) => void) | null = null
	/** The note dot by a block's heading was pressed. */
	onBlockNote: ((i: number, el: HTMLElement) => void) | null = null
	/**
	 * A press on a heading, before it is known whether it is a click or a drag. The
	 * heading is the one part of the canvas that is the BLOCK rather than something
	 * inside it, so the block is moved by it — what the press becomes is decided by
	 * the application, here it is only passed on.
	 */
	onBlockPress: ((i: number, e: PointerEvent) => void) | null = null
	private guideLayer: SVGGElement
	private guidePaths: SVGPathElement[] = []
	private guideLabels: SVGTextElement[] = []

	private mini: HTMLElement
	private miniSvg: SVGSVGElement
	private miniShapes: SVGPathElement[] = []
	private miniFrame: HTMLElement
	/** World to viewport and the content's bounds — computed after layout. */
	private miniFit: Fit | null = null
	private miniContent: Rect | null = null
	/** Showing the minimap: "auto" — when the content does not fit the screen. */
	miniMode: 'auto' | 'on' | 'off' = 'auto'
	/**
	 * The canvas's size. The minimap's frame needs it on every camera frame, and
	 * getBoundingClientRect on a frame is a forced layout, so the size is cached and
	 * updated by an observer.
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

		// The snapping guides live above the edges: this is a hint for the duration of
		// a gesture, and there is no reason for the diagram to cover it.
		this.guideLayer = document.createElementNS(SVG_NS, 'g')
		this.guideLayer.setAttribute('class', 'mm-guides')
		this.svg.appendChild(this.guideLayer)

		this.nodeLayer = document.createElement('div')
		this.nodeLayer.className = 'mm-nodes'
		this.labelLayer = document.createElement('div')
		this.labelLayer.className = 'mm-labels'
		// Diagram headings: a layer of their own, because they are pressed, and the
		// edge labels' layer catches no clicks.
		this.titleLayer = document.createElement('div')
		this.titleLayer.className = 'mm-titles'
		// The press does not go on to the canvas — there it would start a pan under the
		// caption — but it does not end here either: the block is dragged by its heading.
		this.titleLayer.addEventListener('pointerdown', (e) => {
			e.stopPropagation()
			const t = e.target as HTMLElement
			if (t.tagName === 'INPUT' || t.classList.contains('mm-note-dot')) return
			const el = t.closest('[data-block]') as HTMLElement | null
			if (el) this.onBlockPress?.(Number(el.dataset.block), e)
		})
		this.titleLayer.addEventListener('click', (e) => {
			const t = e.target as HTMLElement
			// While a name is edited, the click belongs to the input, not to the menu.
			if (t.tagName === 'INPUT') return
			const el = t.closest('[data-block]') as HTMLElement | null
			if (!el) return
			// The note dot lives inside the heading, so it is parsed first: otherwise a
			// click on it would open the block's menu.
			if (t.classList.contains('mm-note-dot')) this.onBlockNote?.(Number(el.dataset.block), t)
			else this.onBlockMenu?.(Number(el.dataset.block), el)
		})
		this.bendLayer = document.createElement('div')
		this.bendLayer.className = 'mm-bends'

		this.handleLayer = document.createElement('div')
		this.handleLayer.className = 'mm-handles'
		// The order matters: the brim strips lie UNDER the "plus" handles. With a
		// mouse they never meet anyway — the "plus" hangs outside the paper, the strip
		// lies on the brim itself — but for a finger both have their hit area blown
		// up, and in the middle of a side they run into each other. There the "plus"
		// must win: missing the button that lays a neighbour down is worse than
		// missing a strip stretched along the whole side.
		for (const side of ['t', 'r', 'b', 'l']) {
			const g = document.createElement('div')
			g.className = 'mm-grip mm-grip-side'
			g.dataset.grip = side
			g.style.display = 'none'
			this.handleLayer.appendChild(g)
			this.grips.push(g)
		}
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
			g.dataset.grip = corner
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
		// The preview is neither a ghost nor a hint: it is the same `.mm-node` with
		// the same sticky styles, and it must look like a real sheet rather than its
		// shadow (docs/sticky-whimsical.md, section 9).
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
		// The preview of a neighbour lies UNDER the handles, everything else above
		// them. The sheet stands 24 WORLD pixels from the brim, while the "plus" hangs
		// 16 SCREEN ones away: zoomed out the gap shrinks along with the canvas, the
		// button does not, and the sheet covers it almost whole (measured at half
		// zoom: of the button's 14 pixels 12 are under the sheet, 2 are seen). The
		// preview intercepts no press — it has `pointer-events: none` — so the order
		// decides the picture alone. And the picture is this: cutting in half the
		// button someone is looking at and aiming for this very second is not allowed.
		this.handleLayer.prepend(this.sheet)
		this.handleLayer.append(this.ghost, this.dropLine, this.cellBox)

		// The bend handles go UNDER the nodes: an edge enters a node, and its last
		// point, if it were on top, would intercept the press on the node itself. And
		// under the labels, for the very same reason: a line's name is its own text,
		// and while it is being typed the press belongs to the letters. Measured on a
		// link: the pale middle point at x 497…504, y 281…288 inside the box of the
		// name being typed, 470…531 by 274…295, and `elementFromPoint` in the middle
		// of that box answered with the point rather than with the text.
		this.world.append(
			this.svg,
			this.bendLayer,
			this.labelLayer,
			this.titleLayer,
			this.nodeLayer,
			this.handleLayer
		)
		host.appendChild(this.world)

		// The minimap lies above the world and in screen coordinates: neither the
		// camera transform nor a rebuild of the diagram touches it.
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

	// ───────────────────────── the document ──────────────────────────────────

	/**
	 * Replaces the document. `animate` — for live markdown editing: DOM elements are
	 * reused by uid, and nodes drive to new places instead of blinking.
	 */
	setDoc(doc: Doc, animate = false) {
		// The previous document's positions and folded state: `this.doc` is about to
		// become the new one, and there will be nobody left to ask. This is the only
		// place the memory is needed — so it is written here, not every frame.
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

	/** Carries the remembered positions and folded state onto freshly parsed nodes. */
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
	 * Remember where the nodes stood and what was folded. Called from `setDoc` right
	 * before the document is replaced — the same place where `restore` reads it.
	 */
	private remember() {
		for (const n of this.allNodes()) {
			this.memory.set(n.uid, { ax: n.ax, ay: n.ay, aw: n.aw, ah: n.ah, alive: n.alive })
			if (n.collapsed) this.collapsedUids.add(n.uid)
			else this.collapsedUids.delete(n.uid)
		}
	}

	/*
	 * The frame's visible nodes and edges.
	 *
	 * Both lists are asked for several times per frame: interpolation, transforms,
	 * ports, edge geometry. Collecting them anew every time is a walk of the tree
	 * and a `Set` of live uids per block for nothing, while their contents change
	 * rarely and always in one place: `syncDom` walks exactly those same visible
	 * nodes, and it is what drops the cache.
	 *
	 * Hence the rule: fold a branch, re-parse the file, add a node — `relayout`
	 * follows, and it starts with `syncDom`. There is no other way to change what
	 * is visible.
	 */
	private listNodes: Node[] | null = null
	private listEdges: { block: Block; edge: Edge }[] | null = null
	private listLinks: Link[] | null = null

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

	/**
	 * The links between blocks whose both ends lead somewhere. A link with a dead
	 * end is not in the list at all: it has nothing to be drawn by, and the remark
	 * about it has already been made by the parse.
	 */
	private allLinks(): Link[] {
		if (this.listLinks) return this.listLinks
		const out: Link[] = []
		for (const b of this.doc?.blocks ?? []) {
			for (const l of b.links ?? []) if (l.a && l.b) out.push(l)
		}
		this.listLinks = out
		return out
	}

	/**
	 * The elements of one line: the line itself, a wide transparent copy to press,
	 * the head and the label. One and the same for a diagram's edge and for a link
	 * between blocks — they differ in what sets their geometry, not in what they are
	 * made of.
	 *
	 * The head and the label are not only created by their flags but removed by them
	 * too. Without that, turning an arrow off left the old head on screen and an
	 * emptied label kept its old words: the elements lived until the line itself
	 * went away.
	 */
	private syncLineDom(uid: string, style: EdgeStyle, arrow: boolean, label: string, hit: boolean) {
		let p = this.paths.get(uid)
		if (!p) {
			p = document.createElementNS(SVG_NS, 'path')
			// A line can be born already selected — a link is laid and picked in one
			// move — and then the class is put on here rather than by `selectEdge`: it
			// ran before there was an element to put it on.
			p.setAttribute('class', uid === this.selectedEdgeId ? 'mm-edge sel' : 'mm-edge')
			this.edgeLayer.appendChild(p)
			this.paths.set(uid, p)
		}
		p.dataset.style = style
		if (hit && !this.hits.has(uid)) {
			const hp = document.createElementNS(SVG_NS, 'path')
			hp.setAttribute('class', 'mm-edge-hit')
			hp.dataset.edge = uid
			this.edgeLayer.appendChild(hp)
			this.hits.set(uid, hp)
		}
		const h = this.heads.get(uid)
		if (arrow && !h) {
			const el = document.createElementNS(SVG_NS, 'path')
			el.setAttribute('class', uid === this.selectedEdgeId ? 'mm-head sel' : 'mm-head')
			this.edgeLayer.appendChild(el)
			this.heads.set(uid, el)
		} else if (!arrow && h) {
			h.remove()
			this.heads.delete(uid)
		}
		const l = this.labels.get(uid)
		if (label) {
			let el = l
			if (!el) {
				el = document.createElement('div')
				el.className = 'mm-label'
				el.dataset.edge = uid
				this.labelLayer.appendChild(el)
				this.labels.set(uid, el)
			}
			// Against what was last written from the model, not against what is on the
			// screen. While a label is being named, the words in it are the person's and
			// the model's are still the old ones — and the rebuild that every keystroke
			// asks for (`input` → `relayout`) put the old word back over the new one, so
			// a label could not be renamed at all. Measured: the letters landed, and two
			// frames later "hello" was "text" again. A node's text is kept by this very
			// guard in `drawText`, and for this very reason.
			if (el.dataset.src !== label) {
				el.dataset.src = label
				el.textContent = label
			}
		} else if (l) {
			l.remove()
			this.labels.delete(uid)
		}
	}

	/** Brings the DOM in line with the model: creates the new, marks what has gone. */
	private syncDom() {
		this.listNodes = null
		this.listEdges = null
		this.listLinks = null
		// Where a link's ends lead is counted anew on every rebuild: the ends are
		// text, and a block renamed or brought back changes what that text finds.
		if (this.doc) resolveLinks(this.doc)
		const seen = new Set<string>()

		for (const b of this.doc?.blocks ?? []) {
			const nodes = b.kind === 'mindmap' && b.root ? collectVisible(b.root, []) : b.nodes.filter((n) => !n.dummy)
			// The width of a card is counted per row, and it has to stand in the styles
			// BEFORE the measurement: a card's height follows the width its text wraps
			// at. Counted once per block rather than per card — otherwise every card
			// would walk the whole panel to find its own row.
			const room =
				b.kind === 'cards'
					? new Map(cardRows(b).flatMap((r) => r.cards.map((c) => [c.uid, r.w] as const)))
					: null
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
					// The underline's thickness in `classic` must match the thickness of the
					// incoming branch: it is one line, and a mismatch shows at once.
					el.style.setProperty('--bw', `${classicWidth(n.depth)}px`)
				}
				// A sticky: paper, ink and width. The width goes as a variable rather than
				// an inline `width`, because the measurement erases it — and it must,
				// otherwise the height would be computed from the previous width; the
				// variable from the styles it does not touch.
				// A picture is a sticky without the paper, and the styles are told so by
				// one marker. Removed as explicitly as it is set: the elements are reused,
				// and a stale marker would leave a sheet without its paper.
				if (b.picture) el.dataset.pic = '1'
				else delete el.dataset.pic
				if (b.kind === 'sticky') {
					const st = stickySwatch(b.color)
					el.style.setProperty('--sfill', st.fill)
					el.style.setProperty('--sink', st.ink)
					el.style.setProperty('--sw', `${b.width ?? STICKY_W.def}px`)
					// The height and the type size are not always set, and they have to be
					// removed as explicitly as they are set: nodes are reused, and a foreign
					// value would be left hanging on a sticky that was never given it.
					if (b.height) el.style.setProperty('--sh', `${b.height}px`)
					else el.style.removeProperty('--sh')
					// A size set by hand beats the picked one, but the picked one is not
					// nothing: it holds the frames in which there was no measurement
					// (see `fitted`).
					const sz = b.size === undefined ? this.fitted.get(n.uid) : stickySize(b.size)
					if (sz) {
						el.style.setProperty('--sfs', `${sz.fs}px`)
						el.style.setProperty('--slh', `${sz.lh}px`)
					} else {
						el.style.removeProperty('--sfs')
						el.style.removeProperty('--slh')
					}
				}
				// A panel of cards: the width its row gives it, the badge out of an
				// ordered list, the dashed outline of a card that stands apart, and the
				// panel's own tone for the badge to be filled with.
				if (b.kind === 'cards') {
					el.style.setProperty('--cardw', `${Math.round(room?.get(n.uid) ?? 240)}px`)
					const tone = swatchOf(b.color)
					if (tone) el.style.setProperty('--tint', tone.stroke)
					else el.style.removeProperty('--tint')
					if (n.dash) el.dataset.dash = '1'
					else delete el.dataset.dash
					// The badge is a real element before the text, for the same reason the
					// checkbox is: a press on a pseudo-element arrives on the node itself.
					const wantBadge = n.badge !== undefined
					let badge = el.querySelector('.mm-badge') as HTMLElement | null
					if (wantBadge && !badge) {
						badge = document.createElement('span')
						badge.className = 'mm-badge'
						// Inside a contenteditable card the number would otherwise become
						// part of the text and travel away with it.
						badge.contentEditable = 'false'
						el.insertBefore(badge, el.firstChild)
					} else if (!wantBadge && badge) {
						badge.remove()
						badge = null
					}
					if (badge) badge.textContent = String(n.badge)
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
				// Depth colours only a mindmap: in a diagram depth is the layer number,
				// and colouring by it would mean inventing a meaning that is not there.
				if (b.kind === 'mindmap') el.dataset.depth = String(Math.min(n.depth, 6))
				else delete el.dataset.depth
				// A table's header is told apart only by the row number: the styles have
				// nowhere else to learn that this cell is in row zero.
				if (b.kind === 'table') el.dataset.row = String(n.lane ?? 0)
				else delete el.dataset.row
				// The checkbox is a separate element before the text: it is clicked,
				// while the text stays transparent to the mouse.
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

				this.drawText(b, n, this.textOf(el))
				// "Show in full" is a real button inside the sheet: it is pressed, and
				// there would be nothing to tell a press on a pseudo-element from a press
				// on the sticky itself with. It is visible only when the text is cropped,
				// and that is decided by the styles, not by this branch.
				if (b.kind === 'sticky' && !el.querySelector('.mm-more')) {
					const more = document.createElement('span')
					more.className = 'mm-more'
					more.contentEditable = 'false'
					more.textContent = 'show in full'
					el.appendChild(more)
				}

				// The fold circle is a real element too, and for the same reason as the
				// checkbox: a press on a pseudo-element arrives on the node itself, and
				// there is nothing to tell it from a press on the node.
				const wantFold = b.kind === 'mindmap' && n.children.length > 0
				let fold = el.querySelector('.mm-fold') as HTMLElement | null
				if (wantFold && !fold) {
					fold = document.createElement('span')
					fold.className = 'mm-fold'
					// Inside a contenteditable node the circle would otherwise get into the
					// editable content and travel away together with the text.
					fold.contentEditable = 'false'
					el.appendChild(fold)
					this.folds.set(n.uid, fold)
				} else if (!wantFold && fold) {
					fold.remove()
					this.folds.delete(n.uid)
					fold = null
				}
				// The circle's side is not here: `n.side` is set by the layout, while
				// `syncDom` runs before it. Writing the side here would mean lagging by
				// one pass, and on the very first draw the circles of the left half of a
				// two-sided map would hang on the right.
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
			this.fitted.delete(id)
		}

		this.collectXlinks()

		const edges = this.allEdges()
		const seenE = new Set<string>()
		for (const { block, edge } of edges) {
			seenE.add(edge.uid)
			// A map's edges are not selected: they are wholly set by the list's nesting,
			// so they get no copy to press.
			this.syncLineDom(edge.uid, edge.style, edge.arrow, edge.label, block.kind !== 'mindmap')
		}
		// A link between blocks lives in the same maps as an edge: for the drawing and
		// for pressing they are one line, and a second set of maps would mean a second
		// copy of the creating, the pruning, the selecting and the dragging.
		for (const l of this.allLinks()) {
			seenE.add(l.uid)
			this.syncLineDom(l.uid, l.style, l.arrow, l.label, true)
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
	 * Measuring the sizes: first we write all the text, then we read all the sizes.
	 * One forced reflow for the whole diagram instead of one per node.
	 */
	/**
	 * A node's inner span, restored if it is gone.
	 *
	 * While editing, a node is contenteditable, and the browser is free to remove a
	 * nested element: select everything, type anew — and `.mm-text` is gone together
	 * with what was selected. After that any rebuild crashed on reaching for it, the
	 * layout broke off halfway, and the nodes stayed where they had stood before it
	 * — climbing over each other.
	 */
	private textOf(el: HTMLElement): HTMLElement {
		let span = el.querySelector('.mm-text') as HTMLElement | null
		if (!span) {
			// We keep the task checkbox and the fold circle and throw away the bare text
			// typed into the node: it has already been carried into the model, and here
			// it would be left as a second copy.
			const box = el.querySelector('.mm-box')
			const fold = el.querySelector('.mm-fold')
			span = document.createElement('span')
			span.className = 'mm-text'
			el.replaceChildren(...(box ? [box] : []), span, ...(fold ? [fold] : []))
		}
		return span
	}

	/**
	 * A node's text in its own markup — the single place where it turns into HTML.
	 *
	 * There used to be two places: this one and the exit from an edit, where the text
	 * was drawn by the inline `renderInline`. For every other node the difference is
	 * invisible, on a sheet it shows at once: its body is a piece of a document, and
	 * the line breaks in it are paragraphs. The inline drawer glued them into one
	 * line and marked `data-src` as drawn on top of that — after which a rebuild left
	 * the node alone, and the wrong layout held until the element was recreated.
	 * Recreating it was done by adding the next block: the document was re-read from
	 * markdown, the uids changed — and the text relaid itself before the person's
	 * eyes. Measured on the screenshots sent in: a line step of 38 against 43 pixels
	 * at one and the same size of 27 — exactly the paragraph margin, which inline
	 * drawing has none of.
	 *
	 * Now there is one drawer, and both call it: the rebuild and the exit from an edit.
	 */
	private drawText(b: Block, n: Node, span: HTMLElement) {
		// An embedded document's source is not in the node: the node holds a link,
		// and what is shown is what was found behind it. Otherwise no redraw would
		// happen when that document itself changes.
		const src = b.kind === 'sticky' && b.embed ? `\u0000embed:${b.embedText ?? ''}` : n.text
		if (span.dataset.src === src) return
		span.dataset.src = src
		// In code there is no markup: an asterisk there is an asterisk, not italics.
		if (b.kind === 'code') span.textContent = n.text
		// A sticky's body is a piece of a document rather than a label: a heading
		// and a nested list both mean something in it.
		else if (b.kind === 'sticky') span.innerHTML = stickyBody(b, n)
		// A card is a heading with a body under it: the first line is the heading, the
		// rest the body. The split was made at the parse — here it is only dressed.
		else if (b.kind === 'cards') {
			const [head = '', ...rest] = n.text.split('\n')
			const body = rest.join('\n')
			span.innerHTML =
				`<b class="mm-head">${renderInline(head)}</b>` +
				(body ? `<span class="mm-body">${renderInline(body)}</span>` : '')
		} else span.innerHTML = renderInline(n.text)
		// A node's size is taken by measurement, while an image arrives later than
		// the network: without a second layout the node would stay the size of the
		// empty space under it.
		for (const img of span.querySelectorAll('img')) {
			img.addEventListener('load', () => this.relayout(true), { once: true })
		}
	}

	/**
	 * Picking the stickies' type size. Called from `measure` between the reset of the
	 * sizes and the measurement: by that time the width is down to the styled one
	 * (`--sw`), so the text wraps exactly where it will wrap on screen.
	 *
	 * It is picked only for a sticky that has a box (`h=`) and no size chosen by hand
	 * (`size=`). With no box there is nothing to pick from: such a sticky's height
	 * follows the text anyway, and any step would fit, the largest included — a
	 * one-word sheet would be set as a heading.
	 *
	 * For the measurement `min-height` is removed: with it `offsetHeight` would
	 * return the box's height rather than the text's, and every step would look fitting.
	 */
	private fitStickies() {
		for (const b of this.doc?.blocks ?? []) {
			// A picture has no type size to pick: there is no text in it, and the
			// measurement below would be a search through six steps of nothing.
			if (b.kind !== 'sticky' || b.picture) continue
			const n = b.nodes[0]
			const el = n && this.els.get(n.uid)
			if (!el) continue
			// A sheet with a size set by hand, or with no box, is not picked for — and
			// there is nothing to remember about it either: a forgotten step would
			// come back onto the canvas in the first frame without a measurement.
			if (b.size !== undefined || !b.height) {
				this.fitted.delete(n.uid)
				continue
			}
			el.style.minHeight = '0'
			const size = fitSize(b.height, (step) => {
				el.style.setProperty('--sfs', `${step.fs}px`)
				el.style.setProperty('--slh', `${step.lh}px`)
				return el.offsetHeight
			})
			// We remove the inline zero: the box's height is held by the styles again.
			el.style.minHeight = ''
			el.style.setProperty('--sfs', `${size.fs}px`)
			el.style.setProperty('--slh', `${size.lh}px`)
			this.fitted.set(n.uid, size)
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
			// offsetWidth is an integer and truncates the fraction: at 73.4px it returns
			// 73, and a fixed width would crop the text onto a new line. We add slack.
			//
			// Except for a sticky: its width is not measured but set — `--sw` and
			// `max-width` hold it exactly, and a pixel of slack saves nothing here while
			// shifting the edge. And too much stands on a sticky's edge: the gap to the
			// neighbour, snapping, room for the "plus". A pixel added to the text ate a
			// whole search step from the neighbour — measured on the canvas.
			// A card's width is set from its row, exactly like a sheet's: a pixel of
			// slack there saves nothing and shifts the edge of the frame.
			const set = el.dataset.kind === 'sticky' || el.dataset.kind === 'cards'
			n.w = el.offsetWidth + (set ? 0 : 1)
			n.h = el.offsetHeight
		}
		for (const n of nodes) {
			const el = this.els.get(n.uid)
			if (!el) continue
			el.style.width = `${n.w}px`
			el.style.height = `${n.h}px`
		}
	}

	/** Recomputes the layout of all blocks and starts the transition animation. */
	relayout(animate = true, remeasure = true) {
		if (!this.doc) return
		this.syncDom()
		// While dragging, the sizes do not change — the measurement can be skipped,
		// and it is the only place in a frame that forces a style recalculation.
		if (remeasure) this.measure()

		let cursorY = 0
		for (const b of this.doc.blocks) {
			// A links block takes no place in the column: it has no nodes and nothing to
			// show by itself — its lines are drawn by the ends they lead to. Given a place
			// it would leave a gap of a block that is not there.
			if (b.kind === 'links') {
				b.bounds = { x: 0, y: 0, w: 0, h: 0 }
				continue
			}
			let r: Rect
			if (b.kind === 'mindmap') r = layoutTidy(b, this.opts)
			else if (b.kind === 'cards') r = layoutCards(b)
			else if (b.kind === 'sequence') r = layoutSequence(b)
			else if (b.kind === 'gantt') r = layoutGantt(b)
			else if (b.kind === 'board') r = layoutBoard(b)
			else if (b.kind === 'table') r = layoutTable(b)
			else if (b.kind === 'code') r = layoutCode(b)
			else if (b.kind === 'sticky') r = layoutSticky(b)
			else if (b.lanes?.length) {
				// A diagram with lanes: the columns are counted as the graph's layers,
				// while the rows are taken from the lanes — that is what a swimlane is.
				assignFlowColumns(b)
				r = layoutBoard(b)
			} else r = layoutLayered(b, this.opts)
			// A block with a place of its own falls out of the column: it stands where it
			// was put, and the next block must not go around it — otherwise a sticky
			// moved aside would leave a hole of its own height in the column.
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

		// The cards of one row share a height: the tallest sets it. The measurement
		// wrote each card's own height, so after the layout we write the shared one.
		for (const b of this.doc.blocks) {
			if (b.kind !== 'cards') continue
			for (const n of b.nodes) {
				const el = this.els.get(n.uid)
				if (el) el.style.height = `${n.h}px`
			}
		}

		// A gantt sets the sizes itself: a bar's width is its duration, not its text.
		// measure() has already written the width by text into the DOM, so we rewrite it.
		for (const b of this.doc.blocks) {
			if (b.kind !== 'gantt') continue
			for (const n of b.nodes) {
				const el = this.els.get(n.uid)
				if (!el) continue
				el.style.width = `${n.w}px`
				el.style.height = `${n.h}px`
			}
		}

		// A sticky above the limit is cropped, and that has to be said: with no marker
		// the crop would look like lost text. We ask the browser itself — after the
		// height is written, `scrollHeight` is the text's full height.
		for (const b of this.doc.blocks) {
			if (b.kind !== 'sticky') continue
			const n = b.nodes[0]
			const el = n && this.els.get(n.uid)
			if (!el) continue
			el.style.height = `${n.h}px`
			// A picture is not cropped but fitted into the box whole, and "show in
			// full" would offer a window with a hundred kilobytes of base64 in it.
			if (b.picture) delete el.dataset.clip
			else if (el.scrollHeight > el.clientHeight + 1) el.dataset.clip = '1'
			else delete el.dataset.clip
		}

		this.paintDeco()
		this.paintTitles()
		this.paintHead()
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
	 * The edge layer needs a real size: for an svg of zero width the browser draws
	 * nothing, however much overflow: visible it is given. The PAD margin gives room
	 * for negative coordinates, the group inside is shifted back by as much.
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
		// The guides live in that same shifted layer. Without this line they were
		// drawn two thousand pixels away from the diagram — that is, off screen:
		// snapping worked, while the lines that explain what it happened by were
		// never seen by anyone.
		this.guideLayer.setAttribute('transform', `translate(${PAD},${PAD})`)
	}

	/**
	 * The decorations are redrawn whole on every layout: there are not many of them
	 * (lifelines, section bands, scale ticks), and checking them one by one would
	 * come out dearer than simply creating them anew.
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
					// A panel's own tone, inline: the stylesheet's own colour would win
					// over a presentation attribute, and the rule would stay grey.
					const rule = swatchOf(d.tint)
					if (rule) el.style.stroke = rule.stroke
				} else if (d.kind === 'band' || d.kind === 'frame') {
					el = document.createElementNS(SVG_NS, 'rect')
					el.setAttribute('x', String(d.x))
					el.setAttribute('y', String(d.y))
					el.setAttribute('width', String(Math.max(0, d.w)))
					el.setAttribute('height', String(Math.max(0, d.h)))
					el.setAttribute('rx', '6')
					el.setAttribute('class', d.kind === 'frame' ? 'mm-d-frame' : `mm-d-band ${d.tone ?? 'even'}`)
					// The tone of a panel: a tenth of the colour's strength as the fill,
					// the colour itself as the outline. A fifth — our usual tint for a
					// node — reads as a fill over a box this size and drowns the cards.
					const tone = swatchOf(d.tint)
					if (tone) {
						el.style.fill = `${tone.stroke}1a`
						el.style.stroke = tone.stroke
					}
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
					el.setAttribute('class', d.caption ? 'mm-d-text caption' : d.dim ? 'mm-d-text dim' : 'mm-d-text')
					el.textContent = d.text
				}
				this.decoLayer.appendChild(el)
			}
		}
	}

	/**
	 * Diagram headings above their bounds.
	 *
	 * They were in the model from the very beginning, but they were not drawn on the
	 * canvas — and in a document of nine diagrams there was no telling which was
	 * which. The heading also serves as the place the block's menu opens from:
	 * before, a diagram's properties hung in the node panel for want of anywhere else.
	 */
	private paintTitles() {
		this.titleLayer.textContent = ''
		this.doc?.blocks.forEach((b, i) => {
			if (!b.title) return
			// A links block has no place of its own, so its caption would land at the
			// origin, on top of whatever stands there. In the file its `## Links` heading
			// stays: it is for the reader of the markdown, not for the canvas.
			if (b.kind === 'links') return
			// A sticky's name without a `##` of its own is taken from the first line of
			// the body — and above the body it would be an echo of that same line. Only
			// a sticky given a heading separately gets a caption.
			if (b.kind === 'sticky' && b.srcTitle < 0) return
			const el = document.createElement('div')
			el.className = 'mm-title'
			el.dataset.block = String(i)
			el.dataset.x = b.bounds.x.toFixed(1)
			el.dataset.y = b.bounds.y.toFixed(1)
			el.textContent = b.title
			// The dot is the note's whole trace on the canvas. Showing the text beside
			// the diagram would mean giving it room the diagram does not have; the dot
			// says "there is more written here" and takes up nothing.
			if (b.note) {
				const dot = document.createElement('span')
				dot.className = 'mm-note-dot'
				dot.title = 'Note'
				el.appendChild(dot)
			}
			this.titleLayer.appendChild(el)
		})
		this.scaleTitles()
	}

	/**
	 * The document's own heading, over the content: `# Company Brain` and the words
	 * under it, where the opening block asked for `title: canvas`.
	 *
	 * Unlike a diagram's caption it does NOT keep its screen size. A diagram's
	 * caption is a label on the thing, needed most when the thing is a stroke two
	 * pixels wide; this is part of the picture — the heading OF the poster, which
	 * grows and shrinks together with what it heads, as it would on paper.
	 *
	 * It is drawn above the body and then counted into the bounds, so "fit
	 * everything" shows it: counting it in before it is drawn would be a circle —
	 * its own place is taken from the very bounds it would be adding to.
	 */
	private paintHead() {
		this.headRect = null
		const doc = this.doc
		if (!doc || doc.view.title !== 'canvas') return
		const body = this.bodyBounds()
		if (!body) return
		const el = document.createElement('div')
		el.className = 'mm-doc-head'
		const w = Math.max(HEAD_MIN, Math.min(body.w, HEAD_MAX))
		el.style.width = `${w}px`
		el.innerHTML = `<h1>${renderInline(doc.title)}</h1>${doc.lead ? renderBlocks(doc.lead) : ''}`
		this.titleLayer.appendChild(el)
		// Asked of the browser rather than counted: the lead is a paragraph of
		// arbitrary words, and how many lines they take at this width is the
		// browser's answer to give. The layer carries the world's transform, and a
		// transform does not touch `offsetHeight`.
		const h = el.offsetHeight
		const y = body.y - h - HEAD_GAP
		el.style.transform = `translate3d(${body.x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`
		this.headRect = { x: body.x, y, w, h }
	}

	/**
	 * The heading keeps its screen size: it is most needed in the wide view, where
	 * the diagram is squeezed down to strokes and a caption would turn into two
	 * pixels along with it. Dividing by the scale is the same trick as with the
	 * handles and the guides.
	 *
	 * Called only when the scale changes: with panning the heading travels by itself,
	 * together with the whole world.
	 */
	private scaleTitles() {
		const k = 1 / this.cam.z
		for (const el of this.titleLayer.children as HTMLCollectionOf<HTMLElement>) {
			// The document's own heading is part of the picture and scales with it: its
			// place is written once, by `paintHead`, and this loop is not to touch it.
			if (el.classList.contains('mm-doc-head')) continue
			// The lift by its own height stands AFTER `scale`, that is, it is counted
			// in screen pixels: otherwise the caption's height would be added in world
			// units, and on zooming in the caption would creep onto the diagram.
			el.style.transform = `translate3d(${el.dataset.x}px, ${el.dataset.y}px, 0) scale(${k.toFixed(3)}) translateY(-100%) translateY(-${TITLE_GAP}px)`
		}
	}

	// ───────────────────────── the camera ────────────────────────────────────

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
		// The camera lives in canvas coordinates, while the point arrives in window
		// coordinates. While the canvas started at the left edge the difference was
		// zero; with the documents panel on the left it equals its width, and without
		// this subtraction the zoom would drift aside the wider the panel.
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
	 * The alignment lines and the interval labels for the duration of a move. An
	 * empty list — remove them all.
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

		// The ticks and the caption are a hint of the screen rather than part of the
		// drawing, so their size is divided by the zoom: just as with a node's handles.
		const k = 1 / this.cam.z
		let li = 0
		for (let i = 0; i < guides.length; i++) {
			const g = guides[i]!
			const el = this.guidePaths[i]!
			const label = g.label
			const space = label !== undefined
			// The label stands eight screen pixels off the node's edge: flush against it
			// it merges with the border, and in world units the inset would change with zoom.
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
	 * Bring a rectangle onto the screen: if it is past the edge, the camera moves
	 * exactly as far as it takes for it to be inside. A camera that already shows it
	 * we do not touch — a jerk for no reason is worse than none.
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
		const body = this.bodyBounds()
		if (!this.headRect) return body
		return body ? union([body, this.headRect]) : this.headRect
	}

	/** Everything that is drawn by the blocks themselves — the heading apart. */
	private bodyBounds(): Rect | null {
		// The nodes and, besides them, the blocks' own bounds: a layout is free to
		// draw outside its nodes — a gantt's scale, a board's row names, the frame of
		// a panel of cards with its margins. Taking the nodes alone left all of that
		// out of the fit, and a label in the margin ended up behind the edge of the
		// screen on the very "fit everything" that was supposed to show it.
		const rects = this.allNodes().map((n) => ({ x: n.x, y: n.y, w: n.w, h: n.h }))
		for (const b of this.doc?.blocks ?? []) {
			if (b.kind === 'links' || (!b.bounds.w && !b.bounds.h)) continue
			rects.push(b.bounds)
		}
		return union(rects)
	}

	/**
	 * Return the camera to its place. Presentation mode needs this: it leads the
	 * camera over the blocks, and on leaving a person must find it where they left it.
	 */
	setCam(c: Camera) {
		this.cam = { ...c }
		this.camDirty = true
		this.schedule()
	}

	/**
	 * Nothing of the document on the screen — the question `outOfSight` answers and
	 * the way back is shown by. The nodes are taken as they are seen, the same ones
	 * the minimap draws: a folded branch is not on the screen even when the place it
	 * would have taken is.
	 */
	nothingInSight(): boolean {
		const r = this.host.getBoundingClientRect()
		const blocks = this.doc?.blocks ?? []
		const rects = blocks.filter((b) => b.kind !== 'links').flatMap((b) => this.miniRects(b))
		return outOfSight(rects, viewRect(this.cam, { w: r.width, h: r.height }))
	}

	/**
	 * The canvas has been given a different width — keep what is seen seen. Called
	 * while the editor's window comes out and takes its piece of the canvas, frame
	 * by frame of that glide: the arithmetic is in `keepSeen`, here is only the
	 * camera it answers with.
	 */
	refit(from: Size, to: Size) {
		const c = keepSeen(this.cam, from, to)
		if (c.x === this.cam.x && c.y === this.cam.y && c.z === this.cam.z) return
		this.cam = c
		this.camDirty = true
		this.schedule()
	}

	/** Fit the content — all of it, or one given rectangle. */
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

	// ───────────────────────── the minimap ───────────────────────────────────

	setMinimap(mode: 'auto' | 'on' | 'off') {
		this.miniMode = mode
		this.camDirty = true
		this.schedule()
	}

	/** A block's nodes as they are seen: a folded branch is folded in the viewport too. */
	private miniRects(b: Block): Rect[] {
		const out: Node[] = []
		if (b.kind === 'mindmap' && b.root) collectVisible(b.root, out)
		else for (const n of b.nodes) if (!n.dummy) out.push(n)
		return out.map((n) => ({ x: n.x, y: n.y, w: n.w, h: n.h }))
	}

	/** Rebuild the diagram in the viewport. Called after layout, not on a frame. */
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
		// A links block is left out: a zero rectangle at the origin would show in the
		// map as a dot where there is nothing.
		const shown = blocks.filter((b) => b.kind !== 'links')
		this.setMiniShapes(shown.map((b) => rectPath(total > MINI_DETAIL ? [b.bounds] : this.miniRects(b), t)))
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

	/** The frame of the visible piece — all that is computed as the camera moves. */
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
		// A click is a camera jump, a drag is panning: the aim is one and the same.
		const jump = (e: PointerEvent) => {
			const t = this.miniFit
			if (!t) return
			const b = this.mini.getBoundingClientRect()
			this.setCamera(camFor(e.clientX - b.left, e.clientY - b.top, t, this.hostSize, this.cam.z))
		}
		this.mini.addEventListener('pointerdown', (e) => {
			// Otherwise the gesture goes to the canvas and becomes panning or a frame.
			e.stopPropagation()
			e.preventDefault()
			this.mini.setPointerCapture(e.pointerId)
			jump(e)
		})
		this.mini.addEventListener('pointermove', (e) => {
			if (this.mini.hasPointerCapture(e.pointerId)) jump(e)
		})
		this.mini.addEventListener('pointerup', (e) => this.mini.releasePointerCapture(e.pointerId))
		// The wheel over the viewport is not a canvas zoom into a point not under it.
		this.mini.addEventListener('wheel', (e) => e.stopPropagation())
	}

	// ───────────────────────── drawing ───────────────────────────────────────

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
	 * Pin the world layer for as long as the scale is changing, and release it when
	 * it stops.
	 *
	 * `will-change: transform` keeps the layer rasterised once and from then on
	 * simply stretches the ready picture. While the zoom is going that is exactly
	 * what is needed: redrawing the contents on every click of the wheel is dear.
	 * But to leave the pinning for good means looking at a stretched raster: at a
	 * fourfold zoom a one-pixel border smears into six, and the arrows go in steps.
	 * So a moment after it stops the pinning is removed, and the browser redraws the
	 * layer at the current scale.
	 *
	 * Panning is not affected: the raster does not change from a shift, and there is
	 * no reason to touch the layer for it.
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
			// The dot grid lives in screen coordinates, so unlike the contents it has to
			// be moved by hand. Half a step back — because a dot stands in the middle of
			// its own cell: without this shift the dots would fall on 12, 36, 60, and
			// snapping to a step of 24 would land exactly between them.
			// Hence the half-step back, not a whole one.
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
			// The fold circle hangs on the side the children grow towards — and only the
			// layout that has just finished knows which side that is.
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

		// The ports are computed at once over all the diagrams' edges: every end's
		// offset depends on how many neighbours butt into the same face.
		const flow: Edge[] = []
		for (const { block, edge } of this.allEdges()) {
			if (block.kind !== 'mindmap' && block.kind !== 'sequence') flow.push(edge)
		}
		this.ports = edgePorts(flow)

		/** The diagrams' edge polylines — crossings are found by them once all are ready. */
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
						// In "classic" the underline under a label is part of the branch,
						// and the same line draws it. Both thicknesses are needed: the
						// branch aims at the underline's middle, and at the parent and at
						// the child it is of different thickness.
						this.theme === 'classic'
							? { from: classicWidth(edge.from.depth), to: classicWidth(edge.to.depth) }
							: null
					)
				)
				// A colour chosen by hand is visible in both themes: in "cards" the lines
				// are otherwise grey to the last one, and there would be nowhere for a
				// branch's colour to go. Thickness by depth stays a mark of "branches".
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
				// The bend handles are computed from the same geometry as the line itself:
				// the middles of its stretches are not to be had anywhere else.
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

		this.drawLinks(shapes)
		this.drawXlinks()
		// While the diagram is moving, the breaks are not computed: the crossing check
		// is pairwise, and on the fly they are wrong anyway — a stroke would end up on
		// the wrong line from the one it was computed for. So in motion there are no
		// breaks, and on the last frame they appear all at once.
		if (this.animating) this.clearBreaks()
		else this.drawBreaks(shapes)
	}

	/**
	 * The lines of the links between blocks.
	 *
	 * The geometry is taken by rectangles alone (`linkGeom`), and from it comes
	 * everything an edge gets from its own: the line, the copy to press, the head,
	 * the place of the label, the bend handles and the shape for the crossings.
	 *
	 * A line of its own is what a link does not get: for the eye a link between two
	 * blocks and an edge inside one are the same thing, and two shapes for them
	 * would be a difference invented rather than found.
	 */
	private drawLinks(shapes: { uid: string; pts: Pt[] }[]) {
		for (const l of this.allLinks()) {
			const p = this.paths.get(l.uid)
			if (!p) continue
			const g = linkGeom(l)
			// No geometry means both ends are on one box: nothing to draw, and the
			// elements are left empty rather than removed — the ends are counted anew
			// on every rebuild, and the line comes back the moment one of them moves.
			const d = g?.d ?? ''
			p.setAttribute('d', d)
			this.hits.get(l.uid)?.setAttribute('d', d)
			// The handles of the route by hand, from the same geometry as the line. A
			// link has no automatic route to tell them from: its whole route IS the hand,
			// so the points are `l.hand` and nothing else.
			if (g && l.uid === this.selectedEdgeId) this.syncBends(l.hand ?? [], g.mids)
			const h = this.heads.get(l.uid)
			// Both heads live in one element: two triangles in one `d`. A second
			// element would have to be created, found and swept up alongside the
			// first, and all of that for a shape that never leaves its line.
			if (h) h.setAttribute('d', g ? arrowHead(g.tip, g.angle) + backHead(l, g) : '')
			const lb = this.labels.get(l.uid)
			if (lb) {
				lb.style.display = g ? '' : 'none'
				if (g) {
					// The lines of a bunch are spread apart, and their names have to be
					// spread too: the middles stand a step apart, while the names are
					// wider than that step and would lie one on top of the other —
					// "the request" and "the answer" came out as one word. So a name
					// slides ALONG its own line, and the two stand one above the other.
					const p = labelAt(l, g)
					lb.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0) translate(-50%, -50%)`
				}
			}
			// A link takes part in the crossings on a par with the edges: a line that
			// goes across the whole canvas crosses more than any of them.
			if (g) shapes.push({ uid: l.uid, pts: g.pts })
		}
	}

	/**
	 * The arcs of internal links: `[text](#anchor)` in a node's label is a link
	 * between branches, simply written with what markdown already knows.
	 *
	 * It has no edge of its own and cannot have one: a map's edges are set by the
	 * list's nesting, and an extra one would break both the tree and the write to the
	 * file. So an arc lives only on screen and is computed anew on every rebuild.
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
					// A link already drawn by the tree is not drawn with a second line:
					// that would be a second line about the same thing. Nor is one a row of
					// a links block already draws: the file may say it both ways — in the
					// words of a node and in a row — and the canvas says it once.
					if (b.edges.some((e) => (e.from === n && e.to === to) || (e.from === to && e.to === n))) continue
					if (this.linkJoins(n, to)) continue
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

	/** Is this pair of nodes already joined by a row of a links block? */
	private linkJoins(a: Node, b: Node): boolean {
		return this.allLinks().some(
			(l) => (l.a?.node === a && l.b?.node === b) || (l.a?.node === b && l.b?.node === a)
		)
	}

	/** One temporary edge for all the arcs: created with the very first one. */
	private probe: Edge | null = null

	/** Drawing the arcs: the same geometry as the diagram's edges, but dashed. */
	private drawXlinks() {
		for (const { from, to, key } of this.xlinks) {
			let el = this.xpaths.get(key)
			if (!el) {
				el = document.createElementNS(SVG_NS, 'path')
				el.setAttribute('class', 'mm-xlink')
				this.edgeLayer.appendChild(el)
				this.xpaths.set(key, el)
			}
			// A temporary edge: `flowGeom` counts by the nodes' screen frames, while a
			// link has no edge of its own and must not be given one. One object for all
			// the arcs and all the frames — only its ends are read, and a new one per
			// arc would be rubbish in a hot loop.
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
	 * The breaks at crossings. Every edge has its own breaking stroke lying right in
	 * front of it: it paints over with paper what was drawn earlier, while the edge
	 * itself lies on top. That is what shows which line runs above.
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
			// The stroke is set across its own line, so we take the direction from the
			// nearest stretch of it.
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

	// ───────────────────────── interaction ──────────────────────────────────

	selectEdge(id: string | null) {
		if (this.selectedEdgeId) {
			this.paths.get(this.selectedEdgeId)?.classList.remove('sel')
			// The head is an element of its own, so it has to be told as well. A line
			// whose body went to the accent while its tip stayed grey reads as two
			// things that happen to touch, and the tip is the end one looks at.
			this.heads.get(this.selectedEdgeId)?.classList.remove('sel')
		}
		this.selectedEdgeId = id
		if (id) {
			this.paths.get(id)?.classList.add('sel')
			this.heads.get(id)?.classList.add('sel')
		}
		// The previous edge's handles are removed at once, and the next frame will set
		// the new ones: their places come from the geometry, computed exactly there.
		else this.syncBends([], [])
		this.geomDirty = true
		this.schedule()
	}

	/**
	 * The bend handles of the selected line — an edge of a diagram or a link across
	 * the canvas, which are one and the same line for the eye and here too: a circle
	 * on every point of the route and
	 * a translucent one in the middle of every stretch. The first move a point, the
	 * second add one, and both kinds are one and the same element with a different
	 * class: telling them apart by place would be needed both here and in `app.ts`.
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
	 * The points on a node's sides. A map has two — left and right, because the tree
	 * grows horizontally and vertical points would mean an action that does not
	 * exist. A diagram has all four: the flow can go in any direction.
	 *
	 * A sticky has all four too, and they mean not an edge but another sheet beside
	 * it: a board is flat, there are no edges between stickies.
	 */
	showHandles(n: Node | null, kind: 'mindmap' | 'flow' | 'sticky' = 'flow') {
		this.handleOwner = n
		// The points stand along the axis of growth: in a vertical tree a child appears
		// below, and side points would mean an action that does not exist.
		const sides =
			kind === 'mindmap' ? (this.opts.vertical ? ['t', 'b'] : ['l', 'r']) : ['t', 'r', 'b', 'l']
		for (const h of this.handles) {
			h.style.display = n && sides.includes(h.dataset.side!) ? '' : 'none'
		}
		// The size is changed by hand only on a sticky: on a map's and a diagram's node
		// it is set by the text, and a handle would promise what the format does not keep.
		for (const g of this.grips) g.style.display = n && kind === 'sticky' ? '' : 'none'
		if (n) this.positionHandles()
	}

	private positionHandles() {
		const n = this.handleOwner
		if (!n) return
		// The handles must stay one size on screen, so we cancel the zoom.
		const k = 1 / this.cam.z
		// The offset is counted in world pixels, like the `at` themselves, but it is
		// made of two different measures: the fold circle's overhang travels with the
		// canvas, while the gap to the "plus" is screen-sized and so grows with distance.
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
		// The size handles stand exactly on the brims, with no offset: a sheet is
		// dragged by its edge, and a handle moved off it would lie about where that
		// edge is.
		const mid: Record<string, [number, number]> = {
			tl: [n.ax, n.ay],
			tr: [n.ax + n.aw, n.ay],
			br: [n.ax + n.aw, n.ay + n.ah],
			bl: [n.ax, n.ay + n.ah],
			t: [n.ax + n.aw / 2, n.ay],
			r: [n.ax + n.aw, n.ay + n.ah / 2],
			b: [n.ax + n.aw / 2, n.ay + n.ah],
			l: [n.ax, n.ay + n.ah / 2],
		}
		for (const g of this.grips) {
			const grip = g.dataset.grip!
			const [x, y] = mid[grip]!
			// A brim strip is as long as the whole side — and the side is a world one,
			// so on screen its length depends on the zoom. The thickness is set by the
			// styles, the length has to be computed: `scale(1/z)` cancels the zoom for
			// it too, so what goes in is the screen length, `world × z`.
			if (grip.length === 1) {
				const along = `${((grip === 't' || grip === 'b' ? n.aw : n.ah) * this.cam.z).toFixed(1)}px`
				if (grip === 't' || grip === 'b') g.style.width = along
				else g.style.height = along
			}
			g.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${k.toFixed(3)})`
		}
	}

	/**
	 * The hint line that follows the cursor while an edge is being created.
	 *
	 * A box rather than a node: the connector lays a link from a whole block as
	 * readily as from a node, and a block has a rectangle and nothing else. A node
	 * is a box by itself, so the drag from a handle passes one as it always did.
	 */
	setPreview(from: GeomBox | null, to: { x: number; y: number } | null) {
		if (!from || !to) {
			this.preview.style.display = 'none'
			return
		}
		this.preview.setAttribute('d', previewPath(from, to))
		this.preview.style.display = ''
	}

	/**
	 * A sheet that is not there yet — in its future place.
	 *
	 * There are two such places: the neighbour from the "plus", and the sheet picked
	 * on the rail that rides along with the cursor. The sheet is one and the same, so
	 * one place in the code draws it.
	 *
	 * The look is taken from the original sticky, and taken not as similar values but
	 * as the very same ones: the paper, the ink, the type size and the leading are
	 * read off its own element — `syncDom` and the size picking left them there. So
	 * the preview cannot drift apart from what will appear: there is nothing to
	 * drift, the properties are one.
	 *
	 * A sheet from the rail has no source at all, and `src` there is not a node but
	 * the name of a colour: the paper and the ink come from the palette, the type
	 * size from the ceiling of the automatic pick. It is the same size the created
	 * sheet will get: its words are short, and the pick has nothing to climb down from.
	 *
	 * The size and the place come from the same rule by which the creation itself
	 * lays a sheet down — otherwise the preview would show one thing while the press
	 * did another, and that would be worse than showing nothing.
	 */
	setSheet(src: Node | string | null, at: Rect | null, text = '') {
		const el = typeof src === 'string' ? null : src && this.els.get(src.uid)
		if ((!el && typeof src !== 'string') || !at) {
			this.sheet.style.display = 'none'
			return
		}
		if (el) {
			for (const key of ['--sfill', '--sink', '--sfs', '--slh']) {
				const v = el.style.getPropertyValue(key)
				if (v) this.sheet.style.setProperty(key, v)
				else this.sheet.style.removeProperty(key)
			}
		} else if (typeof src === 'string') {
			const st = stickySwatch(src)
			const sz = stickySize(FIT_TOP) ?? FIT_FLOOR
			this.sheet.style.setProperty('--sfill', st.fill)
			this.sheet.style.setProperty('--sink', st.ink)
			this.sheet.style.setProperty('--sfs', `${sz.fs}px`)
			this.sheet.style.setProperty('--slh', `${sz.lh}px`)
		}
		this.sheet.style.setProperty('--sw', `${at.w}px`)
		this.sheet.style.setProperty('--sh', `${at.h}px`)
		this.sheet.innerHTML = `<span class="mm-text">${renderInline(text)}</span>`
		this.sheet.style.display = ''
		this.sheet.style.transform = `translate3d(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px, 0)`
	}

	/**
	 * A translucent copy of the dragged node under the cursor.
	 * Not an outline but exactly a copy — that way it is clear at once what you are
	 * carrying when there are dozens of similar blocks on the canvas.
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

	/** A piece of edge from the future parent to the ghost — a connection preview. */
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
	 * The whole selection lives here: the application reports a set of uids, and the
	 * view itself removes the old marks and sets the new ones. Before, the class was
	 * hung by the application, and on the move to stable uids it stayed on the old
	 * key — the selection ring was not drawn at all, while it seemed that it was,
	 * because of the panel and the points beside the node.
	 */
	/** Highlighting a find — apart from the selection: one can search without picking. */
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
	/** The breaking strokes at crossings — one per edge. */
	private breaks = new Map<string, SVGPathElement>()

	/** The selection frame's rectangle, in screen coordinates. */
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

	/** The visible nodes that fell inside a world rectangle. */
	nodesInRect(r: { x: number; y: number; w: number; h: number }): Node[] {
		return this.allNodes().filter(
			(n) => n.x < r.x + r.w && r.x < n.x + n.w && n.y < r.y + r.h && r.y < n.y + n.h
		)
	}

	/** Puts out the message that is being moved right now. */
	markEdgeDragging(uid: string, on: boolean) {
		this.paths.get(uid)?.classList.toggle('dragging', on)
		this.heads.get(uid)?.classList.toggle('dragging', on)
		this.labels.get(uid)?.classList.toggle('dragging', on)
	}

	/** Highlighting the cell a card will land in. */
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

	/** The horizontal mark of an insertion place between neighbours. */
	setDropLine(r: { x: number; y: number; w: number } | null) {
		if (!r) {
			this.dropLine.style.display = 'none'
			return
		}
		this.dropLine.style.display = ''
		this.dropLine.style.width = `${Math.max(r.w, 40)}px`
		this.dropLine.style.transform = `translate3d(${r.x.toFixed(1)}px, ${r.y.toFixed(1)}px, 0)`
	}

	/** All the visible nodes with geometry — for computing a drag target. */
	visibleNodes(): Node[] {
		return this.allNodes()
	}

	blockOfNode(n: Node): Block | null {
		for (const b of this.doc?.blocks ?? []) if (b.nodes.includes(n)) return b
		return null
	}

	/**
	 * Before an edit we show the source markdown, not the rendered result.
	 *
	 * Back again the text is drawn by the common `drawText` — the same one the
	 * rebuild draws a node with. The "already drawn" mark has to be cleared first:
	 * during the edit the node held the source, while the mark said all along that
	 * what was there was finished HTML, and the drawer would have believed it and
	 * done nothing.
	 */
	/**
	 * `src` — what to put under the cursor instead of the node's own text. It is
	 * needed by a sheet that is a window into a document: on the canvas lies a
	 * link, and what is edited is the document's file. Whose text it is the view
	 * does not decide — it only shows what it was handed.
	 */
	showRawText(n: Node, raw: boolean, src?: string) {
		const el = this.els.get(n.uid)
		if (!el) return
		const span = this.textOf(el)
		if (raw) {
			span.textContent = src ?? n.text
			return
		}
		// The edit may have cut the text into several pieces: parsing a paste of
		// multi-line text, the browser puts every line into an element of its own.
		// All the typed text has already been carried over into the model and is
		// about to be drawn anew in the first of them, so the rest are a second copy
		// of the same lines, and it would be left hanging on the canvas. Removing
		// them is only allowed here, on the way out: during the edit they would be
		// the lines under the cursor.
		for (const extra of [...el.querySelectorAll('.mm-text')].slice(1)) extra.remove()
		delete span.dataset.src
		const b = this.blockOfNode(n)
		if (b) this.drawText(b, n, span)
	}

	labelOf(edgeId: string) {
		return this.labels.get(edgeId)
	}

	/** World → screen: for the panels that live outside the transformed canvas. */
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
		for (const l of this.allLinks()) {
			if (l.uid !== edgeId) continue
			const g = linkGeom(l)
			return g ? this.worldToScreen(g.mid.x, g.mid.y) : null
		}
		return null
	}

	/**
	 * A block's caption, by its number. A link drag may end on it, and the mark that
	 * it may is put on the caption itself.
	 */
	titleOf(i: number): HTMLElement | null {
		return this.titleLayer.querySelector(`.mm-title[data-block="${i}"]`)
	}

	/**
	 * The block whose caption is under a screen point — for finishing a link drag.
	 *
	 * The caption is the only part of a block that is the block itself rather than
	 * something inside it: everywhere else one points at a node. So a whole diagram
	 * becomes a link's end exactly here.
	 */
	blockTitleAt(clientX: number, clientY: number): number | null {
		const el = document.elementFromPoint(clientX, clientY)
		const t = (el as HTMLElement | null)?.closest('.mm-title') as HTMLElement | null
		return t?.dataset.block ? Number(t.dataset.block) : null
	}

	/** The node under a screen point — for finishing an edge drag. */
	nodeAt(clientX: number, clientY: number): string | null {
		const el = document.elementFromPoint(clientX, clientY)
		const node = (el as HTMLElement | null)?.closest('.mm-node') as HTMLElement | null
		return node?.dataset.id ?? null
	}

	/** The node is about to disappear: we play it out and remove it after. */
	markDying(nodes: Node[]) {
		for (const n of nodes) {
			n.sAlive = n.alive
			this.dying.push(n)
		}
	}

	/**
	 * The type size the sticky is set in right now: a written `size=` or one picked
	 * automatically — on screen it is one and the same number, and the panel must
	 * step from it. `null` — there is no size in the DOM: the sticky is not drawn or
	 * is set in the styles' default.
	 */
	stickyFontSize(id: string): number | null {
		const el = this.els.get(id)
		if (!el) return null
		const v = parseFloat(el.style.getPropertyValue('--sfs'))
		return Number.isFinite(v) ? v : null
	}

	/**
	 * Where a shown "plus" stands on the screen — asked by whoever must not cover
	 * it. `null` when there is no such point or it is hidden.
	 */
	handleRect(side: string): DOMRect | null {
		const h = this.handles.find((x) => x.dataset.side === side)
		return h && h.style.display !== 'none' ? h.getBoundingClientRect() : null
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
