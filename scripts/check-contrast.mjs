/**
 * The contrast contract's check: every token that works as text must give 4.5:1
 * against its own paper in both skins. The values are read from src/style.css so
 * that the check does not diverge from the real styles.
 */
import { readFileSync } from 'node:fs'

const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8')

function skinTokens(name) {
	const block = new RegExp(`\\.skin-${name}\\s*\\{([\\s\\S]*?)\\n\\}`).exec(css)
	if (!block) throw new Error(`skin ${name} not found`)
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
	throw new Error(`colour not parsed: ${c}`)
}

/** A translucent colour is first mixed with the paper, then measured. */
const over = (fg, bg) => fg.slice(0, 3).map((v, i) => v * fg[3] + bg[i] * (1 - fg[3]))

const lum = (rgb) => {
	const [r, g, b] = rgb.map((v) => srgb(v / 255))
	return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

const ratio = (a, b) => {
	const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
	return (x + 0.05) / (y + 0.05)
}

// Text roles: the threshold 4.5. Meaningful marks — nodes' frames, lifelines,
// the scale: the threshold 3. `rule` and `rule-solid` are decorative (separators,
// backings), they have no threshold: nowhere are they the only bearer of meaning.
const TEXT_ROLES = ['ink', 'muted', 'soft', 'link', 'accent']
const MARK_ROLES = ['muted', 'soft', 'accent']

let bad = 0
for (const skin of ['dark', 'light']) {
	const t = skinTokens(skin)
	const paper = parse(t.paper)
	console.log(`\nskin ${skin} (paper ${t.paper})`)
	for (const role of TEXT_ROLES) {
		const r = ratio(over(parse(t[role]), paper), paper)
		const ok = r >= 4.5
		if (!ok) bad++
		console.log(`  ${ok ? '✓' : '✗'} ${role.padEnd(12)} ${r.toFixed(2)}:1  (4.5 needed as text)`)
	}
	for (const role of MARK_ROLES) {
		const r = ratio(over(parse(t[role]), paper), paper)
		const ok = r >= 3
		if (!ok) bad++
		console.log(`  ${ok ? '✓' : '✗'} ${role.padEnd(12)} ${r.toFixed(2)}:1  (3 needed as a mark)`)
	}
}

/*
 * Stickies. Their colours live not in style.css but in the palette, and are
 * computed there: the paper is a tone brought to the contrast `STICKY_CONTRAST`
 * with the ink. So the check does not recompute it by a formula of its own but
 * calls the very `stickySwatch` the application paints the sheets with: otherwise
 * not the paper but a copy of the rule would be measured, and they could diverge.
 */
const { PALETTE_NAMES, STICKY_CONTRAST, stickySwatch } = await import('../src/palette.ts')

const boards = Object.fromEntries(['dark', 'light'].map((s) => [s, parse(skinTokens(s).paper)]))
let worstBoard = Infinity

console.log(`\nstickies (ink ${stickySwatch(PALETTE_NAMES[0]).ink})`)
for (const name of PALETTE_NAMES) {
	const { fill, ink } = stickySwatch(name)
	const paper = parse(fill)
	const r = ratio(paper, parse(ink))
	const ok = r >= STICKY_CONTRAST
	if (!ok) bad++
	// The paper against the canvas of both skins — the number is for reference, but
	// it is printed: the paper is one for both skins, and the only thing in this
	// pair that can spoil with a change of skin is it.
	const onBoard = Object.entries(boards).map(([skin, b]) => {
		const v = ratio(paper, b)
		worstBoard = Math.min(worstBoard, v)
		return `${skin} ${v.toFixed(2)}`
	})
	console.log(
		`  ${ok ? '✓' : '✗'} ${name.padEnd(12)} ${r.toFixed(2)}:1  (${STICKY_CONTRAST} needed as text)` +
			`   canvas: ${onBoard.join(', ')}`
	)
	// The ink must be lighter than the paper: the tone's share is found by dividing
	// the segment from black, and on dark ink the search would hit black paper silently.
	if (lum(paper) >= lum(parse(ink))) {
		bad++
		console.log(`  ✗ ${name.padEnd(12)} the paper is lighter than the ink — the palette computes something else`)
	}
}

// A safety catch rather than a threshold from the system: a sheet has no
// threshold in the system — it is a filled area of hundreds of pixels, its shape
// carries no meaning, and its edge is held by the shadow line too. The number is
// taken slightly below the current worst (2.6), so a tone edit cannot sink a sheet.
const BOARD_FLOOR = 2.5
if (worstBoard < BOARD_FLOOR) {
	bad++
	console.log(`  ✗ the worst paper against the canvas ${worstBoard.toFixed(2)}:1 (safety catch ${BOARD_FLOOR})`)
}

console.log(bad === 0 ? '\nthe contract holds' : `\nviolations: ${bad}`)
process.exit(bad === 0 ? 0 : 1)
