/*
 * One dropdown menu for the whole application.
 *
 * A menu is already needed in four places — the document library, the top panel,
 * the selection panel and the right click — and four similar menus will drift in
 * details faster than they can be written: one closes on Esc, another does not;
 * one tucks itself in at the screen edge, another runs past it.
 *
 * So there is one menu here, and it is one physically: exactly one window can be
 * open — the same decision as in Whimsical, where this is a separate
 * `active-submenu` state. The contents are given by data, not by markup: the
 * caller describes the lines and gets back the identifier of the chosen one.
 * About commands, the canvas and the document the menu knows nothing.
 */

import { escapeHtml } from './inline.ts'
import type { Rect, Size } from './types.ts'

/** A menu line. */
export type MenuItem =
	| {
			kind: 'cmd'
			id: string
			title: string
			/** A second path to the same thing: a shortcut or a markdown shorthand. */
			hint?: string
			/** The toggle is on. */
			on?: boolean
			danger?: boolean
			/** A dangerous action is confirmed by this same line, the text from here. */
			confirm?: string
	  }
	| {
			/** A choice of one of several: drawn as segments in a single line. */
			kind: 'pick'
			id: string
			title: string
			value: string
			options: { value: string; title: string }[]
	  }
	| {
			/**
			 * A palette of marks: shapes, colours, alignments. A separate kind of line,
			 * because they are chosen by eye rather than by name — a list of eleven
			 * labels is of no use to anyone.
			 */
			kind: 'grid'
			id: string
			cols: number
			options: { value: string; title: string; icon?: string; style?: string; cls?: string; on?: boolean }[]
	  }
	| { kind: 'head'; title: string }
	| { kind: 'rule' }

export interface MenuPick {
	id: string
	/** For a choice line — what was chosen. */
	value?: string
}

/** The gap between the anchor and the menu, and the inset from the screen edge. */
const GAP = 4
const EDGE = 8

/**
 * Where to put the menu: under the anchor if it fits, above it if there is no
 * room below, and in any case not past the screen edge.
 *
 * Counted apart from the DOM, because the mistakes here are arithmetic ones: the
 * menu of a bottom button runs off the screen, that of a right one past the right
 * edge, and by eye that is caught only at the window size you happened to use.
 */
export function place(anchor: Rect, menu: Size, screen: Size, gap = GAP): { x: number; y: number } {
	const x = Math.max(EDGE, Math.min(anchor.x, screen.w - menu.w - EDGE))
	const below = anchor.y + anchor.h + gap
	const above = anchor.y - menu.h - gap
	// The bottom is preferred: the menu opens downwards from the button, as expected.
	// The top — only when it does not fit below in full.
	const y =
		below + menu.h <= screen.h - EDGE
			? below
			: above >= EDGE
				? above
				: Math.max(EDGE, screen.h - menu.h - EDGE)
	return { x, y }
}

let el: HTMLElement | null = null
let items: MenuItem[] = []
let onPick: ((p: MenuPick) => void) | null = null
let anchorEl: Element | null = null
/**
 * The anchor the menu has just closed from. A press outside closes the menu
 * before the click reaches the button — without this memory, pressing the same
 * button again would reopen the menu instead of putting it out.
 */
let justClosed: Element | null = null

const rectOf = (d: DOMRect): Rect => ({ x: d.x, y: d.y, w: d.width, h: d.height })

function ensure(): HTMLElement {
	if (el) return el
	const box = document.createElement('div')
	box.className = 'mm-menu'
	// Inside the application, not into body: the skin lives as a class on `#app`, and
	// a menu outside it would be left with no colours.
	box.tabIndex = -1
	;(document.getElementById('app') ?? document.body).appendChild(box)
	box.addEventListener('click', onClick)
	document.addEventListener('pointerdown', onOutside, true)
	window.addEventListener('keydown', onKey, true)
	// The menu stands in screen coordinates: after the window is resized it would
	// point at something other than its own button.
	window.addEventListener('resize', () => closeMenu())
	el = box
	return box
}

export function menuOpen(): boolean {
	return !!el?.classList.contains('on')
}

