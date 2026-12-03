import type { Block, Deco, Rect } from '../types.ts'

/*
 * Раскладка таблицы: ширина колонки по самой широкой ячейке, высота строки
 * по самой высокой.
 *
 * Отдельно от доски, хотя сетка у них общая. У доски ячейка — контейнер,
 * в котором карточки копятся стопкой, и поэтому там зазоры, минимальная
 * ширина колонки и отступы внутри ячейки. В таблице ячейка — одна подпись,
 * и всё это только гнало бы пустое место: клетки должны стоять встык,
 * иначе сетка перестаёт читаться как таблица.
 */

/** Поля внутри клетки. По горизонтали больше: текст не должен липнуть к линии. */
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

	// Левые края колонок и верхние края строк — по ним же встанут линии сетки.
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
		// Текст прижат к левому краю клетки, а не центрирован: слова в колонке
		// должны начинаться на одной вертикали, иначе колонка не читается
		// сверху вниз.
		n.x = colX[n.col ?? 0]! + PAD_X
		n.y = rowY[n.lane ?? 0]! + (rowH[n.lane ?? 0]! - n.h) / 2
	}

	const deco: Deco[] = []
	// Шапка — полоса, а не жирное начертание: начертание в таблице задаёт
	// сам markdown, и подменять его раскладкой значило бы врать про текст.
	if (rows > 0) deco.push({ kind: 'band', x: 0, y: 0, w, h: rowH[0]! })
	for (let r = 1; r < rows; r++) deco.push({ kind: 'hline', y: rowY[r]!, x1: 0, x2: w })
	for (let c = 1; c < cols; c++) deco.push({ kind: 'vline', x: colX[c]!, y1: 0, y2: h })
	deco.push({ kind: 'frame', x: 0, y: 0, w, h, label: '' })
	block.deco = deco

	return { x: 0, y: 0, w, h }
}
