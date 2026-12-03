/*
 * Выгрузка холста в SVG и PNG.
 *
 * Узлы у нас — это DOM, а связи — SVG, поэтому выгрузка не может быть просто
 * «сохранить картинку»: половину сцены браузер в файл не отдаёт. Зато он
 * честно отвечает на два вопроса — где что лежит и какого оно цвета. На этом
 * всё и построено: геометрия берётся замером живых элементов, цвета —
 * из `getComputedStyle`, то есть ровно те, что сейчас на экране, вместе со
 * шкурой и цветами узлов.
 *
 * Текст выносится пословно: каждое слово ставится в ту точку, где его
 * показал браузер. Перенос строк, выравнивание и курсив внутри подписи
 * получаются сами собой, без собственной раскладки текста, — а за неё
 * в экспортах обычно и платят кривыми картинками.
 */

import { CLIP } from './layout/edges.ts'
import type { Camera, Rect } from './types.ts'

const f = (n: number) => (Math.round(n * 100) / 100).toString()

const esc = (s: string) =>
	s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

/** Свойства, которые делают нарисованное нарисованным. */
const PAINT = [
	'fill',
	'stroke',
	'stroke-width',
	'stroke-dasharray',
	'stroke-linecap',
	'stroke-linejoin',
	'opacity',
]

/** Служебное, чему в файле не место: подсказки жестов и зоны попадания. */
const CHROME = ['.mm-preview', '.mm-stub', '.mm-guides', '.mm-edge-hit']

function paintFrom(src: Element, dst: Element) {
	const cs = getComputedStyle(src)
	dst.setAttribute('style', PAINT.map((p) => `${p}:${cs.getPropertyValue(p)}`).join(';'))
	for (let i = 0; i < src.children.length; i++) {
		const a = src.children[i]
		const b = dst.children[i]
		if (a && b) paintFrom(a, b)
	}
}

function shapeOf(shape: string, r: Rect, cs: CSSStyleDeclaration): string {
	const fill = cs.backgroundColor
	const stroke = cs.borderTopColor
	const sw = parseFloat(cs.borderTopWidth) || 0
	const paint = `fill="${fill}"${sw ? ` stroke="${stroke}" stroke-width="${f(sw)}"` : ''}`
	const poly = CLIP[shape as keyof typeof CLIP]

	if (poly) {
		const pts = poly.map(([px, py]) => `${f(r.x + px * r.w)},${f(r.y + py * r.h)}`).join(' ')
		return `<polygon points="${pts}" ${paint}/>`
	}
	if (shape === 'circle') {
		return `<ellipse cx="${f(r.x + r.w / 2)}" cy="${f(r.y + r.h / 2)}" rx="${f(r.w / 2)}" ry="${f(r.h / 2)}" ${paint}/>`
	}
	const rx = shape === 'stadium' ? r.h / 2 : parseFloat(cs.borderTopLeftRadius) || 0
	return `<rect x="${f(r.x)}" y="${f(r.y)}" width="${f(r.w)}" height="${f(r.h)}" rx="${f(rx)}" ${paint}/>`
}

/**
 * Собрать SVG всего, что сейчас на холсте.
 *
 * `cam` нужна, чтобы перевести экранные замеры обратно в мировые координаты:
 * масштаб на выгрузку влиять не должен, иначе отдалённая схема выгружалась бы
 * мелкой и мылкой.
 */
