/*
 * Одно выпадающее меню на всё приложение.
 *
 * Меню нужно уже четырём местам — библиотеке документов, верхней панели,
 * панели выделения и правому клику, — а четыре похожих меню разойдутся
 * в мелочах быстрее, чем их успеют написать: одно закроется по Esc, другое
 * нет; одно подвернётся у края экрана, другое вылезет за него.
 *
 * Поэтому меню здесь одно, и одно оно физически: открытым может быть ровно
 * одно окно — то же решение, что у Whimsical, где это отдельное состояние
 * `active-submenu`. Содержимое задаётся данными, а не разметкой: вызывающая
 * сторона описывает строки и получает обратно идентификатор выбранного.
 * Про команды, холст и документ меню не знает ничего.
 */

import { escapeHtml } from './inline.ts'
import type { Rect, Size } from './types.ts'

/** Строка меню. */
export type MenuItem =
	| {
			kind: 'cmd'
			id: string
			title: string
			/** Второй путь к тому же самому: шорткат или markdown-сокращение. */
			hint?: string
			/** Тумблер включён. */
			on?: boolean
			danger?: boolean
			/** Опасное действие подтверждается этой же строкой, текст — отсюда. */
			confirm?: string
	  }
	| {
			/** Выбор одного из нескольких: рисуется сегментами в одну строку. */
			kind: 'pick'
			id: string
			title: string
			value: string
			options: { value: string; title: string }[]
	  }
	| {
			/**
			 * Палитра значков: формы, цвета, выравнивания. Отдельный вид строки,
			 * потому что выбирают их глазами, а не по названию, — списком из
			 * одиннадцати подписей никто не пользуется.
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
	/** У строки-выбора — что выбрали. */
	value?: string
}

/** Зазор между якорем и меню и отступ от края экрана. */
const GAP = 4
const EDGE = 8

/**
 * Куда поставить меню: под якорем, если влезает, над ним, если внизу места
 * нет, и в любом случае не за краем экрана.
 *
 * Счёт отдельно от DOM, потому что ошибаются тут именно в арифметике: меню
 * у нижней кнопки уезжает за экран, а у правой — за правый край, и поймать
 * это глазами можно только на том размере окна, на котором смотрели.
 */
export function place(anchor: Rect, menu: Size, screen: Size, gap = GAP): { x: number; y: number } {
	const x = Math.max(EDGE, Math.min(anchor.x, screen.w - menu.w - EDGE))
	const below = anchor.y + anchor.h + gap
	const above = anchor.y - menu.h - gap
	// Низ предпочтительнее: меню раскрывается от кнопки вниз, как ожидают.
	// Верх — только когда внизу не помещается целиком.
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
 * Якорь, по которому меню только что закрылось. Нажатие мимо закрывает меню
 * раньше, чем до кнопки дойдёт клик, — без этой памяти повторное нажатие
 * по той же кнопке открывало бы меню заново вместо того, чтобы гасить его.
 */
let justClosed: Element | null = null

const rectOf = (d: DOMRect): Rect => ({ x: d.x, y: d.y, w: d.width, h: d.height })

function ensure(): HTMLElement {
	if (el) return el
	const box = document.createElement('div')
	box.className = 'mm-menu'
	// Внутрь приложения, а не в body: шкура живёт классом на `#app`, и меню
	// за его пределами осталось бы без цветов.
	box.tabIndex = -1
	;(document.getElementById('app') ?? document.body).appendChild(box)
	box.addEventListener('click', onClick)
	document.addEventListener('pointerdown', onOutside, true)
	window.addEventListener('keydown', onKey, true)
	// Меню стоит в экранных координатах: после смены размеров окна оно
	// указывало бы не на свою кнопку.
	window.addEventListener('resize', () => closeMenu())
	el = box
	return box
}

export function menuOpen(): boolean {
	return !!el?.classList.contains('on')
}

/** Открыть меню у кнопки (или у прямоугольника — для правого клика). */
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
	// Фокус на само окно, а не на первую строку: подсвечивать первую строку
	// при открытии мышью не за что. Стрелка перейдёт на неё сама.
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
		// Значки — наша же разметка из таблиц форм и выравниваний, не чужой ввод.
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
	// Галочка и шорткат делят одну колонку справа: у тумблеров шортката почти
	// не бывает, а когда бывает — помещаются оба.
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
		// Подтверждение той же строкой: окно браузера на телефоне закрывает
		// пол-экрана, и отменить его уже нельзя.
		btn.classList.add('armed')
		btn.textContent = it.confirm
		return
	}
	const pick: MenuPick = { id: it.id, value: btn.dataset.v }
	const cb = onPick
	// Сначала закрываемся, потом зовём: обработчик вправе открыть следующее
	// меню, и закрытие после вызова погасило бы как раз его.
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
	// Пока меню открыто, клавиши принадлежат ему: иначе стрелка уедет в холст
	// и переставит выделение под открытым меню, а ⌫ удалит узел.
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
	// Enter и пробел нажимают кнопку сами — своего кода им не нужно.
}
