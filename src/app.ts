import './style.css'
import exampleMd from './example.md?raw'
import { History } from './history'
import {
	addFlowBlock,
	addFlowNode,
	connect,
	disconnect,
	makeNode,
	parseDoc,
	removeFlowNode,
	serializeDoc,
} from './md'
import type { Block, Doc, Edge, FlowDirection, Node, NodeShape } from './types'
import { View } from './view'

const host = document.getElementById('app')!
const canvas = document.createElement('div')
host.appendChild(canvas)
const view = new View(canvas)
const history = new History()

let doc: Doc = parseDoc(exampleMd)
let selected: Node | null = null
let selectedEdge: Edge | null = null
let fileHandle: FileSystemFileHandle | null = null
let fileName = 'mindmap.md'

// ───────────────────────────── поиск по модели ───────────────────────────────

function blockOf(n: Node): Block | null {
	for (const b of doc.blocks) if (b.nodes.includes(n)) return b
	return null
}
function blockOfEdge(e: Edge): Block | null {
	for (const b of doc.blocks) if (b.edges.includes(e)) return b
	return null
}
function nodeById(id: string): Node | null {
	for (const b of doc.blocks) for (const n of b.nodes) if (n.id === id) return n
	return null
}
function edgeById(id: string): Edge | null {
	for (const b of doc.blocks) for (const e of b.edges) if (e.id === id) return e
	return null
}

// ───────────────────────────── выделение ─────────────────────────────────────

function select(n: Node | null) {
	if (selected) view.elementOf(selected.id)?.classList.remove('selected')
	selected = n
	selectedEdge = null
	view.selectEdge(null)
	if (n) view.elementOf(n.id)?.classList.add('selected')
	// Ручки связи есть только у схем: в карте структура задаётся вложенностью.
	view.showHandles(n && blockOf(n)?.kind === 'flow' ? n : null)
	refreshCtx()
}

function selectEdge(e: Edge | null) {
	if (selected) view.elementOf(selected.id)?.classList.remove('selected')
	selected = null
	view.showHandles(null)
	selectedEdge = e
	view.selectEdge(e?.id ?? null)
	refreshCtx()
}

// ───────────────────────────── изменения документа ───────────────────────────

function mutate(fn: () => void, mergeKey?: string) {
	history.push(doc, mergeKey)
	fn()
	view.relayout(true)
	refreshCtx()
	updateStats()
}

