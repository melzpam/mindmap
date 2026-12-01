import { parseDoc, serializeDoc } from './md.ts'
import type { Doc } from './types.ts'

/**
 * История по снимкам markdown.
 *
 * Источник правды — текст файла, поэтому снимок документа это и есть его .md.
 * Откат = разобрать текст заново. Это дороже журнала обратных операций
 * (полная пересборка вместо точечной правки), зато не может разойтись с файлом
 * и не требует писать инверсию к каждой команде. На документах, которые человек
 * пишет руками, пересборка занимает единицы миллисекунд.
 *
 * Снимки одинакового текста не копятся, а подряд идущие правки текста одного
 * узла схлопываются по ключу слияния — иначе undo откатывал бы по букве.
 */
export class History {
	private past: string[] = []
	private future: string[] = []
	private lastKey: string | null = null
	private lastAt = 0
	private limit = 120

	/** Запомнить состояние ДО изменения. */
	push(doc: Doc, mergeKey?: string) {
		const snap = serializeDoc(doc)
		const now = performance.now()

		if (
			mergeKey &&
			mergeKey === this.lastKey &&
			now - this.lastAt < 1200 &&
			this.past.length > 0
		) {
			this.lastAt = now
			return // продолжение той же правки — отдельный шаг не нужен
		}
		if (this.past[this.past.length - 1] === snap) return

		this.past.push(snap)
		if (this.past.length > this.limit) this.past.shift()
		this.future.length = 0
		this.lastKey = mergeKey ?? null
		this.lastAt = now
	}

	/** Сбрасывает слияние: следующая правка начнёт новый шаг. */
	seal() {
		this.lastKey = null
	}

	get canUndo() {
		return this.past.length > 0
	}
	get canRedo() {
		return this.future.length > 0
	}

	undo(current: Doc): Doc | null {
		const snap = this.past.pop()
		if (snap === undefined) return null
		this.future.push(serializeDoc(current))
		this.lastKey = null
		return parseDoc(snap)
	}

	redo(current: Doc): Doc | null {
		const snap = this.future.pop()
		if (snap === undefined) return null
		this.past.push(serializeDoc(current))
		this.lastKey = null
		return parseDoc(snap)
	}

	clear() {
		this.past.length = 0
		this.future.length = 0
		this.lastKey = null
	}
}
