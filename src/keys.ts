/*
 * Клавиши как данные.
 *
 * У команды в реестре есть строка шортката — `⌘⇧Z`, `⇧Space`, `F2`. Пока
 * настоящая привязка жила отдельно, длинным `switch` в обработчике нажатий,
 * две записи об одном и том же неизбежно разошлись: ⌘D, ⌘F, ⌘A и ⌫ работали
 * с клавиатуры, но команд с такими именами в реестре не было, и ⌘K их
 * не находил.
 *
 * Поэтому строка `keys` и есть привязка. Разбирают её здесь, а обработчик
 * в приложении остался один — он спрашивает у реестра, чья это клавиша.
 */

/** Нажатие — ровно то, что от события нужно. Тесту не нужен браузер. */
export interface KeyPress {
	key: string
	metaKey?: boolean
	ctrlKey?: boolean
	shiftKey?: boolean
	altKey?: boolean
}

export interface Combo {
	/** Клавиша в нижнем регистре: `d`, `enter`, `f2`, пробел — ` `. */
	key: string
	/** ⌘ на маке, Ctrl на остальных: различать их незачем, это одна роль. */
	mod: boolean
	shift: boolean
	alt: boolean
}

/**
 * Имя клавиши к одному виду. Delete и Backspace здесь одно и то же: на
 * ноутбуке Apple клавиша одна, на полной клавиатуре их две, а дело у них
 * общее — убрать выделенное.
 */
function normKey(s: string): string {
	// Пробел проверяется до обрезки, иначе от него ничего не остаётся: имя этой
	// клавиши в событии — сам пробел, и `trim` превращал его в пустую строку.
	// В записи шортката пробел пишут словом, `Space`.
	if (s === ' ') return ' '
	const k = s.trim().toLowerCase()
	if (k === 'space') return ' '
	if (k === '⌫' || k === 'backspace' || k === 'delete') return 'backspace'
	return k
}

/**
 * `⌘⇧Z` → `{ key: 'z', mod: true, shift: true }`. Неразбираемая строка —
 * это не привязка: `null` значит «показать, но не слушать».
 */
export function parseCombo(keys: string): Combo | null {
	let s = keys.trim()
	let mod = false
	let shift = false
	let alt = false
	for (; s; s = s.slice(1)) {
		if (s[0] === '⌘') mod = true
		else if (s[0] === '⇧') shift = true
		else if (s[0] === '⌥') alt = true
		else break
	}
	return s ? { key: normKey(s), mod, shift, alt } : null
}

/**
 * Запись шортката может называть две клавиши через « / »: на доске и в Ганте
 * «следующий» добавляют и Tab, и Enter, и честнее показать обе, чем умолчать
 * об одной.
 */
export function parseKeys(keys: string): Combo[] {
	return keys
		.split('/')
		.map(parseCombo)
		.filter((c): c is Combo => c !== null)
}

/** Это нажатие — та самая клавиша? Модификаторы сверяются точно: ⌘Z не ⌘⇧Z. */
export function matchKeys(keys: string, e: KeyPress): boolean {
	return parseKeys(keys).some(
		(c) =>
			normKey(e.key) === c.key &&
			!!(e.metaKey || e.ctrlKey) === c.mod &&
			!!e.shiftKey === c.shift &&
			!!e.altKey === c.alt
	)
}

/**
 * Имя сочетания — чтобы сравнивать привязки между собой. `⌘⇧z` и `⇧⌘Z` —
 * одно и то же сочетание, записанное по-разному.
 */
export function comboName(c: Combo): string {
	return `${c.mod ? '⌘' : ''}${c.shift ? '⇧' : ''}${c.alt ? '⌥' : ''}${c.key}`
}
