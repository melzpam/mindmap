/*
 * The left panel: a list of documents grouped by project.
 *
 * The panel knows nothing about the canvas or about parsing markdown — it can
 * only read and write text through Store and report outwards that the document
 * has changed. So everything below is a list, a menu and renaming in place; not
 * a single call towards the diagram.
 *
 * There are deliberately no browser dialogs here: `prompt` seizes focus and tears
 * the selection on the canvas, while `confirm` covers half the screen on a phone.
 * A name is edited right in its row, deleting asks for confirmation by the same
 * menu item that starts it.
 */

import { openMenu, type MenuItem } from './menu.ts'
import type { Store } from './store.ts'

export interface LibraryHooks {
	/** The current markdown — take it before leaving the document. */
	read(): string
	/** Open another document on the canvas. */
	open(md: string): void
	/** The panel took (or gave back) this many pixels on the left. */
	shift(dx: number): void
	/**
	 * The panel is open or hidden — remember which way to open from now on. The
	 * panel deliberately has no storage of its own: it can read and write only the
	 * documents' text, and even that through `Store`.
	 */
	remember(open: boolean): void
}

const esc = (s: string) =>
	s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

const ICON = {
	add: '<svg viewBox="0 0 20 20"><path d="M10 4v12M4 10h12"/></svg>',
	more: '<svg viewBox="0 0 20 20"><circle cx="4.5" cy="10" r="1.1"/><circle cx="10" cy="10" r="1.1"/><circle cx="15.5" cy="10" r="1.1"/></svg>',
	fold: '<svg viewBox="0 0 20 20"><path d="M7 5l6 5-6 5"/></svg>',
}

export class Library {
	private el: HTMLElement
	private list: HTMLElement
	private store: Store
	private hooks: LibraryHooks
	private open = false
	/** The row being renamed right now — so a redraw does not wipe the input. */
	private editing: string | null = null

	constructor(host: HTMLElement, store: Store, hooks: LibraryHooks) {
		this.store = store
		this.hooks = hooks

		this.el = document.createElement('aside')
		this.el.className = 'libpane'
		this.el.innerHTML = `
			<div class="libpane-head">
				<span>documents</span>
				<span class="libpane-acts">
					<button data-a="new-doc" title="New document">${ICON.add}</button>
					<button data-a="close" title="Hide">✕</button>
				</span>
			</div>
			<div class="liblist"></div>
			<button class="libpane-foot" data-a="new-project">${ICON.add}<span>Project</span></button>`
		host.appendChild(this.el)
		this.list = this.el.querySelector('.liblist')!

		this.el.addEventListener('click', (e) => this.onClick(e))
		this.el.addEventListener('dblclick', (e) => this.onDblClick(e))
		// Rotating the phone changes the panel's width: on a narrow screen it takes the
		// whole screen, and the "whole screen" after a rotation is a different one.
		window.addEventListener('resize', () => {
			if (this.open) this.toggle(true)
		})
		this.refresh()
	}

	get id(): string | null {
		return this.store.lib.current
	}

	/** The panel is open: the checkmark in the documents menu is drawn by this. */
	get shown(): boolean {
		return this.open
	}

	toggle(on = !this.open) {
		const was = this.open ? this.width() : 0
		const now = on ? this.width() : 0
		this.open = on
		this.el.classList.toggle('on', on)
		document.getElementById('app')!.style.setProperty('--lib', `${now}px`)
		// The canvas shifted right by the panel's width — the camera goes to meet it,
		// so the diagram stays in the same place on screen instead of jumping.
		if (now !== was) this.hooks.shift(now - was)
		if (on) this.refresh()
		this.hooks.remember(on)
	}

	/**
	 * On a phone the panel takes the whole screen: beside it there would be a strip
	 * of canvas a finger wide anyway, and once a document is chosen the panel goes
	 * away.
	 */
	private width() {
		return window.innerWidth <= 760 ? window.innerWidth : 240
	}

	/** Write the current document into the library. */
	save() {
		const id = this.store.lib.current
		if (id) this.store.write(id, this.hooks.read())
		this.refresh()
	}

	refresh() {
		// While a name is edited, a redraw would take the field away with what was typed.
		if (!this.open || this.editing) return
		const cur = this.store.lib.current
		const rows = this.store
			.groups()
			.map(({ project, docs }) => {
				const head = project
					? `<button class="libgroup ${project.collapsed ? 'closed' : ''}" data-p="${project.id}">
							${ICON.fold}<span class="libname" data-name="p:${project.id}">${esc(project.name)}</span>
							<span class="libcount">${docs.length}</span>
						</button>
						<button class="libdots" data-menu="p:${project.id}" title="More">${ICON.more}</button>`
					: docs.length
						? '<div class="libgroup plain">No project</div>'
						: ''
				const body =
					project?.collapsed
						? ''
						: docs
								.map(
									(d) => `<div class="libdoc ${d.id === cur ? 'on' : ''}" data-d="${d.id}">
										<span class="libname" data-name="d:${d.id}">${esc(d.title)}</span>
										<button class="libdots" data-menu="d:${d.id}" title="More">${ICON.more}</button>
									</div>`
								)
								.join('')
				return `<div class="libsec">${head}${body}</div>`
			})
			.join('')
		this.list.innerHTML = rows || '<div class="libempty">Nothing yet</div>'
	}

