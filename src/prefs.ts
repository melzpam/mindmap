/*
 * Что приложение помнит о человеке.
 *
 * Одиннадцать ключей `localStorage` лежали прямо в `app.ts` строковыми
 * литералами: имя ключа писалось на месте чтения и ещё раз на месте записи,
 * значение по умолчанию повторялось рядом с каждым чтением, а узнать, что
 * именно приложение о человеке помнит, можно было только обойдя файл поиском
 * по слову `localStorage`.
 *
 * Здесь каждая настройка объявлена один раз: имя, допустимые значения
 * и то, с которым приложение открывается впервые. Чужое значение в хранилище
 * при этом не ошибка — кто угодно мог его туда положить, — а просто не наше
 * дело: его место занимает значение по умолчанию. Прежние приведения типом
 * (`getItem('mm-lines') as 'curvy' | 'angular'`) такое значение пропускали
 * внутрь как своё.
 *
 * Документы сюда не входят, они в `store.ts`: здесь настройки вида, а не
 * содержимое. Граница простая — всё, что помнится про холст, а не про схему.
 */

import type { StorageLike } from './store.ts'

/**
 * Настройки с выбором из списка. Первое значение — то, которое человек увидит,
 * если ничего не выбирал. Отдельного поля «по умолчанию» нет намеренно: его
 * пришлось бы держать в ногу со списком, а первое значение разойтись не может.
 */
const CHOICE = {
	skin: ['dark', 'light'],
	theme: ['card', 'branch', 'classic'],
	grow: ['h', 'v'],
	lines: ['curvy', 'angular'],
	minimap: ['auto', 'on', 'off'],
	exportSkin: ['as-is', 'light', 'dark'],
} as const

/** Тумблеры: значение здесь — с каким приложение открывается впервые. */
const FLAG = {
	grid: false,
	haptics: true,
	libOpen: false,
	hint: true,
} as const

export type ChoiceKey = keyof typeof CHOICE
export type Choice<K extends ChoiceKey> = (typeof CHOICE)[K][number]
export type FlagKey = keyof typeof FLAG

/**
 * Имя настройки и ключ в хранилище — одно и то же, записанное двумя обычаями:
 * `exportSkin` ↔ `mm-export-skin`. Переводится правилом, а не таблицей,
 * потому что таблица разошлась бы — ровно так, как расходились клавиши.
 */
export const keyOf = (name: string) => `mm-${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`

export class Prefs {
	private io: StorageLike

	constructor(io: StorageLike) {
		this.io = io
	}

	get<K extends ChoiceKey>(key: K): Choice<K> {
		const list: readonly string[] = CHOICE[key]
		const v = this.read(key)
		return (v !== null && list.includes(v) ? v : list[0]) as Choice<K>
	}

	set<K extends ChoiceKey>(key: K, value: Choice<K>) {
		this.write(key, value)
	}

	on(key: FlagKey): boolean {
		const v = this.read(key)
		if (v === 'on') return true
		if (v === 'off') return false
		return FLAG[key]
	}

	setOn(key: FlagKey, value: boolean) {
		this.write(key, value ? 'on' : 'off')
	}

	/** Недавние команды для ⌘K: идентификаторы, свежий первым. */
	recent(): string[] {
		try {
			const v = JSON.parse(this.read('cmdRecent') || '[]') as unknown
			return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
		} catch {
			// Испорченный JSON — то же самое, что пустая память.
			return []
		}
	}

	setRecent(ids: string[]) {
		this.write('cmdRecent', JSON.stringify(ids))
	}

	private read(name: string): string | null {
		try {
			return this.io.getItem(keyOf(name))
		} catch {
			return null
		}
	}

	/**
	 * Записать не получается в приватном окне и при переполненной квоте.
	 * Настройка тогда живёт до конца сеанса, и это то же решение, что
	 * в `store.ts`: не помнить плохо, но несравнимо лучше, чем упасть.
	 */
	private write(name: string, value: string) {
		try {
			this.io.setItem(keyOf(name), value)
		} catch {
			/* некуда помнить — переживём */
		}
	}
}
