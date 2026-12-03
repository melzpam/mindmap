/*
 * Реестр команд.
 *
 * Одно и то же действие зовут из разных мест: кнопка верхней панели, строка
 * меню, правый клик, ⌘K. Пока действие написано прямо в обработчике нажатия,
 * позвать его больше неоткуда — и каждое новое место либо копирует код, либо
 * заводит свой, слегка другой. Реестр переворачивает это: действие описано
 * один раз — имя, шорткат, когда применимо, что делает, — а поверхности его
 * только показывают.
 *
 * Отсюда и правило: команда попадает в реестр после того, как её логика стала
 * именованной функцией. Реестр — это список ссылок, а не место для кода.
 */

import { comboName, matchKeys, parseKeys, type KeyPress } from './keys.ts'

export interface Cmd {
	id: string
	/** Как называется для человека: подпись кнопки, строка меню, строка ⌘K. */
	title: string
	/**
	 * Шорткат — и подпись, и привязка разом: по этой строке команду находит
	 * обработчик нажатий. Две клавиши пишутся через « / », как `Tab / Enter`.
	 */
	keys?: string
	/** Подсказка под курсором — когда название не объясняет само. */
	hint?: string
	/** Как команду ещё набирают в ⌘K: латиницей, другим словом. */
	alt?: string
	/**
	 * Когда команда неприменима. Неприменимую не показывают и не выполняют:
	 * серая кнопка занимает то же место и требует объяснения, почему серая.
	 */
	when?: () => boolean
	/** Для тумблера: включён ли он сейчас. */
	on?: () => boolean
	/** Команда не делает дело, а раскрывает меню: кнопке нужна галочка «▾». */
	fold?: boolean
	run: () => void
}

export class Cmds {
	private reg = new Map<string, Cmd>()
	/** Кто занял сочетание клавиш — в порядке регистрации. */
	private combos = new Map<string, Cmd[]>()

	/**
	 * Повторный идентификатор — это ошибка, а не перезапись: иначе две
	 * поверхности молча начнут звать разные вещи под одним именем.
	 */
	add(...list: Cmd[]) {
		for (const c of list) {
			if (this.reg.has(c.id)) throw new Error(`команда ${c.id} уже зарегистрирована`)
			this.claim(c)
			this.reg.set(c.id, c)
		}
	}

	/**
	 * Сочетание клавиш за командой.
	 *
	 * Делить клавишу законно: шесть разных «Tab» живут в шести разных видах
	 * блоков, и `when` разводит их без спора. Незаконно — встать на клавишу
	 * безусловно, а потом добавить на неё же вторую команду: до второй дело
	 * никогда не дойдёт, зато в подсказке она будет обещать. Ошибка здесь
	 * вылетает при сборке реестра, то есть при первом же запуске.
	 */
	private claim(c: Cmd) {
		if (!c.keys) return
		for (const combo of parseKeys(c.keys)) {
			const name = comboName(combo)
			const taken = this.combos.get(name) ?? []
			const always = taken.find((t) => !t.when)
			if (always) throw new Error(`клавиша ${name} уже за «${always.id}» без условий, ${c.id} её не получит`)
			this.combos.set(name, [...taken, c])
		}
	}

	/** Чья это клавиша: первая применимая команда с такой привязкой. */
	byKey(e: KeyPress): Cmd | undefined {
		for (const c of this.reg.values()) {
			if (c.keys && matchKeys(c.keys, e) && this.usable(c)) return c
		}
		return undefined
	}

	get(id: string): Cmd | undefined {
		return this.reg.get(id)
	}

	/** Все команды в порядке регистрации. */
	all(): Cmd[] {
		return [...this.reg.values()]
	}

	usable(c: Cmd): boolean {
		return c.when?.() !== false
	}

	/** Выполнить по идентификатору. Неизвестная и неприменимая не выполняются. */
	run(id: string): boolean {
		const c = this.reg.get(id)
		if (!c || !this.usable(c)) return false
		c.run()
		return true
	}
}

/** Общий реестр приложения. Отдельный класс — чтобы тесты заводили свой. */
export const cmds = new Cmds()

/** Всё, что можно искать в ⌘K: команда, документ, узел. */
export interface Rankable {
	id: string
	title: string
	/** Как это ещё набирают: латиницей, другим словом. */
	alt?: string
}

const fold = (s: string) => s.toLocaleLowerCase('ru')

/**
 * Насколько строка подходит запросу: 3 — с неё начинается, 2 — начинается
 * слово, 1 — встречается внутри слова, 0 — не встречается вовсе.
 *
 * Подпоследовательности («нс» → «Новая схема») соблазнительны, но на коротких
 * русских словах дают мусор: под них подходит слишком многое.
 */
function score(title: string, q: string): number {
	const t = fold(title)
	const i = t.indexOf(q)
	if (i < 0) return 0
	if (i === 0) return 3
	return /[\s.,:;—–(-]/.test(t[i - 1]!) ? 2 : 1
}

/**
 * Отбор и порядок для ⌘K. Пустой запрос показывает недавнее — именно это
 * делает поле быстрым: в половине случаев нужное уже сверху и набирать
 * ничего не надо.
 */
export function rank<T extends Rankable>(items: T[], query: string, recent: string[] = []): T[] {
	const q = fold(query.trim())
	if (!q) {
		const first = recent
			.map((id) => items.find((x) => x.id === id))
			.filter((x): x is T => x !== undefined)
		return [...first, ...items.filter((x) => !first.includes(x))]
	}
	return items
		.map((x, i) => ({
			x,
			i,
			// Совпадение по синониму не должно обходить совпадение по названию:
			// человек видит название, а не синоним.
			s: Math.max(score(x.title, q), x.alt ? Math.min(score(x.alt, q), 2) : 0),
		}))
		.filter((r) => r.s > 0)
		.sort((a, b) => b.s - a.s || a.x.title.length - b.x.title.length || a.i - b.i)
		.map((r) => r.x)
}
