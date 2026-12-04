/**
 * The palette of nodes and branches.
 *
 * It splits in two by one sign — whether the colour gets into the file.
 *
 * A diagram node's colour does: it is written as the mermaid directive
 * `style n1 fill:…,stroke:…` and must look decent on light paper and on dark
 * alike. One colour cannot give 3:1 against both, so the fill is set with
 * transparency (it mixes with whatever paper is underneath), while the stroke
 * goes at full strength — it reads against its own fill.
 *
 * A map branch's colour does not get into the file: it follows from the branch
 * number. So it can be kept different for the light and the dark skin — which is
 * what is done, otherwise the mid tones would fail contrast on both at once.
 *
 * The tones are taken from the diagram-design series palette: muted, editorial.
 */

export type Skin = 'dark' | 'light'

export interface Swatch {
	fill: string
	stroke: string
}

/**
 * A sticky's paper: ink is added to the fill and the tone. As a separate type,
 * not as a third field in `Swatch`: a diagram node's colour has no ink — there
 * the text lies on the canvas's paper, not on the fill.
 */
export interface Paper extends Swatch {
	ink: string
}

/** A fill with transparency 0x33 ≈ 20% — within the guide's 0.18–0.22. */
const tint = (hex: string): Swatch => ({ fill: `${hex}33`, stroke: hex })

export const PALETTE: Record<string, Swatch> = {
	sage: tint('#7c8f6f'),
	blue: tint('#5e7a9b'),
	mustard: tint('#b8915a'),
	rust: tint('#9c6b50'),
	slate: tint('#6e6479'),
	teal: tint('#4f8a85'),
	plum: tint('#8a5f7d'),
	olive: tint('#6f7f4a'),
	clay: tint('#a8705a'),
	steel: tint('#64748b'),
}

export const PALETTE_NAMES = Object.keys(PALETTE)

/** A colour name or an arbitrary `#rrggbb` → concrete values. */
export function swatchOf(color: string | undefined): Swatch | null {
	if (!color) return null
	const named = PALETTE[color]
	if (named) return named
	if (/^#[0-9a-f]{3,8}$/i.test(color)) return { fill: `${color.slice(0, 7)}33`, stroke: color.slice(0, 7) }
	return null
}

const norm = (h: string) => h.trim().toLowerCase()

/** The reverse match: a stroke from the file → a colour name, if it is ours. */
export function colorFromFill(fill: string, stroke?: string): string {
	const probe = norm(stroke ?? fill).slice(0, 7)
	for (const [name, sw] of Object.entries(PALETTE)) {
		if (norm(sw.stroke) === probe) return name
	}
	return stroke ?? fill
}

/**
 * Branch colours: around the circle from the first-level branch number, a subtree
 * inherits. Two sets, because a branch is a bare line on paper, and one tone does
 * not give 3:1 against light and dark at the same time.
 */
const BRANCHES: Record<Skin, string[]> = {
	dark: ['#7fa9d8', '#c98bbd', '#d9a05b', '#6fbdb4', '#cfc06a', '#d98f72', '#a99ad6', '#8fbd7f'],
	light: ['#2f6ba8', '#8e3f82', '#a8701f', '#1f7a72', '#8a7a1a', '#a84f32', '#5f4fa0', '#3f7a35'],
}

export const branchColor = (i: number, skin: Skin = 'dark') => {
	const list = BRANCHES[skin]
	return list[((i % list.length) + list.length) % list.length]!
}

/** A branch's thickness falls off with depth — that is how hierarchy reads. */
export const branchWidth = (depth: number) => Math.max(2, 9 - (depth - 1) * 2.4)

/**
 * A branch's thickness in `classic` — more than twice as thin: 4, 2.5, 1.75, 1.4.
 *
 * Thinner not out of taste: in "branches" this is the line BETWEEN nodes, while
 * in classic the same line runs under the label, and the former nine pixels would
 * read as a fill. The formula comes from markmap, where years have proven it.
 */
export const classicWidth = (depth: number) => 1 + 3 / 2 ** depth

/*
 * A sticky: a sheet of coloured paper, not a backing under the text.
 *
 * Everywhere else our tone goes as a 20-percent fill over the paper, but a sticky
 * lies ON the canvas, and as a pale card it stops reading. So its fill is solid
 * and the letters are light — as in Whimsical (docs/sticky-whimsical.md,
 * section 2). No edge is needed then: a solid tone is its own border.
 *
 * The tone still cannot be taken at full strength: against light ink our ten
 * tones give from 2.9 to 5.6, that is, half of them do not pass 4.5. Nor should
 * the mid tone: it is exactly in the middle. So the tone is not taken as it is
 * but brought to one lightness — multiplied by the fraction at which the contrast
 * with the ink is exactly 4.5. Every tone has its own fraction: mustard darkens,
 * slate lightens. The result is a family where all ten papers hold a letter
 * equally and differ only in tone; their board palette is built the same way —
 * `oklch` with one lightness for the whole theme and different saturations.
 *
 * The paper and the ink are one for both skins, and that is decided by numbers,
 * not by taste. Theirs depends on the theme (light 60 % lightness, dark 50 %),
 * but the reason is their canvas: it is almost black, and a sheet at full
 * lightness glows on it. Our dark canvas is `#2d3142`, noticeably lighter. Paper
 * taken at 4.5 against the letters gives 4.5 against the light canvas and 2.6
 * against the dark one, so it is visible on both. Darkening it "as theirs" drowns
 * it in the dark canvas (1.7), lightening it loses the letter. No choice here.
 */

/**
 * A sticky's ink: the same light tone as the dark skin's `--ink`. Light in both
 * skins, because the paper is one and the same in both.
 */
export const STICKY_INK = '#f5f5f5'

/** The paper's contrast with the ink: the system's text threshold, exactly. */
export const STICKY_CONTRAST = 4.5

/** The colour of a sticky that was never given one. */
export const STICKY_DEFAULT = 'mustard'

const rgb = (hex: string) => [0, 1, 2].map((i) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16))
const toHex = (v: number[]) => `#${v.map((c) => c.toString(16).padStart(2, '0')).join('')}`

