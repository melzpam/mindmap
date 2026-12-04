/*
 * Gesture parsing — fingers and the wheel. Taken out of app.ts because this is
 * pure arithmetic: a test sees all of it, without a browser and without a canvas.
 */

export interface Pt {
	x: number
	y: number
}

export interface PinchStep {
	/** By how many times to change the scale on this step. */
	zoom: number
	/** How far the midpoint between the fingers moved — this is panning. */
	dx: number
	dy: number
	/** The point to scale around: the new midpoint. */
	cx: number
	cy: number
}

/** A finger shakes more than a mouse, so its drag threshold is larger. */
export const TOUCH_SLOP = 12
/** How long a finger must be held for the press to become long. */
export const LONG_PRESS_MS = 450
/** The interval within which a second touch reads as a double tap. */
export const DOUBLE_TAP_MS = 300

export const near = (a: Pt, b: Pt, slop: number) =>
	Math.abs(a.x - b.x) <= slop && Math.abs(a.y - b.y) <= slop

const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const dist = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y)

/**
 * What a pinch changed between two frames.
 *
 * The fingers make two different movements at once, and they have to be
 * separated: the distance between them is the scale, their midpoint is the pan.
 * Counting only the scale makes the canvas creep out from under the hand when the
 * fingers travel together; counting only the pan breaks the pinch itself.
 *
 * The scale is taken as a step from the previous frame, not from the start of the
 * gesture: then a lost move event causes no jump, and the camera's scale limit
 * accumulates no "debt" that would fire when the fingers come back.
 */
export function pinchStep(prev: [Pt, Pt], next: [Pt, Pt]): PinchStep {
	const d0 = dist(prev[0], prev[1])
	const d1 = dist(next[0], next[1])
	const m0 = mid(prev[0], prev[1])
	const m1 = mid(next[0], next[1])
	// The fingers can meet in a point: dividing by such a distance gives either
	// infinity or a scale jump by orders of magnitude. Below the threshold we take
	// it that the scale did not change, and keep only the pan.
	const zoom = d0 >= 1 && d1 >= 1 ? d1 / d0 : 1
	return { zoom, dx: m1.x - m0.x, dy: m1.y - m0.y, cx: m1.x, cy: m1.y }
}

/** Those fields of a wheel event from which everything else follows. */
export interface WheelLike {
	deltaX: number
	deltaY: number
	/** 0 — pixels, 1 — lines, 2 — pages. */
	deltaMode: number
	ctrlKey: boolean
	altKey: boolean
	metaKey: boolean
	shiftKey: boolean
}

export interface WheelStep {
	/** The canvas offset in screen pixels. Both zero while scaling. */
	dx: number
	dy: number
	/** The exponent for the scale: the multiplier equals `exp(zoom)`. */
	zoom: number
}

/*
 * The wheel can measure in more than pixels. An event with `deltaMode` 1 is easy
 * to fake on a bench, but how many pixels a "line" is worth to whoever really
 * sends such an event (Firefox with a mouse) nobody says. The numbers are taken
 * from the common place — that wheel normalisation which people have been copying
 * from each other since 2013.
 */
const LINE_PX = 40
const PAGE_PX = 800

/*
 * The limit on a scale step per event. A trackpad sends a pinch in small deltas,
 * in units, while a mouse sends a hundred per click: without the limit one click
 * of the wheel with Ctrl would take the canvas 2.7 times further away.
 */
const MAX_ZOOM_DELTA = 10

/*
 * The canvas answers against the delta: wheel down — content up. The sign is
 * changed by one function, and it also removes negative zero: `-0` does not equal
 * zero under strict comparison, so everyone who later compares numbers trips.
 */
const back = (v: number) => -v || 0

/**
 * What the wheel asks to do with the camera: pan or zoom.
 *
 * The parsing is apart from the handler, because the handler itself is three
 * lines, while it holds four rules, and all four are checked with numbers.
 */
export function wheelStep(e: WheelLike): WheelStep {
	const unit = e.deltaMode === 1 ? LINE_PX : e.deltaMode === 2 ? PAGE_PX : 1
	// The browser will not bring a non-number: `deltaY` in its IDL is a `double`,
	// and `new WheelEvent({ deltaY: NaN })` throws a TypeError — checked in
	// Chromium. But the function takes an ordinary object, and a non-number can
	// come from our own code: then the scale limit will not catch it — `min` and
	// `max` let NaN straight through, the camera keeps it forever, and the canvas
	// is gone until a reload. Catching it at the entrance is cheaper than hunting.
	const dx = Number.isFinite(e.deltaX) ? e.deltaX * unit : 0
	const dy = Number.isFinite(e.deltaY) ? e.deltaY * unit : 0

	// A trackpad sends a pinch as a wheel with Ctrl; Alt and Cmd are there too,
	// because people zoom with them in neighbouring applications and hands remember.
	if (e.ctrlKey || e.altKey || e.metaKey) {
		const step = Math.max(-MAX_ZOOM_DELTA, Math.min(MAX_ZOOM_DELTA, dy))
		return { dx: 0, dy: 0, zoom: back(step) / 100 }
	}

	// Shift+wheel is sideways scrolling. On macOS the system does it and a ready
	// `deltaX` arrives; on Windows and Linux nobody does, and `deltaY` arrives.
	// We look at what arrived, not at which system this is: guessing by the
	// browser string lies more often than a zero delta.
	if (e.shiftKey && dx === 0) return { dx: back(dy), dy: 0, zoom: 0 }

	return { dx: back(dx), dy: back(dy), zoom: 0 }
}
