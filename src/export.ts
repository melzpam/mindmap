/*
 * Exporting the canvas to SVG and PNG.
 *
 * Our nodes are DOM and our edges are SVG, so an export cannot simply be "save
 * the picture": the browser does not hand half the scene into a file. What it
 * does answer honestly is two questions — where everything lies and what colour
 * it is. Everything is built on that: the geometry is taken by measuring live
 * elements, the colours from `getComputedStyle`, that is, exactly those on screen
 * right now, the skin and the node colours included.
 *
 * The text is carried out word by word: every word is placed at the point where
 * the browser showed it. Line breaks, alignment and italics inside a label come
 * out by themselves, with no text layout of our own — and it is that layout which
 * exports usually pay for with crooked pictures.
 */

import { CLIP } from './layout/edges.ts'
import type { Camera, Rect } from './types.ts'

const f = (n: number) => (Math.round(n * 100) / 100).toString()

const esc = (s: string) =>
	s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

/** The properties that make what is drawn drawn. */
const PAINT = [
	'fill',
	'stroke',
	'stroke-width',
	'stroke-dasharray',
	'stroke-linecap',
	'stroke-linejoin',
	'opacity',
]

/** The service parts with no place in a file: gesture hints and hit zones. */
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
 * Assemble an SVG of everything on the canvas right now.
 *
 * `cam` is needed to convert screen measurements back into world coordinates: the
 * zoom must not affect the export, otherwise a diagram viewed from afar would be
 * exported small and blurry.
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

	// 1. Edges and decorations are already drawn in SVG — it is enough to carry them
	//    over, substituting computed styles for our classes.
	const live = host.querySelector('.mm-edges') as SVGSVGElement | null
	if (live) {
		// The edge layer is shifted left and up by a margin for negative coordinates,
		// and the groups inside are shifted back by as much. The file has no such
		// margin, so we return the shift by hand — otherwise the edges move away from
		// the nodes by exactly its width.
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

	// 2. Nodes: the figure by its shape, the text word by word at measured places.
	for (const el of host.querySelectorAll<HTMLElement>('.mm-node')) {
		const r = worldRect(el)
		grow(r)
		const cs = getComputedStyle(el)
		if (cs.opacity === '0') continue
		body.push(shapeOf(el.dataset.shape ?? 'rect', r, cs))
		body.push(...insides(el, worldRect))
		body.push(...words(el, toWorld))
	}

	// 3. Edge labels lie in a layer of their own and also consist of words.
	for (const el of host.querySelectorAll<HTMLElement>('.mm-label')) {
		grow(worldRect(el))
		body.push(...words(el, toWorld))
	}

	// 4. The document's own heading lies in world units — it is part of the picture
	// rather than a label on it — so it is taken by measuring, like a node's text.
	for (const el of host.querySelectorAll<HTMLElement>('.mm-doc-head')) {
		grow(worldRect(el))
		body.push(...words(el, toWorld))
	}

	// 5. Diagram headings must not be measured: on screen they keep a constant size,
	// that is, in world units they grow and shrink along with the zoom. In a picture
	// they have one size — their own, as if looked at from close up.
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
 * Everything drawn inside a node: a task's checkbox, the backing of `code`.
 *
 * These too are ordinary elements with a background and a border, so they are
 * taken the same way — by measuring. The checkmark inside is the only exception:
 * it is drawn with a pseudo-element, and a pseudo-element cannot be measured, so
 * it has to be repeated by hand.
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
 * An element's words in their places.
 *
 * Every word is measured separately — by a range over the text itself. This is
 * the only way to learn where the browser broke a line without repeating its
 * layout ourselves; along the way every word brings its own typeface and colour,
 * so bold inside a label stays bold.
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
 * SVG into PNG through an image and a canvas. There are no external references
 * inside, so the canvas is not "tainted" and gives up the file.
 */
/**
 * External images inside the SVG, as a `data:` string.
 *
 * Without this the PNG is assembled without them: rasterisation goes through an
 * `<img>` with the SVG in `blob:`, and a foreign address does not load from
 * there — for the browser this is another origin. An image a person sees on the
 * canvas simply vanished from the export, with nowhere to guess why.
 *
 * The unread ones stay as they were: better one image not arriving than the whole
 * PNG not assembling.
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
					fr.onerror = () => rej(new Error('could not read it'))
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
		// The address occurs exactly in the attribute we assembled ourselves,
		// so replacing by string is safe.
		out = out.split(`<image href="${pair[0]}"`).join(`<image href="${pair[1]}"`)
	}
	return out
}

/*
 * The canvas limit is neither our invention nor our measurement.
 *
 * Browsers have a ceiling on canvas size, and past it they behave quietly: not an
 * error but an empty picture. The numbers below are the safe fallback from
 * `browserCanvasMaxSize.ts` in tldraw: a side no larger than 8192, an area no
 * larger than 4096² (docs/tldraw-canvas.md, section 3). They have a table of
 * measurements per browser for this; we do not, and we did not invent our own —
 * instead of a table we ask the browser itself, see `usable`.
 *
 * Why at all: on the demo document our canvas gave a PNG of 10736 × 17016, that
 * is 182.7 megapixels — three times above the ceiling of the best browsers and
 * eleven times above what iOS holds. There the export silently gave emptiness.
 */
export const CANVAS_SAFE = { side: 8192, area: 4096 * 4096 }

/**
 * How many times more detailed the PNG is than the canvas. Twice — so the picture
 * stays sharp on a double-density screen, where it is most often pasted.
 */
export const PNG_SCALE = 2

/**
 * The scale that will fit the limit: the one requested, but no larger than the
 * one at which the canvas runs past the side or the area.
 */
export function fitScale(w: number, h: number, want: number, limit = CANVAS_SAFE): number {
	const bySide = Math.min(limit.side / w, limit.side / h)
	const byArea = Math.sqrt(limit.area / (w * h))
	return Math.min(want, bySide, byArea)
}

/**
 * The ladder of scales: what to try and in which order.
 *
 * Three steps, and each means its own thing: "as asked" (twice — that is how a
 * PNG comes out sharp on any screen), "one to one" — as many pixels as in the SVG
 * itself, and "what any browser holds" — the limit from `CANVAS_SAFE`. Going
 * straight down to the lowest would be simpler but unfair: Chromium accepts our
 * 182-megapixel canvas, and spoiling its picture for a foreign ceiling is no good.
 */
export function pngLadder(w: number, h: number, want: number, limit = CANVAS_SAFE): number[] {
	const out: number[] = []
	for (const s of [want, 1, fitScale(w, h, want, limit)]) {
		if (s > 0 && (!out.length || s < out[out.length - 1]! - 1e-9)) out.push(s)
	}
	return out
}

/**
 * A canvas of the ordered size, if the browser really gives it.
 *
 * Checked by deed, not by a table: we paint the last pixel and read it back.
 * A canvas past the ceiling will return transparent — so there is nothing to draw
 * on it. The trial canvas is also the working one: a second such would cost
 * another hundred megabytes.
 */
function usable(c: HTMLCanvasElement, ctx: CanvasRenderingContext2D): boolean {
	const x = c.width - 1
	const y = c.height - 1
	try {
		ctx.fillStyle = '#ffffff'
		ctx.fillRect(x, y, 1, 1)
		const ok = ctx.getImageData(x, y, 1, 1).data[3] === 255
		ctx.clearRect(0, 0, c.width, c.height)
		return ok
	} catch {
		return false
	}
}

/**
 * Safari calls `onload` before it applies the fonts inside the SVG
 * ([webkit 219770](https://bugs.webkit.org/show_bug.cgi?id=219770)): drawing
 * straight away puts a fallback typeface into the PNG. The cure is to wait;
 * tldraw has exactly this, with the same note that the trick is fragile.
 *
 * We wait only where the bug is. The sign is `navigator.vendor`: in WebKit it is
 * Apple's, and that is exactly the border needed — it also covers Chrome on iOS,
 * which is the same WebKit inside. There is no reason for the rest to pay a
 * quarter of a second.
 *
 * `document.fonts.ready` is no help here: the SVG is drawn by a document of its
 * own, and the host document's fonts do not count for it. We have no web fonts
 * anyway — the stacks in the styles end with a system typeface.
 */
const WEBKIT = typeof navigator !== 'undefined' && /Apple/.test(navigator.vendor ?? '')
const fontPause = () => (WEBKIT ? new Promise((r) => setTimeout(r, 250)) : Promise.resolve())

/** The assembled SVG, read by the browser as a picture. */
function loadSvg(svg: string): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const img = new Image()
		const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }))
		img.onload = () => {
			URL.revokeObjectURL(url)
			resolve(img)
		}
		img.onerror = () => {
			URL.revokeObjectURL(url)
			reject(new Error('the browser could not read the assembled SVG'))
		}
		img.src = url
	})
}

/**
 * A PNG from the canvas. Returned together with the scale it came out at: it is
 * not always the one asked for, and that is worth telling a person — a picture at
 * 0.6× is not the same thing as one at 2×.
 */
export async function toPng(svg: string, want = PNG_SCALE): Promise<{ blob: Blob; scale: number }> {
	const img = await loadSvg(svg)
	await fontPause()
	for (const scale of pngLadder(img.width, img.height, want)) {
		const c = document.createElement('canvas')
		// Down, not to the nearest: rounding up would take us past the limit on
		// exactly the step that was computed for it.
		c.width = Math.max(1, Math.floor(img.width * scale))
		c.height = Math.max(1, Math.floor(img.height * scale))
		const ctx = c.getContext('2d')
		if (!ctx || !usable(c, ctx)) continue
		ctx.scale(scale, scale)
		ctx.drawImage(img, 0, 0)
		const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/png'))
		if (blob) return { blob, scale }
	}
	throw new Error('the canvas gave no picture')
}
