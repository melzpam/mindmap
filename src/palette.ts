/**
 * Палитра узлов схем.
 *
 * Цвет хранится в файле штатной директивой mermaid:
 *
 *   style n1 fill:#23344f,stroke:#3b82f6,color:#e8ecf3
 *
 * Поэтому в модели живёт имя цвета, а в файл уходят конкретные значения —
 * иначе схема красилась бы только здесь, а в GitHub и Obsidian оставалась серой.
 * При чтении значения сопоставляются обратно с палитрой; незнакомый цвет
 * сохраняется как есть и не теряется при следующем сохранении.
 *
 * Заливки тёмные, текст светлый: на белом фоне GitHub такие плашки читаются
 * не хуже, чем на тёмном холсте здесь.
 */

export interface Swatch {
	fill: string
	stroke: string
	text: string
}

export const PALETTE: Record<string, Swatch> = {
	slate: { fill: '#2a3340', stroke: '#3d4a5c', text: '#e8ecf3' },
	blue: { fill: '#23344f', stroke: '#3b82f6', text: '#e8ecf3' },
	teal: { fill: '#1d3b3a', stroke: '#14b8a6', text: '#e8ecf3' },
	green: { fill: '#1f3a2a', stroke: '#22c55e', text: '#e8ecf3' },
	yellow: { fill: '#3d3520', stroke: '#eab308', text: '#e8ecf3' },
	orange: { fill: '#3e2f1e', stroke: '#f59e0b', text: '#e8ecf3' },
	red: { fill: '#3d2328', stroke: '#ef4444', text: '#e8ecf3' },
	pink: { fill: '#3a2433', stroke: '#ec4899', text: '#e8ecf3' },
	purple: { fill: '#2f2850', stroke: '#7c5cff', text: '#e8ecf3' },
	gray: { fill: '#303640', stroke: '#596273', text: '#e8ecf3' },
}

export const PALETTE_NAMES = Object.keys(PALETTE)

/** Имя цвета или произвольный `#rrggbb` → конкретные значения. */
export function swatchOf(color: string | undefined): Swatch | null {
	if (!color) return null
	const named = PALETTE[color]
	if (named) return named
	if (/^#[0-9a-f]{3,8}$/i.test(color)) return { fill: color, stroke: color, text: '#ffffff' }
	return null
}

const norm = (h: string) => h.trim().toLowerCase()

/** Обратное сопоставление: заливка из файла → имя цвета, если это наш. */
export function colorFromFill(fill: string, stroke?: string): string {
	const f = norm(fill)
	for (const [name, sw] of Object.entries(PALETTE)) {
		if (norm(sw.fill) === f && (!stroke || norm(sw.stroke) === norm(stroke))) return name
	}
	return fill
}


/**
 * Цвета веток карты. Берутся по кругу от номера ветки первого уровня,
 * поэтому соседние крупные ветви всегда различаются, а поддерево
 * наследует цвет своего корня.
 */
export const BRANCH_COLORS = [
	'#2f7fd4',
	'#b03bbf',
	'#d4820f',
	'#17a398',
	'#d4b60f',
	'#d4543b',
	'#7c5cff',
	'#4aa84a',
]

export const branchColor = (i: number) =>
	BRANCH_COLORS[((i % BRANCH_COLORS.length) + BRANCH_COLORS.length) % BRANCH_COLORS.length]!

/** Толщина ветки убывает с глубиной — так читается иерархия. */
export const branchWidth = (depth: number) => Math.max(2, 9 - (depth - 1) * 2.4)
