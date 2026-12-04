import { STICKY_SIZES } from './sticky.ts'

/*
 * Picking a sticky's type size automatically.
 *
 * The rule is taken from Whimsical's board and written in numbers in
 * docs/sticky-whimsical.md, section 4: the width never changes, the type size
 * goes down the scale until the wrapped text fits the box, and on the smallest
 * step the scale ends — past that the box itself grows.
 *
 * Nobody computes the wrapping here: only the browser knows how many lines the
 * text will take. So the measurer arrives as a parameter, and the module stays
 * pure arithmetic — checkable with numbers and DOM-free, like `gesture.ts`.
 */

export type Size = (typeof STICKY_SIZES)[number]

/**
 * The ceiling of automatic picking. The board's scale goes higher (36, 60, 90),
 * but a sticky starts at 27 — that is a measurement, not taste: their new sticky
 * is set in `l1`, and goes down from there. Larger — only by hand, with `size=`.
 */
export const FIT_TOP = 27

/** The automatic steps from the top down: 27 · 21 · 18 · 15 · 13. */
export const FIT_STEPS: readonly Size[] = [...STICKY_SIZES].filter((s) => s.fs <= FIT_TOP).reverse()

/** The scale's floor: the size goes no lower, past it the box grows. */
export const FIT_FLOOR = FIT_STEPS[FIT_STEPS.length - 1]!

/**
 * The largest step at which the text fits a box of height `box`.
 *
 * The search goes from the top down rather than by bisection: there are five
 * steps, and the first one that fits ends the search — a short text needs one
 * measurement, whereas bisection would always cost three. The floor is not
 * measured at all: if no step above it fitted, it is returned, and a measurement
 * would change nothing.
 *
 * @param box the box's height in pixels, margins included
 * @param heightAt the text's height at this step — that very measurement
 */
export function fitSize(box: number, heightAt: (size: Size) => number): Size {
	for (let i = 0; i < FIT_STEPS.length - 1; i++) {
		const s = FIT_STEPS[i]!
		if (heightAt(s) <= box) return s
	}
	return FIT_FLOOR
}
