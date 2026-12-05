/*
 * The document library: what is open, what lies nearby and how it is grouped.
 *
 * A document's text is still markdown and still the source of truth. The storage
 * adds exactly two things to it that cannot be in the text: the list of documents
 * and the projects they are laid out in. This is the same border already drawn
 * for the skin and the folded branches — the application's state lives apart from
 * the file's content.
 *
 * A document's title is not stored but derived from the first heading line:
 * otherwise it would drift apart from the text on the very first edit. The index
 * holds a copy of it — to draw the list without parsing every document.
 */

export interface DocMeta {
	id: string
	/** A copy of the title from the text; recomputed on every write. */
	title: string
	/** The project the document lies in; null — "No project". */
	project: string | null
	updated: number
	/**
	 * Marked with a star. A document lies in exactly one project, and that is right
	 * — a file lies in one folder; but the two or three one returns to daily are
	 * scattered among the projects, and walking to them past everything else is the
	 * work the star takes away. It is not written into the markdown for the same
	 * reason the project is not: this is the application's state, not the file's.
	 */
	fav?: boolean
}

export interface Project {
	id: string
	name: string
	collapsed?: boolean
	/**
	 * A separator: a line across the list that holds nothing.
	 *
	 * It lies among the projects rather than in a list of its own, and that is the
	 * whole of the idea — a divider is worth something only in its place among
	 * them, and a second list would have to carry a copy of that order to say where
	 * it stands. So it is a project that holds no documents: nothing is moved into
	 * it, nothing is counted in it, and it does not fold. Its name is its caption,
	 * and it may be empty — then the line is the whole of the row.
	 */
	rule?: boolean
}

export interface Lib {
	docs: DocMeta[]
	projects: Project[]
	current: string | null
}

/** The minimum of localStorage — just what is needed, and easy to fake in a test. */
export interface StorageLike {
	getItem(key: string): string | null
	setItem(key: string, value: string): void
	removeItem(key: string): void
}

export interface Group {
	project: Project | null
	docs: DocMeta[]
}

/**
 * The group of the starred ones. A project that is not in `lib.projects`: it is
 * not renamed, not deleted and nothing is moved into it — so it has an
 * identifier no `freshId` can give out, and every place that looks a project up
 * by identifier simply does not find it.
 */
export const FAVOURITES: Project = { id: '*fav', name: 'Favourites' }

const INDEX = 'mm-lib'
const docKey = (id: string) => `mm-doc-${id}`

