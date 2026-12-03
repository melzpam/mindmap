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
 * Стикеры. Их цвета живут не в style.css, а в палитре: бумага стикера —
 * тон, разбавленный белым, и один и тот же в обеих шкурах. Проверка поэтому
 * читает palette.ts — иначе десять пар «бумага — чернила» остались бы
 * единственным местом продукта, где контраст никто не меряет.
 */
const pal = readFileSync(new URL('../src/palette.ts', import.meta.url), 'utf8')
const mix = Number(/STICKY_MIX = ([\d.]+)/.exec(pal)?.[1])
const tones = [...pal.matchAll(/^\t(\w+): tint\('(#[0-9a-f]{6})'\)/gim)]
const ink = parse(/--sticky-ink:\s*([^;]+);/.exec(css)[1].trim())
if (!Number.isFinite(mix) || tones.length === 0) throw new Error('не прочитана палитра стикеров')

console.log(`\nстикеры (чернила ${/--sticky-ink:\s*([^;]+);/.exec(css)[1].trim()}, доля тона ${mix})`)
for (const [, name, hex] of tones) {
	const paper = parse(hex).slice(0, 3).map((v) => v * mix + 255 * (1 - mix))
	const r = ratio(paper, ink)
	const ok = r >= 4.5
	if (!ok) bad++
	console.log(`  ${ok ? '✓' : '✗'} ${name.padEnd(12)} ${r.toFixed(2)}:1  (нужно 4.5 как текст)`)
}

console.log(bad === 0 ? '\nконтракт выполняется' : `\nнарушений: ${bad}`)
process.exit(bad === 0 ? 0 : 1)