/** Open a menu at a button (or at a rectangle — for a right click). */
export function openMenu(anchor: Element | Rect, list: MenuItem[], pick: (p: MenuPick) => void) {
	const box = ensure()
	if (anchor instanceof Element && justClosed === anchor) return
	items = list
	onPick = pick
	anchorEl = anchor instanceof Element ? anchor : null
	box.innerHTML = list.map(row).join('')
	box.classList.add('on')
	const r = anchor instanceof Element ? rectOf(anchor.getBoundingClientRect()) : anchor
	const m = box.getBoundingClientRect()
	const p = place(r, { w: m.width, h: m.height }, { w: window.innerWidth, h: window.innerHeight })
	box.style.left = `${p.x}px`
	box.style.top = `${p.y}px`
	// Focus on the window itself, not on the first line: there is nothing to
	// highlight the first line for when it was opened with a mouse. An arrow will.
	box.focus()
}

export function closeMenu() {
	if (!el) return
	el.classList.remove('on')
	el.innerHTML = ''
	items = []
	onPick = null
	anchorEl = null
}

function row(it: MenuItem, i: number): string {
	if (it.kind === 'rule') return '<hr>'
	if (it.kind === 'head') return `<div class="mm-menu-head">${escapeHtml(it.title)}</div>`
	if (it.kind === 'grid') {
		// Marks are our own markup from the shape and alignment tables, not foreign input.
		const cells = it.options
			.map(
				(o) =>
					`<button data-i="${i}" data-v="${escapeHtml(o.value)}" class="${[o.cls, o.on ? 'on' : ''].filter(Boolean).join(' ')}" title="${escapeHtml(o.title)}"${o.style ? ` style="${escapeHtml(o.style)}"` : ''}>${o.icon ?? ''}</button>`
			)
			.join('')
		return `<div class="mm-menu-grid" style="--cols:${it.cols}">${cells}</div>`
	}
	if (it.kind === 'pick') {
		const opts = it.options
			.map(
				(o) =>
					`<button data-i="${i}" data-v="${escapeHtml(o.value)}" class="${o.value === it.value ? 'on' : ''}">${escapeHtml(o.title)}</button>`
			)
			.join('')
		return `<div class="mm-menu-row"><span>${escapeHtml(it.title)}</span><span class="mm-menu-seg">${opts}</span></div>`
	}
	// A checkmark and a shortcut share one column on the right: toggles almost never
	// have a shortcut, and when they do — both fit.
	const hint = [it.on ? '✓' : '', it.hint ?? ''].filter(Boolean).join(' ')
	return (
		`<button data-i="${i}"${it.danger ? ' class="danger"' : ''}>${escapeHtml(it.title)}` +
		(hint ? `<span class="mm-menu-hint">${escapeHtml(hint)}</span>` : '') +
		'</button>'
	)
}

function onClick(e: MouseEvent) {
	const btn = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null
	if (!btn) return
	const it = items[Number(btn.dataset.i)]
	if (!it || it.kind === 'head' || it.kind === 'rule') return
	if (it.kind === 'cmd' && it.confirm && !btn.classList.contains('armed')) {
		// Confirmation by the same line: the browser's own window covers half the
		// screen on a phone, and it can no longer be dismissed.
		btn.classList.add('armed')
		btn.textContent = it.confirm
		return
	}
	const pick: MenuPick = { id: it.id, value: btn.dataset.v }
	const cb = onPick
	// First we close, then we call: the handler is free to open the next menu, and
	// closing after the call would put out exactly that one.
	closeMenu()
	cb?.(pick)
}

function onOutside(e: PointerEvent) {
	if (!menuOpen() || !el) return
	const t = e.target as Element
	if (el.contains(t)) return
	justClosed = anchorEl?.contains(t) ? anchorEl : null
	closeMenu()
	if (justClosed) setTimeout(() => (justClosed = null), 500)
}

function onKey(e: KeyboardEvent) {
	if (!menuOpen() || !el) return
	// While the menu is open, the keys belong to it: otherwise an arrow would go
	// into the canvas and move the selection under the open menu, and ⌫ delete a node.
	e.stopPropagation()
	const btns = [...el.querySelectorAll('button')] as HTMLButtonElement[]
	const i = btns.indexOf(document.activeElement as HTMLButtonElement)
	if (e.key === 'Escape') {
		e.preventDefault()
		const back = anchorEl as HTMLElement | null
		closeMenu()
		back?.focus?.()
	} else if (e.key === 'ArrowDown' && btns.length) {
		e.preventDefault()
		btns[(i + 1) % btns.length]!.focus()
	} else if (e.key === 'ArrowUp' && btns.length) {
		e.preventDefault()
		btns[i < 0 ? btns.length - 1 : (i - 1 + btns.length) % btns.length]!.focus()
	}
	// Enter and space press the button themselves — they need no code of their own.
}