let seq = 0
const freshId = (p: string) => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`

/** A document's title: the first markdown heading, else the first live line. */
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
	return 'Untitled'
}

/**
 * Renaming edits the text itself, not a label beside it. Otherwise the list would
 * show one thing while the document started with another — and it would be
 * unclear which of them is the truth.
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
	 * Called when the library has stopped being written. A field, not a constructor
	 * parameter: the storage comes up first, before the panel the message is shown
	 * in — and on the first run it already writes the example into it. So the
	 * application asks `live` first and subscribes afterwards.
	 */
	onStuck: (() => void) | null = null
	/* The field is declared separately: node runs .ts by stripping types, and a
	   constructor parameter with a modifier is no longer types but code generation. */
	private io: StorageLike
	/** Whether the last write failed: this is how a transition is told from a state. */
	private stuck = false
	/** Whether all the current edit needs has landed; `flush` sums it up. */
	private ok = true

	constructor(io: StorageLike) {
		this.io = io
		this.lib = this.load()
	}

	/** Whether the library is written to disk. False — no room, all lives in memory. */
	get live(): boolean {
		return !this.stuck
	}

	private load(): Lib {
		const empty: Lib = { docs: [], projects: [], current: null }
		try {
			const raw = this.io.getItem(INDEX)
			if (!raw) return empty
			const v = JSON.parse(raw) as Partial<Lib>
			// We write the index ourselves, but read it from someone else's hands: the
			// user could have edited it in the console, an old version written something else.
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
	 * A write to storage must not bring the application down. In a private window
	 * and on a full quota setItem throws — and then the library goes on living in
	 * memory until the end of the session instead of taking the whole canvas away.
	 */
	private put(key: string, value: string) {
		try {
			this.io.setItem(key, value)
		} catch {
			this.ok = false
		}
	}

	/**
	 * The index is written last in any edit — and here its result is summed up.
	 *
	 * Keeping quiet about a failed write is not allowed: a person would be editing a
	 * document that is no longer saved and would learn of it only by closing the tab.
	 * But speaking on every edit is not allowed either — on a long text the message
	 * would pour out once a second. So it speaks on a transition, once; if room
	 * appeared and writing recovered, the next failure will be announced anew.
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

	/** Documents by project: projects in order first, outside projects at the end. */
	/**
	 * The list laid out for the panel. The starred ones come first, in a group of
	 * their own, and they stay in their project as well: a star is a second way to
	 * the document, not a move. Without that a starred document would vanish from
	 * the project it lies in, and the panel would lie about where it is.
	 */
	groups(): Group[] {
		const recent = (a: DocMeta, b: DocMeta) => b.updated - a.updated
		const byProject: Group[] = this.lib.projects.map((project) => ({
			project,
			// A separator holds nothing, and a document that points at one is loose —
			// `has` says the same. Were it counted here as well, the panel would draw
			// that document twice.
			docs: project.rule ? [] : this.lib.docs.filter((d) => d.project === project.id).sort(recent),
		}))
		const fav = this.lib.docs.filter((d) => d.fav).sort(recent)
		const out: Group[] = fav.length ? [{ project: FAVOURITES, docs: fav }, ...byProject] : byProject
		const loose = this.lib.docs.filter((d) => !this.has(d.project)).sort(recent)
		if (loose.length || !byProject.length) out.push({ project: null, docs: loose })
		return out
	}

	private has(projectId: string | null): boolean {
		return !!projectId && this.lib.projects.some((p) => p.id === projectId && !p.rule)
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
		const md = retitle(this.text(id), title.trim() || 'Untitled')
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
			/* nothing to delete */
		}
		this.flush()
	}

	/** The star on a document. `undefined` rather than `false` — the key then does
	 * not lie in the index at all, and an old index needs no migration. */
	setFav(id: string, on: boolean) {
		const m = this.meta(id)
		if (!m) return
		if (on) m.fav = true
		else delete m.fav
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
		this.lib.projects.push({ id, name: name.trim() || 'Project' })
		this.flush()
		return id
	}

	/** A separator, at the end of the list; where it belongs is said by `moveProject`. */
	addRule(): string {
		const id = freshId('r')
		this.lib.projects.push({ id, name: '', rule: true })
		this.flush()
		return id
	}

	/**
	 * A project or a separator one place up or down.
	 *
	 * The list had no order but the order things were made in, and that was enough
	 * while there were only projects in it. A separator made last would divide
	 * nothing, so it has to be able to walk to its place — and the projects walk
	 * with it, by the same two rows of the same menu.
	 */
	moveProject(id: string, by: -1 | 1) {
		const ps = this.lib.projects
		const i = ps.findIndex((p) => p.id === id)
		const j = i + by
		if (i < 0 || j < 0 || j >= ps.length) return
		;[ps[i], ps[j]] = [ps[j]!, ps[i]!]
		this.flush()
	}

	renameProject(id: string, name: string) {
		const p = this.lib.projects.find((x) => x.id === id)
		if (!p) return
		// A separator may be left with no caption at all: a bare line is a whole
		// separator, and clearing the words must give that line back. A project keeps
		// the name it had — a nameless row in the list is a project one cannot point at.
		p.name = p.rule ? name.trim() : name.trim() || p.name
		this.flush()
	}

	/** The project goes, the documents stay: nobody asked to delete them with it. */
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
