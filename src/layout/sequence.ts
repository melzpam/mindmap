import type { Block, Deco, Node, Rect } from '../types.ts'

/**
 * Раскладка диаграммы последовательности.
 *
 * Участники стоят в ряд сверху, вниз от каждого идёт линия жизни, сообщения
 * занимают строки в порядке записи. Это не граф: вертикаль здесь — время,
 * поэтому ни слои, ни дерево не подходят, и считается всё напрямую.
 */

const HEAD_GAP = 48
const ROW_H = 44
const COL_GAP = 56
const SELF_W = 48
const PAD_BOTTOM = 32

export function layoutSequence(block: Block): Rect {
	const parts = block.nodes.filter((n) => !n.dummy)
	if (parts.length === 0) return { x: 0, y: 0, w: 0, h: 0 }

	// Колонки: ширина участника плюс зазор. Сообщение самому себе требует
	// места справа от своей колонки, иначе петля наедет на соседа.
	const selfCount = new Map<Node, number>()
	for (const e of block.edges) {
		if (e.from === e.to) selfCount.set(e.from, (selfCount.get(e.from) ?? 0) + 1)
	}

	let x = 0
	for (const p of parts) {
		p.x = x
		p.y = 0
		x += p.w + COL_GAP + (selfCount.get(p) ? SELF_W : 0)
	}

	let headH = 0
	for (const p of parts) headH = Math.max(headH, p.h)
	for (const p of parts) p.y = (headH - p.h) / 2

	const rows = block.edges.length
	const bottom = headH + HEAD_GAP + rows * ROW_H + PAD_BOTTOM

	block.edges.forEach((e, i) => {
		e.row = i
		e.selfLoop = e.from === e.to
		e.bend = []
	})

	const deco: Deco[] = []
	for (const p of parts) {
		deco.push({ kind: 'vline', x: p.x + p.w / 2, y1: headH, y2: bottom, dashed: true })
	}
	block.deco = deco

	const right = parts[parts.length - 1]!
	return { x: 0, y: 0, w: right.x + right.w, h: bottom }
}

/**
 * Координаты сообщения: горизонтальная стрелка на своей строке.
 *
 * Отсчёт идёт от самих участников (их `ay` уже в мировых координатах), а не от
 * нуля блока — иначе сообщения уехали бы к началу холста, пока блок смещён вниз.
 */
export function sequenceGeom(block: Block, edge: { from: Node; to: Node; row?: number }) {
	const parts = block.nodes.filter((n) => !n.dummy)
	let headBottom = 0
	for (const p of parts) headBottom = Math.max(headBottom, p.ay + p.ah)
	const y = headBottom + HEAD_GAP + ((edge.row ?? 0) + 0.5) * ROW_H
	const x1 = edge.from.ax + edge.from.aw / 2
	const x2 = edge.to.ax + edge.to.aw / 2
	return { x1, x2, y, selfW: SELF_W }
}


/** Низ полосы участников в мировых координатах — от него считаются строки. */
function headBottomOf(block: Block): number {
	let h = 0
	for (const p of block.nodes) if (!p.dummy) h = Math.max(h, p.ay + p.ah)
	return h
}

/** Горизонтальный размах диаграммы — ширина черты места вставки. */
export function sequenceSpan(block: Block) {
	let min = Infinity
	let max = -Infinity
	for (const p of block.nodes) {
		if (p.dummy) continue
		min = Math.min(min, p.ax)
		max = Math.max(max, p.ax + p.aw)
	}
	return { x: min, w: max - min }
}

/**
 * Номер места вставки по вертикали: 0 — перед первым сообщением,
 * n — после последнего. Считается по границам между строками, а не по их
 * серединам, иначе сообщение не удаётся положить в самый конец.
 */
export function sequenceSlotAt(block: Block, worldY: number): number {
	const top = headBottomOf(block) + HEAD_GAP
	const raw = Math.round((worldY - top) / ROW_H)
	return Math.min(block.edges.length, Math.max(0, raw))
}

/** Высота черты для места вставки с данным номером. */
export function sequenceSlotY(block: Block, slot: number): number {
	return headBottomOf(block) + HEAD_GAP + slot * ROW_H
}
