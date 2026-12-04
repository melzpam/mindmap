import type { Block, Deco, Rect } from '../types.ts'

/*
 * Laying out a table: a column's width by its widest cell, a row's height by its
 * tallest.
 *
 * Apart from a board, although the grid is common to both. On a board a cell is a
 * container in which cards pile up, and that is why there are gaps, a minimum
 * column width and insets inside a cell. In a table a cell is one label, and all
 * of that would only drive empty space: the cells must stand flush, otherwise the
 * grid stops reading as a table.
 */

/** The margins inside a cell. More horizontally: text must not stick to the line. */
const PAD_X = 12
const PAD_Y = 7

export function layoutTable(block: Block): Rect {
	const cells = block.nodes.filter((n) => !n.dummy)
	if (cells.length === 0) return { x: 0, y: 0, w: 0, h: 0 }

	let rows = 0
	let cols = 0
	for (const n of cells) {
		rows = Math.max(rows, (n.lane ?? 0) + 1)
		cols = Math.max(cols, (n.col ?? 0) + 1)
	}

	const colW = new Array<number>(cols).fill(0)
	const rowH = new Array<number>(rows).fill(0)
	for (const n of cells) {
		const c = n.col ?? 0
		const r = n.lane ?? 0
		colW[c] = Math.max(colW[c]!, n.w + PAD_X * 2)
		rowH[r] = Math.max(rowH[r]!, n.h + PAD_Y * 2)
	}

	// The columns' left and the rows' top edges — the grid lines stand there too.
	const colX: number[] = []
	let x = 0
	for (let c = 0; c < cols; c++) {
		colX.push(x)
		x += colW[c]!
	}
	const rowY: number[] = []
	let y = 0
	for (let r = 0; r < rows; r++) {
		rowY.push(y)
		y += rowH[r]!
	}
	const w = x
	const h = y

	for (const n of cells) {
		// The text is pushed to the cell's left edge rather than centred: the words in
		// a column must start on one vertical, otherwise the column does not read
		// from top to bottom.
		n.x = colX[n.col ?? 0]! + PAD_X
		n.y = rowY[n.lane ?? 0]! + (rowH[n.lane ?? 0]! - n.h) / 2
	}

	const deco: Deco[] = []
	// A header is a band, not a bold typeface: the typeface in a table is set by the
	// markdown itself, and substituting it by layout would lie about the text.
	if (rows > 0) deco.push({ kind: 'band', x: 0, y: 0, w, h: rowH[0]! })
	for (let r = 1; r < rows; r++) deco.push({ kind: 'hline', y: rowY[r]!, x1: 0, x2: w })
	for (let c = 1; c < cols; c++) deco.push({ kind: 'vline', x: colX[c]!, y1: 0, y2: h })
	deco.push({ kind: 'frame', x: 0, y: 0, w, h, label: '' })
	block.deco = deco

	return { x: 0, y: 0, w, h }
}
