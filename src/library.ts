/*
 * Левая панель: список документов, сгруппированный по проектам.
 *
 * Панель ничего не знает ни про холст, ни про разбор markdown — она умеет
 * только читать и писать текст через Store и сообщать наружу, что документ
 * сменился. Поэтому всё, что ниже, — это список, меню и переименование
 * на месте; ни одного вызова в сторону схемы.
 *
 * Диалогов браузера здесь нет намеренно: `prompt` перехватывает фокус и рвёт
 * выделение на холсте, а `confirm` на телефоне перекрывает пол-экрана. Имя
 * правится прямо в строке, удаление спрашивает подтверждение тем же пунктом
 * меню, который его и запускает.
 */

import type { Store } from './store.ts'

export interface LibraryHooks {
	/** Текущий markdown — забрать перед тем, как уйти с документа. */
	read(): string
	/** Открыть другой документ на холсте. */
	open(md: string): void
	/** Панель забрала (или вернула) столько пикселей слева. */
	shift(dx: number): void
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
	private menu: HTMLElement
	private store: Store
	private hooks: LibraryHooks
	private open = false
	/** Строка, которую сейчас переименовывают, — чтобы не затирать ввод перерисовкой. */
	private editing: string | null = null

	constructor(host: HTMLElement, store: Store, hooks: LibraryHooks) {
		this.store = store
		this.hooks = hooks

		this.el = document.createElement('aside')
		this.el.className = 'libpane'
		this.el.innerHTML = `
			<div class="libpane-head">
				<span>документы</span>
				<span class="libpane-acts">
					<button data-a="new-doc" title="Новый документ">${ICON.add}</button>
					<button data-a="close" title="Скрыть">✕</button>
				</span>
			</div>
			<div class="liblist"></div>
			<button class="libpane-foot" data-a="new-project">${ICON.add}<span>Проект</span></button>`
		host.appendChild(this.el)
		this.list = this.el.querySelector('.liblist')!

		this.menu = document.createElement('div')
		this.menu.className = 'libmenu'
		host.appendChild(this.menu)

		this.el.addEventListener('click', (e) => this.onClick(e))
		this.el.addEventListener('dblclick', (e) => this.onDblClick(e))
		this.menu.addEventListener('click', (e) => this.onMenu(e))
		// Меню закрывается от любого нажатия мимо него — в том числе по холсту.
		document.addEventListener('pointerdown', (e) => {
			if (!this.menu.contains(e.target as HTMLElement)) this.closeMenu()
		})
		// Поворот телефона меняет ширину панели: на узком экране она во весь
		// экран, а «весь экран» после поворота уже другой.
		window.addEventListener('resize', () => {
			if (this.open) this.toggle(true)
		})
		this.refresh()
	}

	get id(): string | null {
		return this.store.lib.current
	}

	toggle(on = !this.open) {
		const was = this.open ? this.width() : 0
		const now = on ? this.width() : 0
		this.open = on
		this.el.classList.toggle('on', on)
		document.getElementById('app')!.style.setProperty('--lib', `${now}px`)
		// Холст сдвинулся вправо на ширину панели — камера идёт навстречу,
		// чтобы схема осталась на том же месте экрана, а не прыгнула.
		if (now !== was) this.hooks.shift(now - was)
		if (on) this.refresh()
		try {
			localStorage.setItem('mm-lib-open', on ? 'on' : 'off')
		} catch {
			/* некуда помнить — переживём */
		}
	}

	/**
	 * На телефоне панель занимает экран целиком: рядом с ней всё равно
	 * осталась бы полоска холста шириной с палец, а выбрали документ —
	 * панель уходит.
	 */
	private width() {
		return window.innerWidth <= 760 ? window.innerWidth : 240
	}

	/** Записать текущий документ в библиотеку. */
	save() {
		const id = this.store.lib.current
		if (id) this.store.write(id, this.hooks.read())
		this.refresh()
	}