export function buildSvg(host: HTMLElement, cam: Camera, paper: string, pad = 48): string {
	const hostRect = host.getBoundingClientRect()
	const toWorld = (x: number, y: number) => ({
		x: (x - hostRect.left - cam.x) / cam.z,
		y: (y - hostRect.top - cam.y) / cam.z,
	})
	const worldRect = (el: Element): Rect => {
		const b = el.getBoundingClientRect()
		const a = toWorld(b.left, b.top)
		return { x: a.x, y: a.y, w: b.width / cam.z, h: b.height / cam.z }
	}

	let box: Rect | null = null
	const grow = (r: Rect) => {
		if (!r.w && !r.h) return
		box = box
			? {
					x: Math.min(box.x, r.x),
					y: Math.min(box.y, r.y),
					w: Math.max(box.x + box.w, r.x + r.w) - Math.min(box.x, r.x),
					h: Math.max(box.y + box.h, r.y + r.h) - Math.min(box.y, r.y),
				}
			: { ...r }
	}

	const body: string[] = []

	// 1. Связи и украшения уже нарисованы в SVG — их достаточно перенести,
	//    подставив вычисленные стили вместо наших классов.
	const live = host.querySelector('.mm-edges') as SVGSVGElement | null
	if (live) {
		// Слой связей сдвинут влево-вверх на поле под отрицательные координаты,
		// а группы внутри сдвинуты на столько же обратно. В файле этого поля
		// нет, поэтому возвращаем сдвиг руками — иначе связи уезжают от узлов
		// ровно на его ширину.
		const dx = parseFloat(live.style.left) || 0
		const dy = parseFloat(live.style.top) || 0
		const copy = live.cloneNode(true) as SVGSVGElement
		paintFrom(live, copy)
		for (const sel of CHROME) for (const n of copy.querySelectorAll(sel)) n.remove()
		for (const n of copy.querySelectorAll('[style*="display: none"]')) n.remove()
		body.push(`<g transform="translate(${f(dx)},${f(dy)})">`)
		for (const child of [...copy.children]) body.push(child.outerHTML)
		body.push('</g>')
		const bb = live.getBBox()
		grow({ x: bb.x + dx, y: bb.y + dy, w: bb.width, h: bb.height })
	}

	// 2. Узлы: фигура по форме, текст — пословно по измеренным местам.
	for (const el of host.querySelectorAll<HTMLElement>('.mm-node')) {
		const r = worldRect(el)
		grow(r)
		const cs = getComputedStyle(el)
		if (cs.opacity === '0') continue
		body.push(shapeOf(el.dataset.shape ?? 'rect', r, cs))
		body.push(...insides(el, worldRect))
		body.push(...words(el, toWorld))
	}

	// 3. Подписи связей лежат отдельным слоем и тоже состоят из слов.
	for (const el of host.querySelectorAll<HTMLElement>('.mm-label')) {
		grow(worldRect(el))
		body.push(...words(el, toWorld))
	}

	// 4. Заголовки схем мерить нельзя: на экране они держат постоянный размер,
	// то есть в мировых единицах то растут, то сжимаются вместе с масштабом.
	// В картинке у них один размер — свой, как если бы смотрели вблизи.
	for (const el of host.querySelectorAll<HTMLElement>('.mm-title')) {
		const text = el.textContent ?? ''
		if (!text) continue
		const cs = getComputedStyle(el)
		const size = parseFloat(cs.fontSize)
		const x = Number(el.dataset.x ?? 0)
		const y = Number(el.dataset.y ?? 0) - size * 0.7
		grow({ x, y: y - size, w: text.length * size * 0.6, h: size * 1.4 })
		body.push(
			`<text x="${f(x)}" y="${f(y)}" font-family="${esc(cs.fontFamily)}" font-size="${f(size)}"` +
				` font-weight="${cs.fontWeight}" fill="${cs.color}">${esc(text)}</text>`
		)
	}

	const b: Rect = box ?? { x: 0, y: 0, w: 100, h: 100 }
	const x = f(b.x - pad)
	const y = f(b.y - pad)
	const w = f(b.w + pad * 2)
	const h = f(b.h + pad * 2)
	return [
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${w} ${h}" width="${w}" height="${h}">`,
		`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${paper}"/>`,
		...body,
		'</svg>',
	].join('\n')
}

const CLEAR = new Set(['rgba(0, 0, 0, 0)', 'transparent', ''])

/**
 * Всё нарисованное внутри узла: галочка задачи, подложка у `кода`.
 *
 * Это тоже обычные элементы с фоном и рамкой, поэтому берутся тем же
 * способом — замером. Галочка внутри — единственное исключение: она
 * нарисована псевдоэлементом, а псевдоэлемент не измерить, поэтому её
 * приходится повторить вручную.
 */
function insides(el: HTMLElement, worldRect: (el: Element) => Rect): string[] {
	const out: string[] = []
	for (const kid of el.querySelectorAll<HTMLElement>('*')) {
		if (kid instanceof HTMLImageElement) {
			const r = worldRect(kid)
			out.push(
				`<image href="${esc(kid.src)}" x="${f(r.x)}" y="${f(r.y)}" width="${f(r.w)}" height="${f(r.h)}"/>`
			)
			continue
		}
		const cs = getComputedStyle(kid)
		const bg = cs.backgroundColor
		const bw = parseFloat(cs.borderTopWidth) || 0
		if (CLEAR.has(bg) && !bw) continue
		const r = worldRect(kid)
		if (!r.w || !r.h) continue
		const rx = parseFloat(cs.borderTopLeftRadius) || 0
		out.push(
			`<rect x="${f(r.x)}" y="${f(r.y)}" width="${f(r.w)}" height="${f(r.h)}" rx="${f(rx)}"` +
				` fill="${CLEAR.has(bg) ? 'none' : bg}"${bw ? ` stroke="${cs.borderTopColor}" stroke-width="${f(bw)}"` : ''}/>`
		)
		if (kid.dataset.on === '1') {
			const s = Math.min(r.w, r.h)
			out.push(
				`<path d="M${f(r.x + s * 0.26)},${f(r.y + s * 0.52)} l${f(s * 0.18)},${f(s * 0.2)} l${f(s * 0.3)},${f(-s * 0.38)}"` +
					` fill="none" stroke="${getComputedStyle(el).getPropertyValue('--paper') || '#fff'}" stroke-width="${f(s * 0.15)}" stroke-linecap="round" stroke-linejoin="round"/>`
			)
		}
	}
	return out
}

