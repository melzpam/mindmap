import type { Block, Cell, Deco, Node, Rect } from '../types.ts'

/**
 * Раскладка доски: строки × колонки с карточками в ячейках.
 *
 * Один движок закрывает несколько типов, потому что у них общая форма,
 * а различается только то, откуда берутся измерения:
 *
 *   swimlane  — строки это дорожки (кто делает), колонки это шаги потока;
 *   kanban    — строк нет, колонки это состояния, карточки копятся в стопку;
 *   story map — колонки это активности, строки это релизы;
 *   journey   — колонки это шаги, одна строка карточек плюс кривая настроения.
 *
 * Ширину колонки задаёт самая широкая карточка в ней, высоту строки — самая
 * высокая стопка. Поэтому ячейки не равновелики: подгонять их под один размер
 * означало бы гнать пустое место ради симметрии.
 */

const HEADER_H = 32
const LANE_W = 128
const CELL_PAD = 12
const CARD_GAP = 8
const COL_GAP = 16
const MIN_COL_W = 140

export function layoutBoard(block: Block): Rect {
	const nodes = block.nodes.filter((n) => !n.dummy)
	const lanes = block.lanes ?? []
	const columns = block.columns ?? []
	const nRows = Math.max(1, lanes.length)
	const nCols = Math.max(1, columns.length)
	if (nodes.length === 0) return { x: 0, y: 0, w: 0, h: 0 }

	// Раскладываем по ячейкам, сохраняя порядок записи внутри каждой.
	const cell: Node[][][] = Array.from({ length: nRows }, () =>
		Array.from({ length: nCols }, () => [] as Node[])
	)
	for (const n of nodes) {
		const r = Math.min(nRows - 1, Math.max(0, n.lane ?? 0))
		const c = Math.min(nCols - 1, Math.max(0, n.col ?? 0))
		cell[r]![c]!.push(n)
	}

	const colW: number[] = []
	for (let c = 0; c < nCols; c++) {
		let w = MIN_COL_W
		for (let r = 0; r < nRows; r++) for (const n of cell[r]![c]!) w = Math.max(w, n.w)
		colW.push(Math.ceil((w + CELL_PAD * 2) / 4) * 4)
	}

	const rowH: number[] = []
	for (let r = 0; r < nRows; r++) {
		let h = 0
		for (let c = 0; c < nCols; c++) {
			const stack = cell[r]![c]!
			if (stack.length === 0) continue
			let sum = 0
			for (const n of stack) sum += n.h + CARD_GAP
			h = Math.max(h, sum - CARD_GAP)
		}
		rowH.push(Math.ceil((Math.max(h, 44) + CELL_PAD * 2) / 4) * 4)
	}

	const laneW = lanes.length ? LANE_W : 0
	const headerH = columns.length ? HEADER_H : 0

	const colX: number[] = []
	let x = laneW
	for (let c = 0; c < nCols; c++) {
		colX.push(x)
		x += colW[c]! + COL_GAP
	}
	const totalW = x - COL_GAP

	const rowY: number[] = []
	let y = headerH
	for (let r = 0; r < nRows; r++) {
		rowY.push(y)
		y += rowH[r]!
	}
	const totalH = y

	for (let r = 0; r < nRows; r++) {
		for (let c = 0; c < nCols; c++) {
			const stack = cell[r]![c]!
			if (stack.length === 0) continue
			let sum = 0
			for (const n of stack) sum += n.h + CARD_GAP
			sum -= CARD_GAP
			let cy = rowY[r]! + (rowH[r]! - sum) / 2
			for (const n of stack) {
				n.x = colX[c]! + (colW[c]! - n.w) / 2
				n.y = cy
				cy += n.h + CARD_GAP
			}
		}
	}

	// Прямоугольники ячеек нужны перетаскиванию: по ним ищется, куда ляжет
	// карточка. Считаются здесь, потому что только тут известны колонки и строки.
	const cells: Cell[] = []
	for (let r = 0; r < nRows; r++) {
		for (let c = 0; c < nCols; c++) {
			cells.push({ lane: r, col: c, x: colX[c]!, y: rowY[r]!, w: colW[c]!, h: rowH[r]! })
		}
	}
	block.cells = cells

	const deco: Deco[] = []

	// Полосы строк чередуются — так взгляд не теряет дорожку на широкой доске.
	for (let r = 0; r < nRows; r++) {
		deco.push({
			kind: 'band',
			x: 0,
			y: rowY[r]!,
			w: totalW,
			h: rowH[r]!,
			tone: r % 2 ? 'odd' : 'even',
		})
		if (lanes[r]) {
			deco.push({ kind: 'text', x: 12, y: rowY[r]! + 20, text: lanes[r]!, anchor: 'start' })
		}
	}
	// Заголовок печатается один раз на группу подряд идущих одинаковых колонок
	// и центрируется по всей группе — иначе «Приход, Приход» читается как две
	// разные стадии.
	for (let c = 0; c < nCols; c++) {
		if (!columns[c]) continue
		if (c > 0 && columns[c] === columns[c - 1]) continue
		let last = c
		while (last + 1 < nCols && columns[last + 1] === columns[c]) last++
		const from = colX[c]!
		const to = colX[last]! + colW[last]!
		deco.push({ kind: 'text', x: (from + to) / 2, y: headerH - 12, text: columns[c]!, anchor: 'middle' })
		if (last + 1 < nCols) {
			deco.push({ kind: 'vline', x: to + COL_GAP / 2, y1: 0, y2: totalH })
		}
	}
	if (lanes.length) deco.push({ kind: 'vline', x: laneW - COL_GAP / 2, y1: headerH, y2: totalH })
	if (columns.length) deco.push({ kind: 'hline', y: headerH, x1: 0, x2: totalW })

	// Кривая настроения: journey без неё читается как обычная таблица.
	if (block.board === 'journey') {
		const pts = nodes
			.filter((n) => n.score !== undefined)
			.sort((a, b) => (a.col ?? 0) - (b.col ?? 0))
		if (pts.length > 1) {
			const top = totalH + 16
			const band = 56
			const at = (n: Node) => ({
				x: n.x + n.w / 2,
				y: top + band - ((n.score! - 1) / 4) * band,
			})
			// Плавная ломаная через точки: настроение — это тренд, а не ступеньки.
			const p0 = at(pts[0]!)
			let d = `M${p0.x.toFixed(1)},${p0.y.toFixed(1)}`
			for (let i = 0; i < pts.length - 1; i++) {
				const a = at(pts[i]!)
				const b = at(pts[i + 1]!)
				const mx = (a.x + b.x) / 2
				d += `C${mx.toFixed(1)},${a.y.toFixed(1)} ${mx.toFixed(1)},${b.y.toFixed(1)} ${b.x.toFixed(1)},${b.y.toFixed(1)}`
			}
			deco.push({ kind: 'path', d, accent: true })
			for (const p of pts) {
				const q = at(p)
				deco.push({ kind: 'dot', x: q.x, y: q.y, r: 4 })
			}
			block.deco = deco
			return { x: 0, y: 0, w: totalW, h: top + band + 16 }
		}
	}

	block.deco = deco
	return { x: 0, y: 0, w: totalW, h: totalH }
}
