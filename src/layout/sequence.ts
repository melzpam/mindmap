import type { Block, Deco, Node, Rect } from '../types.ts'

/**
 * Laying out a sequence diagram.
 *
 * The participants stand in a row at the top, a lifeline goes down from each,
 * messages take rows in the order written. This is not a graph: the vertical here
 * is time, so neither layers nor a tree fit, and everything is computed directly.
 */

const HEAD_GAP = 48
const ROW_H = 44
const COL_GAP = 56
const SELF_W = 48
const PAD_BOTTOM = 32

export function layoutSequence(block: Block): Rect {
	const parts = block.nodes.filter((n) => !n.dummy)
	if (parts.length === 0) return { x: 0, y: 0, w: 0, h: 0 }

	// Columns: a participant's width plus a gap. A message to itself needs room to
	// the right of its own column, otherwise the loop runs onto the neighbour.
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
 * A message's coordinates: a horizontal arrow on its own row.
 *
 * Counted from the participants themselves (their `ay` is already in world
 * coordinates): from the block's zero the messages would run off to the canvas top.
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


/** The bottom of the participants' band in world coordinates — rows count from it. */
function headBottomOf(block: Block): number {
	let h = 0
	for (const p of block.nodes) if (!p.dummy) h = Math.max(h, p.ay + p.ah)
	return h
}

/** The diagram's horizontal span — the width of the insertion mark's line. */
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
 * The insertion place's number down the page: 0 — before the first message,
 * n — after the last. Counted by the borders between rows, not by their middles,
 * otherwise a message cannot be put at the very end.
 */
export function sequenceSlotAt(block: Block, worldY: number): number {
	const top = headBottomOf(block) + HEAD_GAP
	const raw = Math.round((worldY - top) / ROW_H)
	return Math.min(block.edges.length, Math.max(0, raw))
}

/** The height of the insertion mark for the given number. */
export function sequenceSlotY(block: Block, slot: number): number {
	return headBottomOf(block) + HEAD_GAP + slot * ROW_H
}
