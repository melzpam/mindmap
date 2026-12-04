/**
 * Проверка контрастного контракта: каждый токен, который работает текстом,
 * должен давать 4.5:1 против своей бумаги в обеих шкурах. Значения читаются
 * из src/style.css, чтобы проверка не разошлась с реальными стилями.
 */
import { readFileSync } from 'node:fs'

const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8')

function skinTokens(name) {
	const block = new RegExp(`\\.skin-${name}\\s*\\{([\\s\\S]*?)\\n\\}`).exec(css)
	if (!block) throw new Error(`не найдена шкура ${name}`)
	const out = {}
	for (const m of block[1].matchAll(/--([\w-]+):\s*([^;]+);/g)) out[m[1]] = m[2].trim()
	return out
}

const srgb = (v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)

function parse(c) {
	let m = /^#([0-9a-f]{6})$/i.exec(c)
	if (m) {
		const n = parseInt(m[1], 16)
		return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1]
	}
	m = /^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*(?:\/\s*([\d.]+))?\s*\)$/.exec(c)
	if (m) return [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]]
	throw new Error(`не разобран цвет: ${c}`)
}

/** Полупрозрачный цвет сначала смешивается с бумагой, потом меряется. */
const over = (fg, bg) => fg.slice(0, 3).map((v, i) => v * fg[3] + bg[i] * (1 - fg[3]))

const lum = (rgb) => {
	const [r, g, b] = rgb.map((v) => srgb(v / 255))
	return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

const ratio = (a, b) => {
	const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
	return (x + 0.05) / (y + 0.05)
}

// Текстовые роли: порог 4.5. Значащие знаки — рамки узлов, линии жизни,
// шкала: порог 3. `rule` и `rule-solid` декоративны (разделители, подложки),
// у них порога нет: они нигде не единственный носитель смысла.
const TEXT_ROLES = ['ink', 'muted', 'soft', 'link', 'accent']
const MARK_ROLES = ['muted', 'soft', 'accent']

let bad = 0
for (const skin of ['dark', 'light']) {
	const t = skinTokens(skin)
	const paper = parse(t.paper)
	console.log(`\nшкура ${skin} (бумага ${t.paper})`)
	for (const role of TEXT_ROLES) {
		const r = ratio(over(parse(t[role]), paper), paper)
		const ok = r >= 4.5
		if (!ok) bad++
		console.log(`  ${ok ? '✓' : '✗'} ${role.padEnd(12)} ${r.toFixed(2)}:1  (нужно 4.5 как текст)`)
	}
	for (const role of MARK_ROLES) {
		const r = ratio(over(parse(t[role]), paper), paper)
		const ok = r >= 3
		if (!ok) bad++
		console.log(`  ${ok ? '✓' : '✗'} ${role.padEnd(12)} ${r.toFixed(2)}:1  (нужно 3 как значащий знак)`)
	}
}

/*
 * Стикеры. Их цвета живут не в style.css, а в палитре, и считаются там же:
 * бумага — это тон, приведённый к контрасту `STICKY_CONTRAST` с чернилами.
 * Проверка поэтому не пересчитывает её по своей формуле, а зовёт ту самую
 * `stickySwatch`, которой красит листки приложение: иначе мерилась бы не
 * бумага, а копия правила, и разойтись они могли бы молча.
 */
const { PALETTE_NAMES, STICKY_CONTRAST, stickySwatch } = await import('../src/palette.ts')

const boards = Object.fromEntries(['dark', 'light'].map((s) => [s, parse(skinTokens(s).paper)]))
let worstBoard = Infinity

console.log(`\nстикеры (чернила ${stickySwatch(PALETTE_NAMES[0]).ink})`)
for (const name of PALETTE_NAMES) {
	const { fill, ink } = stickySwatch(name)
	const paper = parse(fill)
	const r = ratio(paper, parse(ink))
	const ok = r >= STICKY_CONTRAST
	if (!ok) bad++
	// Бумага против холста обеих шкур — число справочное, но печатается:
	// бумага одна на обе шкуры, и единственное, что в этой паре может
	// испортиться со сменой шкуры, — это она.
	const onBoard = Object.entries(boards).map(([skin, b]) => {
		const v = ratio(paper, b)
		worstBoard = Math.min(worstBoard, v)
		return `${skin} ${v.toFixed(2)}`
	})
	console.log(
		`  ${ok ? '✓' : '✗'} ${name.padEnd(12)} ${r.toFixed(2)}:1  (нужно ${STICKY_CONTRAST} как текст)` +
			`   холст: ${onBoard.join(', ')}`
	)
	// Чернила обязаны быть светлее бумаги: доля тона ищется делением отрезка
	// от чёрного, и на тёмных чернилах поиск упёрся бы в чёрную бумагу молча.
	if (lum(paper) >= lum(parse(ink))) {
		bad++
		console.log(`  ✗ ${name.padEnd(12)} бумага светлее чернил — палитра считает не то, что думает`)
	}
}

// Предохранитель, а не порог из системы: у листка в системе порога нет —
// это залитая область в сотни пикселей, её форма смысла не несёт, и край
// её держит ещё и линия тени. Число взято чуть ниже нынешнего худшего (2.6),
// чтобы правка тона не могла утопить лист в холсте незаметно.
const BOARD_FLOOR = 2.5
if (worstBoard < BOARD_FLOOR) {
	bad++
	console.log(`  ✗ худшая бумага против холста ${worstBoard.toFixed(2)}:1 (предохранитель ${BOARD_FLOOR})`)
}

console.log(bad === 0 ? '\nконтракт выполняется' : `\nнарушений: ${bad}`)
process.exit(bad === 0 ? 0 : 1)
