/*
 * Библиотека документов: что открыто, что лежит рядом и как это сгруппировано.
 *
 * Текст документа — по-прежнему markdown и по-прежнему источник правды.
 * Хранилище добавляет к нему ровно две вещи, которых в тексте быть не может:
 * список документов и проекты, по которым они разложены. Это та же граница,
 * что уже проведена для шкуры и свёрнутых веток, — состояние приложения
 * живёт отдельно от содержания файла.
 *
 * Заголовок документа не хранится, а выводится из первой строки-заголовка:
 * иначе он разъехался бы с текстом при первой же правке. В индексе лежит
 * его копия — чтобы нарисовать список, не разбирая каждый документ.
 */

export interface DocMeta {
	id: string
	/** Копия заголовка из текста; пересчитывается при каждой записи. */
	title: string
	/** Проект, в котором лежит документ; null — «Без проекта». */
	project: string | null
	updated: number
}

export interface Project {
	id: string
	name: string
	collapsed?: boolean
}

export interface Lib {
	docs: DocMeta[]
	projects: Project[]
	current: string | null
}

/** Минимум от localStorage — ровно то, что нужно, и что легко подменить в тесте. */
export interface StorageLike {
	getItem(key: string): string | null
	setItem(key: string, value: string): void
	removeItem(key: string): void
}

export interface Group {
	project: Project | null
	docs: DocMeta[]
}

const INDEX = 'mm-lib'
const docKey = (id: string) => `mm-doc-${id}`

let seq = 0
const freshId = (p: string) => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`

/** Заголовок документа: первый markdown-заголовок, иначе первая живая строка. */
export function titleOf(md: string): string {
	const lines = md.split('\n')
	for (const line of lines) {
		const m = /^#{1,6}[ \t]+(.+?)[ \t]*$/.exec(line)
		if (m) return m[1]!
	}
	for (const line of lines) {
		const t = line.trim().replace(/^[-*+][ \t]+/, '')
		if (t) return t.length > 60 ? `${t.slice(0, 60)}…` : t
	}
	return 'Без названия'
}

/**
 * Переименование правит сам текст, а не метку рядом с ним. Иначе список
 * показывал бы одно, а документ начинался с другого — и неясно, что из этого
 * правда.
 */
export function retitle(md: string, title: string): string {
	const lines = md.split('\n')
	const i = lines.findIndex((l) => /^#{1,6}[ \t]+/.test(l))
	if (i < 0) return `# ${title}\n\n${md}`
	lines[i] = `${/^#{1,6}/.exec(lines[i]!)![0]} ${title}`
	return lines.join('\n')
}

export class Store {
	lib: Lib
	/**
	 * Зовётся, когда библиотека перестала записываться. Поле, а не параметр
	 * конструктора: хранилище поднимается первым, раньше панели, в которой
	 * показывают сообщение, — и на первом запуске уже пишет в него пример.
	 * Поэтому приложение сначала спрашивает `live`, а потом подписывается.
	 */
	onStuck: (() => void) | null = null
	/* Поле объявлено отдельно: node запускает .ts срезанием типов, а параметр
	   конструктора с модификатором — это уже не типы, а генерация кода. */
	private io: StorageLike
	/** Сорвалась ли последняя запись: по этому различают переход от состояния. */
	private stuck = false
	/** Легло ли всё, что нужно текущей правке; итог подводит `flush`. */
	private ok = true

	constructor(io: StorageLike) {
		this.io = io
		this.lib = this.load()
	}

	/** Пишется ли библиотека на диск. Ложь — места нет, всё живёт в памяти. */
	get live(): boolean {
		return !this.stuck
	}

	private load(): Lib {
		const empty: Lib = { docs: [], projects: [], current: null }
		try {
			const raw = this.io.getItem(INDEX)
			if (!raw) return empty
			const v = JSON.parse(raw) as Partial<Lib>
			// Индекс пишем мы сами, но читаем из чужих рук: пользователь мог
			// править его в консоли, а старая версия — записать другое.
			return {
				docs: Array.isArray(v.docs) ? v.docs.filter((d) => d && typeof d.id === 'string') : [],
				projects: Array.isArray(v.projects) ? v.projects.filter((p) => p && typeof p.id === 'string') : [],
				current: typeof v.current === 'string' ? v.current : null,
			}
		} catch {
			return empty
		}
	}

