import type { Edge, Node } from '../types.ts'

export interface Pt {
	x: number
	y: number
}

const cx = (n: Node) => n.ax + n.aw / 2
const cy = (n: Node) => n.ay + n.ah / 2

/**
 * Точка выхода линии на границе блока — пересечение луча из центра к цели
 * со сторонами бокса. Для ромба и круга дополнительно ужимаем, иначе линия
 * упирается в пустой угол описанного прямоугольника.
 */
export function borderPoint(n: Node, to: Pt): Pt {
	const x0 = cx(n)
	const y0 = cy(n)
	let hw = n.aw / 2
	let hh = n.ah / 2
	if (n.shape === 'diamond') {
		hw *= 0.72
		hh *= 0.72
	} else if (n.shape === 'circle') {
		hw *= 0.78
		hh *= 0.78
	}
	const dx = to.x - x0
	const dy = to.y - y0
	if (dx === 0 && dy === 0) return { x: x0, y: y0 }
	const sx = dx === 0 ? Infinity : hw / Math.abs(dx)
	const sy = dy === 0 ? Infinity : hh / Math.abs(dy)
	const t = Math.min(sx, sy)
	return { x: x0 + dx * t, y: y0 + dy * t }
}

/**
 * Ребро mindmap: кубическая Безье с горизонтальными касательными на обоих концах.
 * Контрольные точки отодвинуты на половину пролёта и чуть сильнее при большом
 * перепаде по вертикали — иначе длинные рёбра выглядят вялыми, а короткие
 * с большим перепадом ломаются.
 */
export function treePath(
	parent: Node,
	child: Node,
	vertical = false,
	angular = false
): string {
	const dir = child.side
	// Горизонтальное и вертикальное дерево — одна и та же задача в повёрнутых
	// осях, поэтому считаем в осях «вдоль ветки / поперёк», а в конце
	// раскладываем обратно.
	const along1 = vertical
		? dir === 1
			? parent.ay + parent.ah
			: parent.ay
		: dir === 1
			? parent.ax + parent.aw
			: parent.ax
	const across1 = vertical ? cx(parent) : cy(parent)
	const along2 = vertical ? (dir === 1 ? child.ay : child.ay + child.ah) : dir === 1 ? child.ax : child.ax + child.aw
	const across2 = vertical ? cx(child) : cy(child)

	const pt = (a: number, b: number) => (vertical ? `${f(b)},${f(a)}` : `${f(a)},${f(b)}`)

	if (angular) {
		// Ломаная со скруглёнными углами: выходим вдоль ветки, сворачиваем
		// поперёк, доходим до ребёнка. Радиус ограничен половиной пролёта,
		// иначе на коротких рёбрах дуги наложатся друг на друга.
		const mid = (along1 + along2) / 2
		const da = Math.abs(along2 - along1)
		const db = Math.abs(across2 - across1)
		const r = Math.max(0, Math.min(10, da / 2, db / 2))
		const sa = along2 >= along1 ? 1 : -1
		const sb = across2 >= across1 ? 1 : -1
		if (r < 1) return `M${pt(along1, across1)}L${pt(along2, across2)}`
		return (
			`M${pt(along1, across1)}` +
			`L${pt(mid - r * sa, across1)}` +
			`Q${pt(mid, across1)} ${pt(mid, across1 + r * sb)}` +
			`L${pt(mid, across2 - r * sb)}` +
			`Q${pt(mid, across2)} ${pt(mid + r * sa, across2)}` +
			`L${pt(along2, across2)}`
		)
	}

	const da = Math.abs(along2 - along1)
	const bend = Math.max(da * 0.5, Math.min(da * 0.5 + Math.abs(across2 - across1) * 0.25, da * 0.9))
	const c1 = along1 + bend * dir
	const c2 = along2 - bend * dir
	return `M${pt(along1, across1)}C${pt(c1, across1)} ${pt(c2, across2)} ${pt(along2, across2)}`
}

const f = (v: number) => (Math.round(v * 10) / 10).toString()

