/*
 * Minimap: the world into the viewport and back.
 *
 * All the arithmetic is DOM-free, so it is tested with numbers, like gestures.
 * The camera lives in screen pixels: `x` and `y` are the canvas offset,
 * `z` the zoom. So the visible piece of the world follows from it by
 * division, and no geometry is needed for that.
 */

import type { Camera, Rect, Size } from './types.ts'

/** The world into the viewport: `bx = x * k + ox`. */
export interface Fit {
	k: number
	ox: number
	oy: number
}

/**
 * Fit the content into the viewport. The short axis keeps a margin: the content
 * lies in the middle rather than against the edge.
 */
export function fit(content: Rect, box: Size, pad = 5): Fit {
	// A one-placeholder document has zero width — still no reason to divide by zero.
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
 * The piece of the world currently on screen. `|| 0` removes negative zero:
 * a camera at zero would give `-0`, and that differs from zero in a comparison.
 */
export function viewRect(cam: Camera, host: Size): Rect {
	return {
		x: -cam.x / cam.z || 0,
		y: -cam.y / cam.z || 0,
		w: host.w / cam.z,
		h: host.h / cam.z,
	}
}

/** A world rectangle in viewport coordinates. */
export function toBox(r: Rect, t: Fit): Rect {
	return { x: r.x * t.k + t.ox, y: r.y * t.k + t.oy, w: r.w * t.k, h: r.h * t.k }
}

/** The camera at which a viewport point lands in the middle of the canvas. */
export function camFor(bx: number, by: number, t: Fit, host: Size, z: number): { x: number; y: number } {
	return {
		x: host.w / 2 - ((bx - t.ox) / t.k) * z,
		y: host.h / 2 - ((by - t.oy) / t.k) * z,
	}
}

/**
 * Is there nothing of the document on the screen? By this the way back is shown:
 * the canvas has no edges, so a pan can leave every node behind, and then the
 * screen is a grid that says nothing about which way they went. An empty document
 * answers no — there is nowhere to go back to.
 */
export function outOfSight(rects: Rect[], view: Rect): boolean {
	const seen = (r: Rect) =>
		r.x < view.x + view.w && r.x + r.w > view.x && r.y < view.y + view.h && r.y + r.h > view.y
	return rects.length > 0 && !rects.some(seen)
}

/**
 * The camera after the canvas has been given a different width — what is on the
 * screen stays on it.
 *
 * The editor's window comes out from the side and takes a piece of the canvas
 * with it. Left alone, the camera keeps its scale and that piece goes under the
 * window: the document is cut off in the middle rather than drawn smaller. So the
 * scale follows the width — the same strip of the world stays visible — and the
 * middle of the view stays the middle. The step is reversible: closing the window
 * brings the camera back to where the opening found it.
 *
 * A canvas with no width answers with the camera as it was: on a phone the editor
 * covers the canvas whole, there is nothing left to keep in sight, and the ratio
 * would be a division by zero.
 *
 * The scale is not held between the limits the wheel and the buttons keep to.
 * Nobody chose it here — it follows the canvas, and a scale stopped at the floor
 * would not come back from it: the way out would be shorter than the way in by
 * however much the floor had eaten, and the window closed would leave the
 * document at a size it never had.
 */
export function keepSeen(cam: Camera, from: Size, to: Size): Camera {
	if (from.w <= 0 || to.w <= 0) return cam
	const z = (cam.z * to.w) / from.w
	// The point of the world the canvas has in its middle, before and after.
	const cx = (from.w / 2 - cam.x) / cam.z
	const cy = (from.h / 2 - cam.y) / cam.z
	return { x: to.w / 2 - cx * z, y: to.h / 2 - cy * z, z }
}

/**
 * Does the content fit on screen whole — this is how the "auto" mode decides
 * whether to show the minimap. The 10% slack keeps the viewport from blinking
 * when the zoom walks around the boundary.
 */
export function fitsScreen(content: Rect, host: Size, z: number, slack = 1.1): boolean {
	return content.w * z <= host.w * slack && content.h * z <= host.h * slack
}

/**
 * The viewport outline as a single `path` string. A rectangle thinner than a
 * pixel is drawn by the browser paler than it should be, so width and height are
 * not dropped below one: on the minimap a node is a stroke, not an exact silhouette.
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
