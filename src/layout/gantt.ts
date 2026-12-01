import type { Block, Deco, Rect } from '../types.ts'

/**
 * Раскладка диаграммы Ганта.
 *
 * По горизонтали — календарное время, по вертикали — задачи в порядке записи,
 * сгруппированные в секции. Ширина задачи задаётся её длительностью, поэтому
 * размер блока здесь вычисляется, а не измеряется по тексту.
 */

const ROW_H = 32
const ROW_GAP = 8
const SECTION_GAP = 16
const LABEL_W = 172
const AXIS_H = 28
const MIN_PX_DAY = 3
const MAX_PX_DAY = 60
const TARGET_W = 1100

const DAY = 86400000

export const LABEL_WIDTH = LABEL_W

export const parseDate = (s: string): number | null => {
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim())
	if (!m) return null
	return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
}

export const formatDate = (t: number) => {
	const d = new Date(t)
	return `${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

/** `30d`, `2w`, `3M`, `1y`, `12h` → миллисекунды. */
export function parseDuration(s: string): number | null {
	const m = /^([\d.]+)\s*(ms|s|min|h|d|w|M|y)$/.exec(s.trim())
	if (!m) return null
	const v = Number(m[1])
	switch (m[2]) {
		case 'ms':
			return v
		case 's':
			return v * 1000
		case 'min':
			return v * 60000
		case 'h':
			return v * 3600000
		case 'd':
			return v * DAY
		case 'w':
			return v * 7 * DAY
		case 'M':
			return v * 30 * DAY
		case 'y':
			return v * 365 * DAY
	}
	return null
}

export function layoutGantt(block: Block): Rect {
	const tasks = block.nodes.filter((n) => !n.dummy && n.ganttStart !== undefined)
	if (tasks.length === 0) return { x: 0, y: 0, w: 0, h: 0 }

	let min = Infinity
	let max = -Infinity
	for (const t of tasks) {
		min = Math.min(min, t.ganttStart!)
		max = Math.max(max, t.ganttEnd!)
	}
	const days = Math.max(1, (max - min) / DAY)
	const pxDay = Math.min(MAX_PX_DAY, Math.max(MIN_PX_DAY, TARGET_W / days))
	const xOf = (t: number) => LABEL_W + ((t - min) / DAY) * pxDay

	const deco: Deco[] = []
	let y = AXIS_H
	let section = ''
	let sectionStart = y
	let band = 0

	const closeSection = (endY: number) => {
		if (!section) return
		deco.push({ kind: 'band', x: 0, y: sectionStart - 4, w: LABEL_W + days * pxDay + 20, h: endY - sectionStart + 4, tone: band % 2 ? 'odd' : 'even' })
		deco.push({ kind: 'text', x: 10, y: sectionStart + 14, text: section, anchor: 'start' })
		band++
	}

	for (const t of tasks) {
		if (t.ganttSection !== section) {
			closeSection(y)
			section = t.ganttSection ?? ''
			y += SECTION_GAP
			sectionStart = y
		}
		t.x = xOf(t.ganttStart!)
		t.w = Math.max(12, xOf(t.ganttEnd!) - xOf(t.ganttStart!))
		t.y = y
		t.h = ROW_H
		deco.push({ kind: 'text', x: LABEL_W - 12, y: y + ROW_H / 2 + 4, text: t.text, anchor: 'end', dim: true })
		y += ROW_H + ROW_GAP
	}
	closeSection(y)

	// Шкала: деления выбираются так, чтобы подписи не слипались.
	const stepDays = days > 240 ? 30 : days > 90 ? 14 : days > 30 ? 7 : 1
	for (let d = 0; d <= days; d += stepDays) {
		const t = min + d * DAY
		const px = xOf(t)
		deco.push({ kind: 'vline', x: px, y1: AXIS_H - 6, y2: y, dashed: true })
		deco.push({ kind: 'text', x: px, y: 14, text: formatDate(t), anchor: 'middle', dim: true })
	}
	deco.push({ kind: 'hline', y: AXIS_H - 6, x1: LABEL_W, x2: xOf(max) })

	// Масштаб запоминаем: перетаскивание переводит сдвиг в пикселях обратно
	// в даты, и делать это оно должно тем же масштабом, что и раскладка.
	block.pxDay = pxDay
	block.timeStart = min
	block.deco = deco
	return { x: 0, y: 0, w: LABEL_W + days * pxDay + 20, h: y }
}
