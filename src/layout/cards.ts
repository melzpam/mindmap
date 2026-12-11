import type { Block, Deco, Node, Rect } from '../types.ts'

/**
 * Laying out a panel of cards: rows of equal cards inside a frame.
 *
 * The form comes from the kind of picture an architecture is explained with — a
 * few tinted boxes one under another, each holding a row of cards with a heading
 * and three lines under it. Two rules make it read as a picture rather than as a
 * heap of boxes:
 *
 *   the cards of one row share a width and a height,
 *   a row longer than `COLS` wraps rather than running off the sheet.
 *
 * Equal sizes are not symmetry for its own sake: a row of boxes each fitted to
 * its own text comes out a ragged fence, and the eye reads the ragged edge as
 * meaning that is not there.
 *
 * The width is counted here and nowhere else, and that matters: a card's height
 * follows the width its text wraps at, so the width has to be known BEFORE the
 * measurement. `cardRows` is what the view asks for it.
 */

/** The room one card takes when the panel is given no width of its own. */
const CARD_W = 240
/** How many cards stand in a row before it wraps onto the next one. */
const COLS = 5
/** Between cards, and between rows. */
const GAP = 16
/** From the frame to the cards. */
const PAD = 16
/** A line of the sub-title, the rail and the note. */
const LINE_H = 14
/** The left margin with the rail's label, and the right one with the note. */
const RAIL_W = 112
const ASIDE_W = 208
/** The width of a sign in the 9px monospace the margins are set in. */
const CH = 5.4

/** One row of a panel: the cards standing in it and the width each of them takes. */
export interface CardRow {
	cards: Node[]
	w: number
}

/**
 * The rows of a panel and the width of a card in each.
 *
 * A row is a list of the markdown: numbers after bullets start a new one. A list
 * longer than `COLS` is cut into rows of equal length — ten systems are five and
 * five, not ten in a line off the edge of the canvas.
 *
 * The width of a card is the room of the panel divided between the cards of its
 * row, so a row of two cards has them wide: that is how a panel of five steps
 * with two wide cards under them comes out even on both rows.
 */
export function cardRows(block: Block): CardRow[] {
	const lists: Node[][] = []
	for (const n of block.nodes) {
		const i = n.lane ?? 0
		;(lists[i] ??= []).push(n)
	}
	const live = lists.filter((l) => l && l.length)
	const colsOf = (l: Node[]) => Math.min(l.length, COLS)
	const maxCols = live.reduce((m, l) => Math.max(m, colsOf(l)), 1)
	const room = block.width ?? maxCols * CARD_W + (maxCols - 1) * GAP

	const out: CardRow[] = []
	for (const list of live) {
		const cols = colsOf(list)
		const w = (room - GAP * (cols - 1)) / cols
		for (let i = 0; i < list.length; i += cols) out.push({ cards: list.slice(i, i + cols), w })
	}
	return out
}

/** The room the panel's cards share — the frame is this wide plus the padding. */
export function cardRoom(block: Block): number {
	const rows = cardRows(block)
	let room = 0
	for (const r of rows) room = Math.max(room, r.cards.length * r.w + (r.cards.length - 1) * GAP)
	return room
}

/**
 * Breaking a margin's text into lines.
 *
 * By the count of signs rather than by measurement, and that is honest here: the
 * margins are set in a monospace of a fixed size, where a sign really is a fixed
 * width. A node would have had to be measured; a note in the margin is not a node.
 */
function wrap(text: string, px: number): string[] {
	const max = Math.max(8, Math.floor(px / CH))
	const out: string[] = []
	for (const para of text.split('\n')) {
		let line = ''
		for (const word of para.trim().split(/\s+/)) {
			if (!word) continue
			if (!line) line = word
			else if (line.length + 1 + word.length <= max) line += ` ${word}`
			else {
				out.push(line)
				line = word
			}
		}
		if (line) out.push(line)
	}
	return out
}

export function layoutCards(block: Block): Rect {
	const rows = cardRows(block)
	if (rows.length === 0) return { x: 0, y: 0, w: 0, h: 0 }
	const room = cardRoom(block)
	const deco: Deco[] = []
	const tint = block.color

	let y = PAD
	// The sub-title stands under the heading, inside the frame: it is the panel's
	// own words about itself, and in the file it stands in the same place.
	if (block.caption) {
		for (const line of wrap(block.caption, room)) {
			y += LINE_H
			deco.push({ kind: 'text', x: PAD, y, text: line, caption: true })
		}
		y += GAP - 4
	}

	for (const row of rows) {
		let h = 0
		for (const n of row.cards) h = Math.max(h, n.h)
		let x = PAD
		for (const n of row.cards) {
			n.w = row.w
			n.h = h
			n.x = x
			n.y = y
			x += row.w + GAP
		}
		y += h + GAP
	}
	const inner = y - GAP + PAD
	const W = room + PAD * 2

	// The frame is drawn last of the panel's own parts: it must know its height.
	deco.unshift({ kind: 'frame', x: 0, y: 0, w: W, h: inner, label: '', tint })

	const rail = block.rail ? wrap(block.rail, RAIL_W - 16) : []
	rail.forEach((line, i) => {
		deco.push({ kind: 'text', x: -12, y: PAD + LINE_H + i * LINE_H, text: line, anchor: 'end', dim: true })
	})
	// `aside="Answers for it: the head of the department"` — the word before the
	// colon is the note's own label and stands apart, in capitals. One key gives
	// the two-part note of the margin; a second key for the label would be a key
	// that exists only because the first one was not read to the end.
	const note = block.aside ?? ''
	const split = note.indexOf(':')
	const label = split > 0 ? note.slice(0, split).trim().toUpperCase() : ''
	const rest = split > 0 ? note.slice(split + 1).trim() : note
	const aside = note ? [...(label ? [label] : []), ...wrap(rest, ASIDE_W - 20)] : []
	if (aside.length) {
		// The rule in the panel's own tone: it ties the note to the box it is about.
		// Without it a note in the margin reads as a note about the whole canvas.
		deco.push({ kind: 'vline', x: W + 10, y1: PAD, y2: PAD + aside.length * LINE_H + 2, tint })
	}
	aside.forEach((line, i) => {
		deco.push({ kind: 'text', x: W + 20, y: PAD + LINE_H + i * LINE_H, text: line, dim: true })
	})

	block.deco = deco
	// The margins are part of the panel's bounds: a label standing outside them
	// would be left out of the fit, of the export and of the minimap.
	const left = rail.length ? RAIL_W : 0
	const right = aside.length ? ASIDE_W : 0
	return { x: left ? -left : 0, y: 0, w: left + W + right, h: inner }
}