	private onClick(e: MouseEvent) {
		const t = e.target as HTMLElement
		const act = t.closest('[data-a]') as HTMLElement | null
		if (act) {
			const a = act.dataset.a
			if (a === 'close') this.toggle(false)
			else if (a === 'new-doc') this.newDoc()
			else if (a === 'new-project') this.newProject()
			return
		}
		const dots = t.closest('[data-menu]') as HTMLElement | null
		if (dots) {
			this.openMenu(dots)
			return
		}
		const group = t.closest('[data-p]') as HTMLElement | null
		if (group) {
			this.store.toggleProject(group.dataset.p!)
			this.refresh()
			return
		}
		const row = t.closest('[data-d]') as HTMLElement | null
		if (row) this.switchTo(row.dataset.d!)
	}

	private onDblClick(e: MouseEvent) {
		const name = (e.target as HTMLElement).closest('[data-name]') as HTMLElement | null
		if (name) this.renameAt(name)
	}

	/** Open a document by identifier: ⌘K searches the whole library. */
	openDoc(id: string) {
		this.switchTo(id)
	}

	private switchTo(id: string) {
		if (id === this.store.lib.current) {
			if (window.innerWidth <= 760) this.toggle(false)
			return
		}
		this.save()
		this.store.setCurrent(id)
		this.hooks.open(this.store.text(id))
		this.refresh()
		// On a phone the panel covers the whole canvas: chosen — we get out of the way.
		if (window.innerWidth <= 760) this.toggle(false)
	}

	/** Create and open an empty document. Called by the panel and the documents menu. */
	newDoc(project: string | null = null) {
		this.save()
		const id = this.store.create('# New document\n\n- Idea\n  - Branch\n', project)
		this.store.setCurrent(id)
		this.hooks.open(this.store.text(id))
		this.refresh()
		const row = this.list.querySelector(`[data-name="d:${id}"]`) as HTMLElement | null
		// A name is edited in the panel's row — it can only be asked for where that
		// row exists. From the menu a document is created simply as a "New document":
		// its title is visible on the canvas anyway, and is edited right there.
		if (row) this.renameAt(row)
	}

	private newProject() {
		const id = this.store.addProject('Project')
		this.refresh()
		const row = this.list.querySelector(`[data-name="p:${id}"]`) as HTMLElement | null
		if (row) this.renameAt(row)
	}

	/** The name is edited right in the row: a field appears in the text's place. */
	private renameAt(span: HTMLElement) {
		const key = span.dataset.name!
		if (this.editing === key) return
		this.editing = key
		const input = document.createElement('input')
		input.className = 'libedit'
		input.value = span.textContent ?? ''
		span.replaceWith(input)
		input.focus()
		input.select()

		const done = (commit: boolean) => {
			if (this.editing !== key) return
			this.editing = null
			const value = input.value.trim()
			if (commit && value) {
				const [kind, id] = [key.slice(0, 1), key.slice(2)]
				if (kind === 'p') this.store.renameProject(id, value)
				else {
					const md = this.store.rename(id, value)
					// Renaming rewrites the heading in the text itself,
					// so an open document has to be re-read.
					if (id === this.store.lib.current) this.hooks.open(md)
				}
			}
			this.refresh()
		}
		input.addEventListener('keydown', (e) => {
			if (e.key === 'Enter') done(true)
			else if (e.key === 'Escape') done(false)
			e.stopPropagation()
		})
		input.addEventListener('blur', () => done(true))
	}

	/**
	 * The row's menu. The contents are data, the rest is done by the shared
	 * primitive: a place at the screen edge, closing on Esc and outside,
	 * confirmation of deletion by the same line.
	 */
	private openMenu(dots: HTMLElement) {
		const key = dots.dataset.menu!
		const isDoc = key.startsWith('d:')
		const items: MenuItem[] = [{ kind: 'cmd', id: 'rename', title: 'Rename' }]
		if (isDoc) {
			items.push({ kind: 'cmd', id: 'dup', title: 'Duplicate' })
			items.push({ kind: 'head', title: 'Move' })
			for (const p of this.store.lib.projects) {
				items.push({ kind: 'cmd', id: `move:${p.id}`, title: p.name })
			}
			items.push({ kind: 'cmd', id: 'move:', title: 'No project' })
		}
		items.push({
			kind: 'cmd',
			id: 'del',
			title: 'Delete',
			danger: true,
			confirm: 'Delete for good',
		})
		openMenu(dots, items, (p) => this.onMenu(key, p.id))
	}

	private onMenu(key: string, act: string) {
		const isDoc = key.startsWith('d:')
		const id = key.slice(2)

		if (act === 'del') {
			if (isDoc) {
				this.store.remove(id)
				const next = this.store.lib.current
				this.hooks.open(next ? this.store.text(next) : '# New document\n\n- Idea\n')
				if (!next) this.store.setCurrent(this.store.create('# New document\n\n- Idea\n'))
			} else this.store.removeProject(id)
			this.refresh()
			return
		}

		if (act === 'rename') {
			const span = this.list.querySelector(`[data-name="${key}"]`) as HTMLElement | null
			if (span) this.renameAt(span)
			return
		}
		if (act === 'dup') {
			this.save()
			this.store.setCurrent(this.store.duplicate(id))
			this.hooks.open(this.store.text(this.store.lib.current!))
		} else if (act.startsWith('move:')) {
			this.store.move(id, act.slice(5) || null)
		}
		this.refresh()
	}
}