	refresh() {
		// Пока правят имя, перерисовка унесла бы поле вместе с набранным.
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
						<button class="libdots" data-menu="p:${project.id}" title="Ещё">${ICON.more}</button>`
					: docs.length
						? '<div class="libgroup plain">Без проекта</div>'
						: ''
				const body =
					project?.collapsed
						? ''
						: docs
								.map(
									(d) => `<div class="libdoc ${d.id === cur ? 'on' : ''}" data-d="${d.id}">
										<span class="libname" data-name="d:${d.id}">${esc(d.title)}</span>
										<button class="libdots" data-menu="d:${d.id}" title="Ещё">${ICON.more}</button>
									</div>`
								)
								.join('')
				return `<div class="libsec">${head}${body}</div>`
			})
			.join('')
		this.list.innerHTML = rows || '<div class="libempty">Пока пусто</div>'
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

	private switchTo(id: string) {
		if (id === this.store.lib.current) {
			if (window.innerWidth <= 760) this.toggle(false)
			return
		}
		this.save()
		this.store.setCurrent(id)
		this.hooks.open(this.store.text(id))
		this.refresh()
		// На телефоне панель закрывает весь холст: выбрали — уходим с дороги.
		if (window.innerWidth <= 760) this.toggle(false)
	}

	private newDoc(project: string | null = null) {
		this.save()
		const id = this.store.create('# Новый документ\n\n- Идея\n  - Ветка\n', project)
		this.store.setCurrent(id)
		this.hooks.open(this.store.text(id))
		this.refresh()
		const row = this.list.querySelector(`[data-name="d:${id}"]`) as HTMLElement | null
		// Новый документ сразу просит имя: это первое, что с ним делают.
		if (row) this.renameAt(row)
	}

	private newProject() {
		const id = this.store.addProject('Проект')
		this.refresh()
		const row = this.list.querySelector(`[data-name="p:${id}"]`) as HTMLElement | null
		if (row) this.renameAt(row)
	}

	/** Имя правится прямо в строке: поле появляется на месте текста. */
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
					// Переименование переписывает заголовок в самом тексте,
					// поэтому открытый документ надо перечитать.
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

	private openMenu(dots: HTMLElement) {
		const key = dots.dataset.menu!
		const isDoc = key.startsWith('d:')
		const moves = isDoc
			? [
					'<div class="libmenu-sep">Переместить</div>',
					...this.store.lib.projects.map(
						(p) => `<button data-act="move" data-to="${p.id}">${esc(p.name)}</button>`
					),
					'<button data-act="move" data-to="">Без проекта</button>',
				].join('')
			: ''
		this.menu.dataset.key = key
		this.menu.innerHTML =
			`<button data-act="rename">Переименовать</button>` +
			(isDoc ? '<button data-act="dup">Дублировать</button>' : '') +
			moves +
			`<button data-act="del" class="danger">Удалить</button>`
		const r = dots.getBoundingClientRect()
		this.menu.classList.add('on')
		const h = this.menu.getBoundingClientRect().height
		this.menu.style.left = `${r.left}px`
		this.menu.style.top = `${Math.min(r.bottom + 4, window.innerHeight - h - 8)}px`
	}

	private closeMenu() {
		this.menu.classList.remove('on')
		this.menu.dataset.key = ''
	}

	private onMenu(e: MouseEvent) {
		const btn = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null
		const key = this.menu.dataset.key
		if (!btn || !key) return
		const isDoc = key.startsWith('d:')
		const id = key.slice(2)
		const act = btn.dataset.act

		if (act === 'del') {
			// Удаление спрашивает подтверждение той же кнопкой: диалог браузера
			// на телефоне закрывает пол-экрана, а отменить это уже нельзя.
			if (!btn.classList.contains('armed')) {
				btn.classList.add('armed')
				btn.textContent = 'Удалить насовсем'
				return
			}
			if (isDoc) {
				this.store.remove(id)
				const next = this.store.lib.current
				this.hooks.open(next ? this.store.text(next) : '# Новый документ\n\n- Идея\n')
				if (!next) this.store.setCurrent(this.store.create('# Новый документ\n\n- Идея\n'))
			} else this.store.removeProject(id)
			this.closeMenu()
			this.refresh()
			return
		}

		if (act === 'rename') {
			this.closeMenu()
			const span = this.list.querySelector(`[data-name="${key}"]`) as HTMLElement | null
			if (span) this.renameAt(span)
			return
		}
		if (act === 'dup') {
			this.save()
			this.store.setCurrent(this.store.duplicate(id))
			this.hooks.open(this.store.text(this.store.lib.current!))
		} else if (act === 'move') {
			this.store.move(id, btn.dataset.to || null)
		}
		this.closeMenu()
		this.refresh()
	}
}