/** Катмулл—Ром через точки, переведённый в кубические Безье. */
function smooth(pts: Pt[], tension = 0.5): string {
	if (pts.length < 2) return ''
	if (pts.length === 2) {
		const [a, b] = pts as [Pt, Pt]
		// Прямой пролёт всё равно слегка изгибаем — так схема читается мягче,
		// а параллельные рёбра не сливаются в одну линию.
		const mx = (a.x + b.x) / 2
		const my = (a.y + b.y) / 2
		const vertical = Math.abs(b.y - a.y) >= Math.abs(b.x - a.x)
		const c1 = vertical ? { x: a.x, y: my } : { x: mx, y: a.y }
		const c2 = vertical ? { x: b.x, y: my } : { x: mx, y: b.y }
		return `M${f(a.x)},${f(a.y)}C${f(c1.x)},${f(c1.y)} ${f(c2.x)},${f(c2.y)} ${f(b.x)},${f(b.y)}`
	}

	let d = `M${f(pts[0]!.x)},${f(pts[0]!.y)}`
	for (let i = 0; i < pts.length - 1; i++) {
		const p0 = pts[i - 1] ?? pts[i]!
		const p1 = pts[i]!
		const p2 = pts[i + 1]!
		const p3 = pts[i + 2] ?? p2
		const c1 = { x: p1.x + ((p2.x - p0.x) / 6) * tension * 2, y: p1.y + ((p2.y - p0.y) / 6) * tension * 2 }
		const c2 = { x: p2.x - ((p3.x - p1.x) / 6) * tension * 2, y: p2.y - ((p3.y - p1.y) / 6) * tension * 2 }
		d += `C${f(c1.x)},${f(c1.y)} ${f(c2.x)},${f(c2.y)} ${f(p2.x)},${f(p2.y)}`
	}
	return d
}

export interface EdgeGeom {
	d: string
	/** Середина линии — туда кладём подпись. */
	mid: Pt
	/** Конец и угол в градусах — туда ставим наконечник. */
	tip: Pt
	angle: number
}

/** Петля на себя: аккуратная дуга справа от блока. */
function selfLoop(n: Node): EdgeGeom {
	const r = Math.max(18, n.ah * 0.45)
	const x = n.ax + n.aw
	const y1 = cy(n) - n.ah * 0.22
	const y2 = cy(n) + n.ah * 0.22
	return {
		d: `M${f(x)},${f(y1)}C${f(x + r * 1.8)},${f(y1 - r)} ${f(x + r * 1.8)},${f(y2 + r)} ${f(x)},${f(y2)}`,
		mid: { x: x + r * 1.35, y: cy(n) },
		tip: { x, y: y2 },
		angle: 150,
	}
}

export function flowGeom(e: Edge): EdgeGeom {
	if (e.from === e.to) return selfLoop(e.from)

	const inner = e.bend
	const firstTarget = inner[0] ?? { x: cx(e.to), y: cy(e.to) }
	const lastSource = inner[inner.length - 1] ?? { x: cx(e.from), y: cy(e.from) }

	const start = borderPoint(e.from, firstTarget)
	const end = borderPoint(e.to, lastSource)
	const pts: Pt[] = [start, ...inner, end]

	const d = smooth(pts)

	// Середина по длине ломаной — достаточно точно для размещения подписи.
	let total = 0
	const seg: number[] = []
	for (let i = 1; i < pts.length; i++) {
		const l = Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y)
		seg.push(l)
		total += l
	}
	let acc = 0
	let mid: Pt = pts[0]!
	for (let i = 0; i < seg.length; i++) {
		if (acc + seg[i]! >= total / 2) {
			const t = seg[i]! === 0 ? 0 : (total / 2 - acc) / seg[i]!
			mid = {
				x: pts[i]!.x + (pts[i + 1]!.x - pts[i]!.x) * t,
				y: pts[i]!.y + (pts[i + 1]!.y - pts[i]!.y) * t,
			}
			break
		}
		acc += seg[i]!
	}

	const prev = pts[pts.length - 2] ?? pts[0]!
	const angle = (Math.atan2(end.y - prev.y, end.x - prev.x) * 180) / Math.PI

	return { d, mid, tip: end, angle }
}

/** Треугольный наконечник как отдельный path — так он красится вместе с ребром. */
export function arrowHead(tip: Pt, angle: number, size = 11): string {
	const a = (angle * Math.PI) / 180
	const back = size
	const half = size * 0.42
	const bx = tip.x - Math.cos(a) * back
	const by = tip.y - Math.sin(a) * back
	const nx = -Math.sin(a) * half
	const ny = Math.cos(a) * half
	return `M${f(tip.x)},${f(tip.y)}L${f(bx + nx)},${f(by + ny)}L${f(bx - nx)},${f(by - ny)}Z`
}
