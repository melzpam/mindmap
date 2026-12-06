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
import { FAVOURITES, type Store } from './store.ts'

export interface LibraryHooks {
	/** The current markdown — take it before leaving the document. */
	read(): string
	/** Open another document on the canvas. */
	open(md: string): void
	/**
	 * The panel is on its way out (or away) and takes this many pixels of the canvas
	 * on the left; a negative number gives them back. Said before the width itself
	 * changes, so that the canvas can still be measured as it stands.
	 */
	resize(dx: number): void
	/**
	 * The panel is open or hidden — remember which way to open from now on. The
	 * panel deliberately has no storage of its own: it can read and write only the
	 * documents' text, and even that through `Store`.
	 */
	remember(open: boolean): void
	/**
	 * The library has changed something the canvas's chrome shows as well — the
	 * name, the project, the star. The panel knows nothing of that chrome and must
	 * not: it simply says that there is something to redraw.
	 */
	changed?(): void
}

/** When a document was last written, in words: the row at the foot of its menu. */
function whenTouched(at: number): string {
	const min = Math.round((Date.now() - at) / 60000)
	if (min < 1) return 'changed just now'
	if (min < 60) return `changed ${min} min ago`
	const h = Math.round(min / 60)
	if (h < 24) return `changed ${h} h ago`
	return `changed on ${new Date(at).toISOString().slice(0, 10)}`
}

const esc = (s: string) =>
	s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

