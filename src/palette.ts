/**
 * Палитра узлов и веток.
 *
 * Делится надвое по одному признаку — попадает ли цвет в файл.
 *
 * Цвет узла схемы попадает: он пишется директивой mermaid
 * `style n1 fill:…,stroke:…` и должен выглядеть прилично и на светлой бумаге,
 * и на тёмной. Один цвет не может дать 3:1 против обеих, поэтому заливка
 * задаётся с прозрачностью (смешивается с той бумагой, что под ней),
 * а обводка идёт в полную силу — она читается на фоне собственной заливки.
 *
 * Цвет ветки карты в файл не попадает: он выводится из номера ветки. Значит,
 * его можно держать разным для светлой и тёмной шкуры — что и сделано, иначе
 * средние тона провалились бы по контрасту сразу на обеих.
 *
 * Тона взяты из палитры серий diagram-design: приглушённые, редакторские.
 */

export type Skin = 'dark' | 'light'

export interface Swatch {
	fill: string
	stroke: string
}

/** Заливка с прозрачностью 0x33 ≈ 20% — в пределах 0.18–0.22 из гайда. */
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

/** Имя цвета или произвольный `#rrggbb` → конкретные значения. */
export function swatchOf(color: string | undefined): Swatch | null {
	if (!color) return null
	const named = PALETTE[color]
	if (named) return named
	if (/^#[0-9a-f]{3,8}$/i.test(color)) return { fill: `${color.slice(0, 7)}33`, stroke: color.slice(0, 7) }
	return null
}

const norm = (h: string) => h.trim().toLowerCase()

/** Обратное сопоставление: обводка из файла → имя цвета, если это наш. */
export function colorFromFill(fill: string, stroke?: string): string {
	const probe = norm(stroke ?? fill).slice(0, 7)
	for (const [name, sw] of Object.entries(PALETTE)) {
		if (norm(sw.stroke) === probe) return name
	}
	return stroke ?? fill
}

/**
 * Цвета веток: по кругу от номера ветки первого уровня, поддерево наследует.
 * Два набора, потому что ветка — это голая линия на бумаге, и 3:1 против
 * светлой и тёмной одновременно один тон не даёт.
 */
const BRANCHES: Record<Skin, string[]> = {
	dark: ['#7fa9d8', '#c98bbd', '#d9a05b', '#6fbdb4', '#cfc06a', '#d98f72', '#a99ad6', '#8fbd7f'],
	light: ['#2f6ba8', '#8e3f82', '#a8701f', '#1f7a72', '#8a7a1a', '#a84f32', '#5f4fa0', '#3f7a35'],
}

export const branchColor = (i: number, skin: Skin = 'dark') => {
	const list = BRANCHES[skin]
	return list[((i % list.length) + list.length) % list.length]!
}

/** Толщина ветки убывает с глубиной — так читается иерархия. */
export const branchWidth = (depth: number) => Math.max(2, 9 - (depth - 1) * 2.4)

/**
 * Толщина ветки в `classic` — вдвое с лишним тоньше: 4, 2.5, 1.75, 1.4.
 *
 * Тоньше не из вкуса: в «ветках» это линия МЕЖДУ узлами, а в classic она же
 * проходит под подписью, и прежние девять пикселей читались бы как заливка,
 * а не как ветка. Формула взята у markmap, где она проверена годами.
 */
export const classicWidth = (depth: number) => 1 + 3 / 2 ** depth