/** Relative luminance by WCAG — the same formula as in the contrast check. */
function lum(v: number[]): number {
	const c = v.map((x) => {
		const s = x / 255
		return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
	})
	return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!
}

function contrast(a: number[], b: number[]): number {
	const x = lum(a)
	const y = lum(b)
	return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

/**
 * A sticky's paper: the tone multiplied by the fraction at which the contrast
 * with the ink is exactly `STICKY_CONTRAST`.
 *
 * The fraction is found by bisection: inverting the luminance formula — a sum of
 * three powers of 2.4 — is not possible with algebra, and twenty-four bisections
 * are more than enough. The contrast is checked on paper that is ALREADY ROUNDED,
 * otherwise rounding to a byte would take the finished colour a hundredth below
 * the threshold, and the check would have to forgive that hundredth.
 *
 * From above the fraction is limited by 255: there is nowhere further to multiply
 * a channel. If the limit was reached, the paper stayed darker than needed — that
 * is, the contrast is only ABOVE the threshold. So the threshold holds for any
 * colour, not only our ten: `color=#ffffff` becomes grey, `#000000` stays black.
 */
function stickyPaper(hex: string): string {
	const tone = rgb(hex)
	const ink = rgb(STICKY_INK)
	const at = (k: number) => tone.map((c) => Math.min(255, Math.round(c * k)))
	let lo = 0
	let hi = 255 / Math.max(...tone, 1)
	for (let i = 0; i < 24; i++) {
		const mid = (lo + hi) / 2
		if (contrast(at(mid), ink) >= STICKY_CONTRAST) lo = mid
		else hi = mid
	}
	return toHex(at(lo))
}

/** A sticky's paper, its tone and the ink that reads on that paper. */
export function stickySwatch(color: string | undefined): Paper {
	const sw = swatchOf(color) ?? PALETTE[STICKY_DEFAULT]!
	const hex = sw.stroke.slice(0, 7)
	return { fill: stickyPaper(hex), stroke: hex, ink: STICKY_INK }
}
