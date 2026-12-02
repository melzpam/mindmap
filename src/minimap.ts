/*
 * Миникарта: перевод мира в окошко и обратно.
 *
 * Весь счёт — арифметика без DOM, поэтому проверяется числами, как жесты.
 * Камера живёт в экранных пикселях: `x` и `y` — сдвиг холста, `z` — масштаб.
 * Значит видимый кусок мира получается из неё делением, и никакой геометрии
 * для этого не нужно.
 */

import type { Camera, Rect } from './types.ts'

export interface Size {
	w: number
	h: number
}

/** Перевод мира в окошко: `bx = x * k + ox`. */
export interface Fit {
	k: number
	ox: number
	oy: number
}

/**
 * Вписать содержимое в окошко. По короткой оси остаётся поле: содержимое
 * ложится в середину, а не прижимается к краю.
 */
export function fit(content: Rect, box: Size, pad = 5): Fit {
	// Нулевая ширина у документа из одного узла-пустышки — не повод делить на ноль.
	const w = Math.max(content.w, 1)
	const h = Math.max(content.h, 1)
	const k = Math.max(Math.min((box.w - pad * 2) / w, (box.h - pad * 2) / h), 1e-6)
	return {
		k,
		ox: pad + (box.w - pad * 2 - w * k) / 2 - content.x * k,
		oy: pad + (box.h - pad * 2 - h * k) / 2 - content.y * k,
	}
}

/**
 * Кусок мира, который сейчас на экране. `|| 0` убирает минус-ноль: камера
 * в нуле давала бы `-0`, а он отличается от нуля при сравнении.
 */
export function viewRect(cam: Camera, host: Size): Rect {
	return {
		x: -cam.x / cam.z || 0,
		y: -cam.y / cam.z || 0,
		w: host.w / cam.z,
		h: host.h / cam.z,
	}
}

/** Мировой прямоугольник в координатах окошка. */
export function toBox(r: Rect, t: Fit): Rect {
	return { x: r.x * t.k + t.ox, y: r.y * t.k + t.oy, w: r.w * t.k, h: r.h * t.k }
}

/** Камера, при которой точка окошка оказывается в середине холста. */
export function camFor(bx: number, by: number, t: Fit, host: Size, z: number): { x: number; y: number } {
	return {
		x: host.w / 2 - ((bx - t.ox) / t.k) * z,
		y: host.h / 2 - ((by - t.oy) / t.k) * z,
	}
}

/**
 * Влезает ли содержимое в экран целиком — по этому режим «авто» решает,
 * показывать ли миникарту. Запас в 10% нужен, чтобы окошко не мигало,
 * когда зум ходит вокруг границы.
 */
export function fitsScreen(content: Rect, host: Size, z: number, slack = 1.1): boolean {
	return content.w * z <= host.w * slack && content.h * z <= host.h * slack
}

/** Общий прямоугольник — для «вписать выделенное» и для габаритов блока. */
export function union(rects: Rect[]): Rect | null {
	if (rects.length === 0) return null
	let minX = Infinity
	let minY = Infinity
	let maxX = -Infinity
	let maxY = -Infinity
	for (const r of rects) {
		minX = Math.min(minX, r.x)
		minY = Math.min(minY, r.y)
		maxX = Math.max(maxX, r.x + r.w)
		maxY = Math.max(maxY, r.y + r.h)
	}
	return { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
}

/**
 * Схема для окошка одной строкой `path`. Прямоугольник тоньше пикселя
 * браузер рисует бледнее, чем надо, поэтому ширину и высоту не опускаем
 * ниже единицы: на миникарте узел — это штрих, а не точный силуэт.
 */
export function rectPath(rects: Rect[], t: Fit): string {
	let d = ''
	for (const r of rects) {
		const x = Math.round((r.x * t.k + t.ox) * 10) / 10
		const y = Math.round((r.y * t.k + t.oy) * 10) / 10
		const w = Math.max(Math.round(r.w * t.k * 10) / 10, 1)
		const h = Math.max(Math.round(r.h * t.k * 10) / 10, 1)
		d += `M${x} ${y}h${w}v${h}h${-w}z`
	}
	return d
}