	/**
	 * Запись в хранилище не должна валить приложение. В приватном окне и при
	 * переполнении квоты setItem бросает — и тогда библиотека продолжает жить
	 * в памяти до конца сеанса, а не уносит с собой весь холст.
	 */
	private put(key: string, value: string) {
		try {
			this.io.setItem(key, value)
		} catch {
			this.ok = false
		}
	}

	/**
	 * Индекс пишется последним в любой правке — здесь и подводится её итог.
	 *
	 * Молчать о сорвавшейся записи нельзя: человек правил бы документ, который
	 * больше не сохраняется, и узнал бы об этом, только закрыв вкладку. Но
	 * говорить на каждую правку тоже нельзя — на длинном тексте сообщение
	 * сыпалось бы раз в секунду. Поэтому говорят на переход, один раз; если
	 * место появилось и запись наладилась, следующий срыв объявят заново.
	 */
	private flush() {
		this.put(INDEX, JSON.stringify(this.lib))
		const stuck = !this.ok
		this.ok = true
		if (stuck === this.stuck) return
		this.stuck = stuck
		if (stuck) this.onStuck?.()
	}

	private meta(id: string) {
		return this.lib.docs.find((d) => d.id === id)
	}

	/** Документы по проектам: сначала проекты по порядку, в конце — вне проектов. */
	groups(): Group[] {
		const recent = (a: DocMeta, b: DocMeta) => b.updated - a.updated
		const out: Group[] = this.lib.projects.map((project) => ({
			project,
			docs: this.lib.docs.filter((d) => d.project === project.id).sort(recent),
		}))
		const loose = this.lib.docs.filter((d) => !this.has(d.project)).sort(recent)
		if (loose.length || !out.length) out.push({ project: null, docs: loose })
		return out
	}

	private has(projectId: string | null): boolean {
		return !!projectId && this.lib.projects.some((p) => p.id === projectId)
	}

	text(id: string): string {
		return this.io.getItem(docKey(id)) ?? ''
	}

	create(md = '', project: string | null = null): string {
		const id = freshId('d')
		this.lib.docs.push({ id, title: titleOf(md), project, updated: Date.now() })
		this.put(docKey(id), md)
		this.flush()
		return id
	}

	write(id: string, md: string) {
		const m = this.meta(id)
		if (!m) return
		m.title = titleOf(md)
		m.updated = Date.now()
		this.put(docKey(id), md)
		this.flush()
	}

	rename(id: string, title: string): string {
		const md = retitle(this.text(id), title.trim() || 'Без названия')
		this.write(id, md)
		return md
	}

	duplicate(id: string): string {
		const m = this.meta(id)
		return this.create(this.text(id), m?.project ?? null)
	}

	remove(id: string) {
		this.lib.docs = this.lib.docs.filter((d) => d.id !== id)
		if (this.lib.current === id) this.lib.current = this.lib.docs[0]?.id ?? null
		try {
			this.io.removeItem(docKey(id))
		} catch {
			/* нечего удалять */
		}
		this.flush()
	}

	move(id: string, project: string | null) {
		const m = this.meta(id)
		if (!m) return
		m.project = project
		this.flush()
	}

	addProject(name: string): string {
		const id = freshId('p')
		this.lib.projects.push({ id, name: name.trim() || 'Проект' })
		this.flush()
		return id
	}

	renameProject(id: string, name: string) {
		const p = this.lib.projects.find((x) => x.id === id)
		if (!p) return
		p.name = name.trim() || p.name
		this.flush()
	}

	/** Проект уходит, документы остаются: удалять их заодно никто не просил. */
	removeProject(id: string) {
		this.lib.projects = this.lib.projects.filter((p) => p.id !== id)
		for (const d of this.lib.docs) if (d.project === id) d.project = null
		this.flush()
	}

	toggleProject(id: string) {
		const p = this.lib.projects.find((x) => x.id === id)
		if (!p) return
		p.collapsed = !p.collapsed
		this.flush()
	}

	setCurrent(id: string | null) {
		this.lib.current = id
		this.flush()
	}
}
