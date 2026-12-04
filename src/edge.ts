/*
 * Edge scrolling while dragging.
 *
 * A node brought to the edge of the screen used to get stuck: it could be carried
 * no further until you let the gesture go and moved the canvas with the wheel.
 * Here is the rule by which it moves on its own while the pointer is held there.
 *
 * The numbers come from tldraw (`EdgeScrollManager`, `options.ts`); the analysis
 * is in docs/tldraw-canvas.md, section 2. A rare case where someone else's code
 * is worth reading: the frame-rate correction only comes to light from complaints
 * by people with a 120 Hz display, whose canvas ran away twice as fast.
 *
 * The zoom correction we do not carry over, and that is not an omission. Their
 * camera lives in world coordinates, and dividing by the zoom converts screen
 * pixels into those coordinates; on screen the speed ends up independent of the
 * zoom. Our `panBy` already takes screen pixels, so there is nothing to divide
 * by: our speed, like theirs, is constant on screen — 25 pixels per 60 Hz frame.
 */

import type { Rect } from './types.ts'

export const EDGE = {
	/** The band at the edge, screen pixels: inside it the canvas moves. */
	band: 8,
	/** The same band for a finger: it covers the edge itself, nothing to aim with. */
	touch: 12,
	/** Milliseconds at the edge before the first step: a stray visit must not jerk it. */
	delay: 200,
	/** Milliseconds of ramp-up after the delay: the speed grows, it does not switch on. */
	ramp: 200,
	/** Screen pixels per 60 Hz frame at full speed. */
	speed: 25,
	/** The frame the speed is normalised to. Their code rounds it to 16.7. */
	frame: 1000 / 60,
	/**
	 * We work off no more frames than this at once. A minimised tab gets no frames
	 * at all and comes back with `elapsed` in seconds: without the clamp the canvas
	 * would jump thousands of pixels in a single frame.
	 */
	jump: 4,
	/** The canvas side below which a pixel is "dearer". */
	small: 1000,
	/** How many times slower on a small canvas. */
	slow: 0.612,
}

/**
 * The pointer's closeness to the canvas edges — the same thing as the direction
 * the canvas will move in: `+1` along x means "content to the right", that is,
 * the pointer stands at the left edge. Zero if the edge is still far away; past
 * the edge, the same one and minus one, there is nowhere further to grow.
 *
 * Measured from the canvas, not from the window: the documents panel lives to the
 * left of the canvas, and the selection edge runs along its border, not the screen's.
 */
export function edgePull(at: { x: number; y: number }, rect: Rect, touch = false): { x: number; y: number } {
	const band = touch ? EDGE.touch : EDGE.band
	const near = (d: number) => Math.min(1, Math.max(0, (band - d) / band))
	return {
		x: near(at.x - rect.x) - near(rect.x + rect.w - at.x),
		y: near(at.y - rect.y) - near(rect.y + rect.h - at.y),
	}
}

/** Ramp-up: 0 — too early yet, 1 — full speed. `easeInCubic`, as in theirs. */
export function edgeRate(held: number): number {
	const t = Math.min(1, Math.max(0, (held - EDGE.delay) / EDGE.ramp))
	return t * t * t
}

/**
 * How many screen pixels to move the canvas this frame: exactly what then goes
 * into `panBy`.
 *
 * `held` — how long the pointer has been at the edge, `elapsed` — how long since
 * the previous frame. A small canvas moves slower: their condition is on "the
 * side", and we read that as the larger side — on a 1600 × 900 laptop the smaller
 * one is under a thousand as well, and that does not make it a phone.
 */
export function edgeStep(
	pull: { x: number; y: number },
	held: number,
	elapsed: number,
	rect: Rect
): { dx: number; dy: number } {
	const rate = edgeRate(held)
	if (!rate) return { dx: 0, dy: 0 }
	const frames = Math.min(EDGE.jump, Math.max(0, elapsed) / EDGE.frame)
	const size = Math.max(rect.w, rect.h) < EDGE.small ? EDGE.slow : 1
	const k = EDGE.speed * rate * frames * size
	return { dx: pull.x * k, dy: pull.y * k }
}