const ICON = {
	add: '<svg viewBox="0 0 20 20"><path d="M10 4v12M4 10h12"/></svg>',
	more: '<svg viewBox="0 0 20 20"><circle cx="4.5" cy="10" r="1.1"/><circle cx="10" cy="10" r="1.1"/><circle cx="15.5" cy="10" r="1.1"/></svg>',
	fold: '<svg viewBox="0 0 20 20"><path d="M7 5l6 5-6 5"/></svg>',
	rule: '<svg viewBox="0 0 20 20"><path d="M3 10h14"/></svg>',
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
			<div class="libpane-foot">
				<button data-a="new-project">${ICON.add}<span>Project</span></button>
				<button data-a="new-rule">${ICON.rule}<span>Separator</span></button>
			</div>`
		host.appendChild(this.el)
		this.list = this.el.querySelector('.liblist')!
		// From the very first frame the panel stands beyond the left edge of the
		// screen, and out of the keyboard's reach while it is there.
		this.el.toggleAttribute('inert', true)
		this.sync()

		this.el.addEventListener('click', (e) => this.onClick(e))
		this.el.addEventListener('dblclick', (e) => this.onDblClick(e))
		// Rotating the phone changes the panel's width: on a narrow screen it takes the
		// whole screen, and the "whole screen" after a rotation is a different one.
		window.addEventListener('resize', () => this.sync())
		this.refresh()
	}

	get id(): string | null {
		return this.store.lib.current
	}

	/** The panel is open: the checkmark in the documents menu is drawn by this. */
	get shown(): boolean {
		return this.open
	}

	/**
	 * Out with the panel, or away with it. `glide` is false for the one call that
	 * puts the panel back at startup: there it is simply there from the first frame,
	 * with no journey to make and no camera to recount — the fit at the end of the
	 * startup already counts the room the panel has taken.
	 */
	toggle(on = !this.open, glide = true) {
		const was = this.open ? this.width() : 0
		const now = on ? this.width() : 0
		this.open = on
		// Before the width changes, while the canvas still stands as it was: the
		// application measures it from there and follows it to the other end.
		if (glide && now !== was) this.hooks.resize(now - was)
		this.sync()
		this.el.classList.toggle('on', on)
		this.el.toggleAttribute('inert', !on)
		if (on) this.refresh()
		this.hooks.remember(on)
	}

	/**
	 * Two widths. The panel's own (`--libw`) it keeps whether it is out or away: away
	 * it stands beyond the left edge by exactly this much, and from there it comes
	 * out. The other (`--lib`) is what the canvas and the chrome around it give up,
	 * and it is zero while the panel is away — nothing is taken by a panel that is
	 * not there.
	 */
	private sync() {
		const app = document.getElementById('app')!.style
		app.setProperty('--libw', `${this.width()}px`)
		app.setProperty('--lib', this.open ? `${this.width()}px` : '0px')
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
		// The chrome around the canvas shows the same things — the name of the
		// document, its project, its star — and learns of a change from here. Before
		// the early return below: the panel may be shut while the name in the upper
		// panel is in plain sight.
		this.hooks.changed?.()
		// While a name is edited, a redraw would take the field away with what was typed.
		if (!this.open || this.editing) return
		const cur = this.store.lib.current
		const rows = this.store
			.groups()
			.map(({ project, docs }) => {
				// The starred ones are a group without a menu and without a fold: there is
				// nothing to rename there, nothing to delete and nothing to move into it.
				const head = project?.id === FAVOURITES.id
					? `<div class="libgroup plain">${esc(project.name)}<span class="libcount">${docs.length}</span></div>`
					: project?.rule
					// A separator is a row with nothing in it but a line, and the caption
					// before that line when one is given. It is renamed and deleted by the
					// same menu as a project: it stands in the same list, by the same
					// identifier.
					? `<div class="libhead librule">
							<span class="libname" data-name="p:${project.id}">${esc(project.name)}</span>
							<button class="libdots" data-menu="p:${project.id}" title="More">${ICON.more}</button>
						</div>`
					: project
					// A box of its own around the two buttons. A button cannot hold a
					// button, so a project's dots cannot lie inside the row the way a
					// document's do — and a sibling with no box to lie against lay
					// against the panel instead: measured, the dots of the row at y 47
					// stood at y 698, in the middle of the panel, invisible, and the
					// project's menu — renaming and deleting — could not be reached at
					// all.
					? `<div class="libhead">
							<button class="libgroup ${project.collapsed ? 'closed' : ''}" data-p="${project.id}">
								${ICON.fold}<span class="libname" data-name="p:${project.id}">${esc(project.name)}</span>
								<span class="libcount">${docs.length}</span>
							</button>
							<button class="libdots" data-menu="p:${project.id}" title="More">${ICON.more}</button>
						</div>`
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
			else if (a === 'new-rule') this.newRule()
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

	/**
	 * A separator, and straight into naming it — as with a project. There is nothing
	 * to type for a bare line: Escape, and the row stays a line with no caption.
	 */
	private newRule() {
		const id = this.store.addRule()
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
			const [kind, id] = [key.slice(0, 1), key.slice(2)]
			// An empty row of the list is let through: for a separator that is the
			// whole of it — a line with no caption — and a project's own name the store
			// keeps as it was. A document's name is not let through: it is the heading
			// in the text itself, and the text would be left headless.
			if (commit && (value || kind === 'p')) {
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
	/**
	 * The menu of the open document, asked for from outside — by the name in the
	 * upper panel. The rows are the same as the row's own in the panel, and that is
	 * the point: two lists of what can be done to a document would diverge by the
	 * third change. `renameHere` is given when there is a better place to edit the
	 * name than the panel's row — in the panel the row may simply not exist, the
	 * panel being closed.
	 */
	menuFor(anchor: HTMLElement, id: string, renameHere?: () => void) {
		this.openMenu(anchor, `d:${id}`, renameHere)
	}

	private openMenu(dots: HTMLElement, at = dots.dataset.menu!, renameHere?: () => void) {
		const key = at
		const isDoc = key.startsWith('d:')
		const items: MenuItem[] = [{ kind: 'cmd', id: 'rename', title: 'Rename' }]
		if (isDoc) {
			const m = this.store.lib.docs.find((d) => d.id === key.slice(2))
			items.push({ kind: 'cmd', id: 'fav', title: m?.fav ? 'Remove the star' : 'Star', on: !!m?.fav })
			items.push({ kind: 'cmd', id: 'dup', title: 'Duplicate' })
			items.push({ kind: 'head', title: 'Move' })
			for (const p of this.store.lib.projects) {
				// A separator holds no documents: it stands in this list, but there is
				// nothing to move into a line.
				if (p.rule) continue
				items.push({ kind: 'cmd', id: `move:${p.id}`, title: p.name })
			}
			items.push({ kind: 'cmd', id: 'move:', title: 'No project' })
		} else {
			// Where a row stands is the only other thing one can do to a project or a
			// separator. The list keeps the order things were made in, and a separator
			// made last stands at the foot, where it divides nothing.
			const ps = this.store.lib.projects
			const i = ps.findIndex((x) => x.id === key.slice(2))
			if (i > 0) items.push({ kind: 'cmd', id: 'up', title: 'Move up' })
			if (i >= 0 && i < ps.length - 1) items.push({ kind: 'cmd', id: 'down', title: 'Move down' })
		}
		items.push({
			kind: 'cmd',
			id: 'del',
			title: 'Delete',
			danger: true,
			confirm: 'Delete for good',
		})
		// When it was last written. The only thing the library knows about a document
		// that the document itself does not say; without it the index holds a date
		// nobody has ever seen.
		if (isDoc) {
			const m = this.store.lib.docs.find((d) => d.id === key.slice(2))
			if (m) items.push({ kind: 'rule' }, { kind: 'head', title: whenTouched(m.updated) })
		}
		openMenu(dots, items, (p) => this.onMenu(key, p.id, renameHere))
	}

	private onMenu(key: string, act: string, renameHere?: () => void) {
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

		if (act === 'up' || act === 'down') {
			this.store.moveProject(id, act === 'up' ? -1 : 1)
			this.refresh()
			return
		}

		if (act === 'rename') {
			if (renameHere) {
				renameHere()
				return
			}
			const span = this.list.querySelector(`[data-name="${key}"]`) as HTMLElement | null
			if (span) this.renameAt(span)
			return
		}
		if (act === 'fav') {
			const m = this.store.lib.docs.find((d) => d.id === id)
			this.store.setFav(id, !m?.fav)
			this.refresh()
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