function applyDoc(next: Doc, fit = false) {
	doc = next
	selected = null
	selectedEdge = null
	view.setDoc(doc)
	if (fit) view.zoomToFit()
	refreshCtx()
	updateStats()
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

/** Куда смещать новый узел, чтобы он лёг по направлению потока. */
function flowOffset(dir: FlowDirection, n: Node): { x: number; y: number } {
	const gap = 90
	if (dir === 'LR') return { x: n.x + n.w + gap, y: n.y }
	if (dir === 'RL') return { x: n.x - n.w - gap, y: n.y }
	if (dir === 'BT') return { x: n.x, y: n.y - n.h - gap }
	return { x: n.x, y: n.y + n.h + gap }
}

function addFlowNext(from: Node, mode: 'next' | 'parallel') {
	const b = blockOf(from)
	if (!b || b.kind !== 'flow') return
	let created: Node | null = null

	mutate(() => {
		const node = addFlowNode(b, 'Шаг', 'rect')
		const at = flowOffset(b.dir, from)
		node.ax = from.ax + from.aw / 2
		node.ay = from.ay + from.ah / 2
		node.x = at.x
		node.y = at.y

		if (mode === 'next') {
			connect(b, from, node)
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

function setShape(n: Node, shape: NodeShape) {
	if (n.shape === shape) return
	mutate(() => {
		n.shape = shape
	})
	select(n)
}

function setDirection(b: Block, dir: FlowDirection) {
	if (b.dir === dir) return
	mutate(() => {
		b.dir = dir
	})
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
	if (!selected) return
	const n = selected
	const b = blockOf(n)
	if (!b) return

	if (b.kind === 'flow') {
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
	const ids = new Set(doomed.map((d) => d.id))
	const next = n.parent

	mutate(() => {
		next.children.splice(next.children.indexOf(n), 1)
		b.nodes = b.nodes.filter((x) => !ids.has(x.id))
		b.edges = b.edges.filter((e) => !ids.has(e.from.id) && !ids.has(e.to.id))
		view.markDying(doomed)
	})
	select(next)
}

function toggleCollapse(n: Node) {
	if (n.children.length === 0) return
	n.collapsed = !n.collapsed
	view.relayout(true)
}

// ───────────────────────────── правка текста ─────────────────────────────────

let editing: { node?: Node; edge?: Edge; el: HTMLElement } | null = null

function startEdit(n: Node, all = false) {
	const el = view.elementOf(n.id)
	if (!el) return
	history.push(doc, `text:${n.id}`)
	editing = { node: n, el }
	beginContentEdit(el, el.firstElementChild as HTMLElement, all)
}

function startEdgeEdit(e: Edge) {
	const b = blockOfEdge(e)
	if (!b) return
	if (!e.label) {
		mutate(() => {
			e.label = 'текст'
		})
	}
	history.push(doc, `label:${e.id}`)
	requestAnimationFrame(() => {
		const el = view.labelOf(e.id)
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

function endEdit(commit: boolean) {
	if (!editing) return
	const { node, edge, el } = editing
	editing = null
	el.removeAttribute('contenteditable')
	el.classList.remove('editing')
	const text = (el.textContent ?? '').trim()

	if (node) {
		if (commit && text && text !== node.text) {
			node.text = text
			view.relayout(true)
		} else {
			el.firstElementChild!.textContent = node.text
		}
	} else if (edge) {
		if (commit && text !== edge.label) {
			edge.label = text
			view.relayout(true)
		} else {
			el.textContent = edge.label
		}
	}
	el.blur()
	history.seal()
	updateStats()
}

// ───────────────────────────── указатель ─────────────────────────────────────

type Drag =
	| { kind: 'pan'; id: number; x: number; y: number; moved: number }
	| { kind: 'link'; id: number; from: Node; over: string | null }

let drag: Drag | null = null

canvas.addEventListener('pointerdown', (e) => {
	const t = e.target as HTMLElement
	const nodeEl = t.closest('.mm-node') as HTMLElement | null

	if (editing && nodeEl?.dataset.id !== editing.node?.id) endEdit(true)
	else if (editing && t.closest('.mm-label') !== editing.el) endEdit(true)

	// 1. ручка — тянем новую связь
	if (t.classList.contains('mm-handle') && selected) {
		drag = { kind: 'link', id: e.pointerId, from: selected, over: null }
		canvas.setPointerCapture(e.pointerId)
		e.preventDefault()
		return
	}

	// 2. узел — выделяем
	if (nodeEl && !nodeEl.hasAttribute('contenteditable')) {
		select(nodeById(nodeEl.dataset.id!))
		e.stopPropagation()
		return
	}
	if (nodeEl) return

	// 3. ребро — выделяем (ловим по широкой прозрачной копии)
	const hit = t.closest('.mm-edge-hit') as SVGPathElement | null
	if (hit?.dataset.edge) {
		selectEdge(edgeById(hit.dataset.edge))
		return
	}

	if (t.closest('.mm-label')) return

	// 4. фон — панорама
	drag = { kind: 'pan', id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 }
	canvas.classList.add('panning')
	canvas.setPointerCapture(e.pointerId)
})

canvas.addEventListener('pointermove', (e) => {
	if (!drag || e.pointerId !== drag.id) return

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
		drag.over = overId && overId !== drag.from.id ? overId : null
		if (drag.over) view.elementOf(drag.over)?.classList.add('droptarget')
	}
})

function endDrag(e: PointerEvent) {
	if (!drag || e.pointerId !== drag.id) return
	const d = drag
	drag = null
	canvas.releasePointerCapture?.(e.pointerId)

	if (d.kind === 'pan') {
		canvas.classList.remove('panning')
		if (d.moved < 4) {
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
canvas.addEventListener('pointerup', endDrag)
canvas.addEventListener('pointercancel', endDrag)

canvas.addEventListener(
	'wheel',
	(e) => {
		e.preventDefault()
		// Тачпад шлёт щипок как wheel с ctrlKey; обычная прокрутка — панорама.
		if (e.ctrlKey || e.metaKey) view.zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.01))
		else view.panBy(-e.deltaX, -e.deltaY)
	},
	{ passive: false }
)

canvas.addEventListener('dblclick', (e) => {
	const t = e.target as HTMLElement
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

// ───────────────────────────── клавиатура ────────────────────────────────────

window.addEventListener('keydown', (e) => {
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

	const mod = e.metaKey || e.ctrlKey
	if (mod && e.key.toLowerCase() === 'z') {
		e.preventDefault()
		if (e.shiftKey) redo()
		else undo()
		return
	}
	if (mod && e.key.toLowerCase() === 's') {
		e.preventDefault()
		void save()
		return
	}
	if (e.key === 'f' && !mod) {
		view.zoomToFit()
		return
	}

	if (selectedEdge) {
		if (e.key === 'Enter') {
			e.preventDefault()
			startEdgeEdit(selectedEdge)
		} else if (e.key === 'Delete' || e.key === 'Backspace') {
			e.preventDefault()
			deleteSelection()
		}
		return
	}
	if (!selected) return

	const b = blockOf(selected)
	const isFlow = b?.kind === 'flow'

	// Цифрами меняем форму — быстрее, чем целиться в панель.
	if (isFlow && /^[1-7]$/.test(e.key)) {
		e.preventDefault()
		setShape(selected, SHAPES[Number(e.key) - 1]!.id)
		return
	}

	switch (e.key) {
		case 'Tab':
			e.preventDefault()
			if (isFlow) addFlowNext(selected, 'next')
			else addTreeNode(selected, 'child')
			break
		case 'Enter':
			e.preventDefault()
			if (isFlow) addFlowNext(selected, 'parallel')
			else if (selected.parent) addTreeNode(selected, 'sibling')
			else addTreeNode(selected, 'child')
			break
		case ' ':
			if (isFlow) break
			e.preventDefault()
			toggleCollapse(selected)
			break
		case 'Delete':
		case 'Backspace':
			e.preventDefault()
			deleteSelection()
			break
		case 'ArrowLeft':
			if (isFlow) break
			e.preventDefault()
			if (selected.parent) select(selected.parent)
			break
		case 'ArrowRight':
			if (isFlow) break
			e.preventDefault()
			if (selected.children.length) {
				if (selected.collapsed) toggleCollapse(selected)
				select(selected.children[0]!)
			}
			break
		case 'ArrowUp':
		case 'ArrowDown': {
			if (isFlow) break
			e.preventDefault()
			const p = selected.parent
			if (!p) break
			const i = p.children.indexOf(selected)
			const j = e.key === 'ArrowUp' ? i - 1 : i + 1
			if (j >= 0 && j < p.children.length) select(p.children[j]!)
			break
		}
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

ctx.addEventListener('pointerdown', (e) => e.stopPropagation())
ctx.addEventListener('click', (e) => {
	const btn = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null
	if (!btn) return
	const { shape, dir, act } = btn.dataset
	if (shape && selected) setShape(selected, shape as NodeShape)
	else if (dir && selected) {
		const b = blockOf(selected)
		if (b) setDirection(b, dir as FlowDirection)
	} else if (act === 'del') deleteSelection()
	else if (act === 'label' && selectedEdge) startEdgeEdit(selectedEdge)
})

function refreshCtx() {
	if (selectedEdge) {
		const g = view.edgeMidScreen(selectedEdge.id)
		if (!g) {
			ctx.classList.remove('on')
			return
		}
		ctx.innerHTML = `
			<button data-act="label" class="wide">Подпись</button>
			<span class="sep"></span>
			<button data-act="del" class="danger" title="Удалить связь">
				<svg viewBox="0 0 20 20"><path d="M4 6h12M8 6V4h4v2M7 6l1 10h4l1-10"/></svg>
			</button>`
		place(g.x, g.y)
		return
	}

	const b = selected ? blockOf(selected) : null
	if (!selected || !b || b.kind !== 'flow') {
		ctx.classList.remove('on')
		return
	}

	ctx.innerHTML =
		SHAPES.map(
			(s, i) =>
				`<button data-shape="${s.id}" class="${selected!.shape === s.id ? 'on' : ''}" title="${s.title} (${i + 1})"><svg viewBox="0 0 20 20">${s.svg}</svg></button>`
		).join('') +
		'<span class="sep"></span>' +
		DIRS.map(
			(d) => `<button data-dir="${d}" class="wide ${b.dir === d ? 'on' : ''}" title="Направление потока">${d}</button>`
		).join('') +
		`<span class="sep"></span>
		 <button data-act="del" class="danger" title="Удалить узел">
			<svg viewBox="0 0 20 20"><path d="M4 6h12M8 6V4h4v2M7 6l1 10h4l1-10"/></svg>
		 </button>`

	const p = view.nodeTopScreen(selected)
	if (p) place(p.x, p.y)
}

function place(cxPx: number, cyPx: number) {
	ctx.classList.add('on')
	const r = ctx.getBoundingClientRect()
	const x = Math.max(8, Math.min(window.innerWidth - r.width - 8, cxPx - r.width / 2))
	const y = Math.max(8, cyPx - r.height - 14)
	ctx.style.left = `${x}px`
	ctx.style.top = `${y}px`
}

// Панель висит в экранных координатах, поэтому следует за камерой.
view.onCamera = () => refreshCtx()

// ───────────────────────────── файл ──────────────────────────────────────────

function load(md: string) {
	history.clear()
	applyDoc(parseDoc(md), true)
}

async function open() {
	const picker = (window as unknown as { showOpenFilePicker?: Function }).showOpenFilePicker
	if (picker) {
		try {
			const [handle] = await picker({
				types: [{ description: 'Markdown', accept: { 'text/markdown': ['.md', '.markdown'] } }],
			})
			fileHandle = handle
			fileName = handle.name
			load(await (await handle.getFile()).text())
		} catch {
			/* диалог закрыт */
		}
		return
	}
	const input = document.createElement('input')
	input.type = 'file'
	input.accept = '.md,.markdown,text/markdown'
	input.onchange = async () => {
		const f = input.files?.[0]
		if (!f) return
		fileName = f.name
		load(await f.text())
	}
	input.click()
}

async function save() {
	const md = serializeDoc(doc)
	if (fileHandle) {
		const w = await fileHandle.createWritable()
		await w.write(md)
		await w.close()
		flash(`Сохранено в ${fileName}`)
		return
	}
	const blob = new Blob([md], { type: 'text/markdown' })
	const a = document.createElement('a')
	a.href = URL.createObjectURL(blob)
	a.download = fileName
	a.click()
	URL.revokeObjectURL(a.href)
	flash('Файл выгружен')
}

// ───────────────────────────── верхняя панель ────────────────────────────────

const bar = document.createElement('div')
bar.className = 'bar top'
bar.innerHTML = `
  <button data-a="open">Открыть .md</button>
  <button data-a="save">Сохранить</button>
  <span class="sep"></span>
  <button data-a="undo" title="⌘Z">Отменить</button>
  <button data-a="redo" title="⌘⇧Z">Вернуть</button>
  <span class="sep"></span>
  <button data-a="newflow">Новая схема</button>
  <button data-a="sides">Две стороны</button>
  <button data-a="fit">По размеру</button>
  <span class="sep"></span>
  <span class="stat" id="stat"></span>`
host.appendChild(bar)

bar.addEventListener('click', (e) => {
	const a = (e.target as HTMLElement).dataset.a
	if (a === 'open') void open()
	else if (a === 'save') void save()
	else if (a === 'undo') undo()
	else if (a === 'redo') redo()
	else if (a === 'fit') view.zoomToFit()
	else if (a === 'sides') {
		view.opts.twoSided = !view.opts.twoSided
		view.relayout(true)
	} else if (a === 'newflow') {
		let b: Block | null = null
		mutate(() => {
			b = addFlowBlock(doc)
		})
		if (b) {
			select((b as Block).nodes[0]!)
			view.zoomToFit()
		}
	}
})

const hint = document.createElement('div')
hint.className = 'hint'
hint.innerHTML = `
  <b>Карта:</b> <kbd>Tab</kbd> ребёнок · <kbd>Enter</kbd> сосед · <kbd>Space</kbd> свернуть<br>
  <b>Схема:</b> <kbd>Tab</kbd> следующий шаг · <kbd>Enter</kbd> ветка рядом ·
  <kbd>1</kbd>–<kbd>7</kbd> форма · тянуть за кружок — связь<br>
  <b>Общее:</b> двойной клик — правка · <kbd>⌫</kbd> удалить · <kbd>F</kbd> вписать ·
  <kbd>⌘</kbd>+колесо — зум`
host.appendChild(hint)

function flash(text: string) {
	const stat = document.getElementById('stat')!
	stat.textContent = text
	setTimeout(updateStats, 1600)
}

function updateStats() {
	const nodes = doc.blocks.reduce((a, b) => a + b.nodes.filter((n) => !n.dummy).length, 0)
	const edges = doc.blocks.reduce((a, b) => a + b.edges.length, 0)
	const stat = document.getElementById('stat')
	if (stat) stat.textContent = `${doc.blocks.length} схем · ${nodes} узлов · ${edges} связей`
}

// ───────────────────────────── старт ─────────────────────────────────────────

view.setDoc(doc)
view.zoomToFit()
updateStats()
window.addEventListener('resize', () => view.zoomToFit())
;(window as unknown as { mm: unknown }).mm = {
	view,
	history,
	get doc() {
		return doc
	},
	load,
}