/**
 * Слова элемента на их местах.
 *
 * Измеряется каждое слово отдельно — диапазоном по самому тексту. Это
 * единственный способ узнать, где браузер перенёс строку, не повторяя его
 * раскладку у себя; заодно каждое слово приносит свои начертание и цвет,
 * поэтому жирное внутри подписи остаётся жирным.
 */
function words(el: HTMLElement, toWorld: (x: number, y: number) => { x: number; y: number }): string[] {
	const out: string[] = []
	const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
	const range = document.createRange()
	for (let t = walk.nextNode(); t; t = walk.nextNode()) {
		const text = t.nodeValue ?? ''
		const parent = t.parentElement
		if (!parent) continue
		const cs = getComputedStyle(parent)
		const deco = cs.textDecorationLine
		for (const m of text.matchAll(/\S+/g)) {
			range.setStart(t, m.index)
			range.setEnd(t, m.index + m[0].length)
			const r = range.getBoundingClientRect()
			if (!r.width) continue
			const p = toWorld(r.left + r.width / 2, r.top + r.height / 2)
			out.push(
				`<text x="${f(p.x)}" y="${f(p.y)}" text-anchor="middle" dominant-baseline="central"` +
					` font-family="${esc(cs.fontFamily)}" font-size="${f(parseFloat(cs.fontSize))}"` +
					` font-weight="${cs.fontWeight}" font-style="${cs.fontStyle}" fill="${cs.color}"` +
					(deco && deco !== 'none' ? ` text-decoration="${deco}"` : '') +
					`>${esc(m[0])}</text>`
			)
		}
	}
	return out
}

/**
 * SVG в PNG через картинку и канвас. Внешних ссылок внутри нет, поэтому
 * канвас не «пачкается» и отдаёт файл.
 */
/**
 * Внешние картинки внутрь SVG, строкой `data:`.
 *
 * Без этого PNG собирается без них: растеризация идёт через `<img>` с SVG
 * в `blob:`, а оттуда чужой адрес не загружается — для браузера это другой
 * источник. Картинка, которую человек видит на холсте, в выгрузке просто
 * пропадала, и догадаться почему было неоткуда.
 *
 * Непрочитанные остаются как были: пусть лучше одна картинка не доедет,
 * чем не соберётся весь PNG.
 */
export async function inlineImages(svg: string): Promise<string> {
	const urls = [...new Set([...svg.matchAll(/<image href="([^"]+)"/g)].map((m) => m[1]!))]
	const outside = urls.filter((u) => !u.startsWith('data:'))
	if (!outside.length) return svg
	const pairs = await Promise.all(
		outside.map(async (u) => {
			try {
				const r = await fetch(u, { mode: 'cors' })
				if (!r.ok) return null
				const blob = await r.blob()
				const data = await new Promise<string>((res, rej) => {
					const fr = new FileReader()
					fr.onload = () => res(String(fr.result))
					fr.onerror = () => rej(new Error('не прочиталось'))
					fr.readAsDataURL(blob)
				})
				return [u, data] as const
			} catch {
				return null
			}
		})
	)
	let out = svg
	for (const pair of pairs) {
		if (!pair) continue
		// Адрес встречается ровно в атрибуте, который мы сами и собрали,
		// поэтому замена по строке безопасна.
		out = out.split(`<image href="${pair[0]}"`).join(`<image href="${pair[1]}"`)
	}
	return out
}

export function toPng(svg: string, scale = 2): Promise<Blob> {
	return new Promise((resolve, reject) => {
		const img = new Image()
		const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }))
		img.onload = () => {
			const c = document.createElement('canvas')
			c.width = Math.max(1, Math.round(img.width * scale))
			c.height = Math.max(1, Math.round(img.height * scale))
			const ctx = c.getContext('2d')!
			ctx.scale(scale, scale)
			ctx.drawImage(img, 0, 0)
			URL.revokeObjectURL(url)
			c.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('канвас не отдал картинку'))), 'image/png')
		}
		img.onerror = () => {
			URL.revokeObjectURL(url)
			reject(new Error('браузер не прочитал собранный SVG'))
		}
		img.src = url
	})
}
