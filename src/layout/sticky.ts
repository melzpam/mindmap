import type { Block, Rect } from '../types.ts'

/*
 * Laying out a sticky: nothing to lay out — one node, and it is the whole block.
 *
 * The margins around the text here, unlike in a code block, are drawn not by the
 * layout but by the styles: on a sticky the paper itself replaces the frame, and
 * the inset is part of it rather than a gap to someone else's frame. So the
 * measurement already returned the size with the margins, and nothing is added.
 *
 * The width is set by the file (`w=`), not by the text: an empty sticky has a size
 * too, and it is put down before words appear in it. The width is put into the DOM
 * by `view`; here it is already accounted for by the measurement.
 */
/**
 * The ceiling on a sticky's height.
 *
 * Text that does not fit the box on the smallest step of the scale pushes the
 * sheet itself apart: the width never changes, only the height grows, and it grows
 * in line steps — because the text's height is the margins plus a whole number of
 * lines, not because somebody rounds it (docs/sticky-whimsical.md, section 4).
 *
 * The ceiling stays, but its role is different: not "crop on screen" but "grow no
 * further". Four of the former limits — a sheet four screens tall is no longer a
 * sticky but a canvas, and it has no reason to grow further. What does not fit
 * even that is shown whole in a popup window — the same one a block's notes are
 * shown in.
 *
 * There is deliberately no scrolling inside the sheet: the canvas itself scrolls
 * and zooms with the wheel, and nested scrolling on it is a trap.
 */
export const STICKY_MAX_H = 1600

/**
 * The ceiling of a sticky with an embedded document is the former 400, and that is
 * no slip. An embedded document is not the sticky's text but its preview: it lives
 * in its own file, opens on a press and is sometimes a hundred lines long. It has
 * no reason to grow to a canvas — one such sheet would cover the whole board, and
 * it is not read on the canvas anyway.
 */
export const STICKY_EMBED_MAX_H = 400

/**
 * A picture's ceiling. A sheet is cut down because text that does not fit goes
 * on growing without end; a picture has a size of its own and stops at it. So
 * this is not a limit on the picture but on the canvas: four screens of one
 * object is no longer a canvas, it is a wall.
 */
export const STICKY_PICTURE_MAX_H = STICKY_MAX_H * 2

/**
 * The gap between stickies. The number is theirs: `kpt = 24`, declared next to
 * the size of a new sticky (docs/sticky-whimsical.md, section 9). A sticky's copy
 * is moved aside by the same amount — so the original shows from under it.
 */
export const STICKY_GAP = 24

/**
 * How many times a candidate for a neighbour's place is shifted before it stands
 * wherever it got to. The number is theirs: up to forty-five attempts
 * (docs/sticky-whimsical.md, section 9). The step is the same gap, so the search
 * goes 45 × 24 = 1080 pixels away, four and a half stickies. Further there is
 * nothing to look for: that is not "nearby".
 */
export const STICKY_TRIES = 45

/** The side of a sticky the "plus" was pressed on. */
export type StickySide = 't' | 'r' | 'b' | 'l'

/** A sticky's corners: it is dragged by them to change its size. */
export type StickyCorner = 'tl' | 'tr' | 'br' | 'bl'

/**
 * What a sticky is dragged by: a corner moves both sides at once, an edge only one.
 *
 * The edges here carry the same letters as `StickySide`, and that is no
 * coincidence: it is one and the same side, it simply has two jobs — the "plus"
 * lays a neighbour down, the drag changes the size. What tells them apart is
 * where you press, not the name.
 */
export type StickyGrip = StickyCorner | StickySide

export interface SizeLimits {
	wMin: number
	wMax: number
	hMin: number
	hMax: number
}

/**
 * A sticky's new box when its grip is led to the point `to`.
 *
 * The rule is taken wholly from measurements (docs/sticky-whimsical.md, section
 * 8), and it has three parts. First: **the opposite edge stays put** — what is
 * dragged is not the box but one of its grips, and what faces it stays where it
 * was. Second: **the proportions are free** — a sticky is square only by default,
 * and a corner led by `+100, +40` gives exactly 340 × 280, not a fitted square.
 * Third: **the limits clamp the side, not the point** — a grip led past the
 * opposite edge leaves the box on the floor of 48 × 48, and the fixed edge does
 * not budge; the same above, at the ceiling.
 *
 * A corner changes both sides, an edge only one: with `r` and `l` the height
 * stays as it was, with `t` and `b` the width. The axis the grip does not touch
 * is not merely "unchanged": it is not computed at all, otherwise a stray sideways
 * move of the mouse would nudge it too.
 *
 * The sides are rounded to whole numbers, and the moving edge is counted from the
 * fixed one: otherwise a fraction from the zoom would shift the very edge the
 * person did not touch, and "the opposite edge stays" would hold for one pixel.
 */
export function sizeByGrip(
	from: Rect,
	grip: StickyGrip,
	to: { x: number; y: number },
	lim: SizeLimits
): Rect {
	const right = grip === 'tr' || grip === 'br' || grip === 'r'
	const left = grip === 'tl' || grip === 'bl' || grip === 'l'
	const bottom = grip === 'bl' || grip === 'br' || grip === 'b'
	const top = grip === 'tl' || grip === 'tr' || grip === 't'
	const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(n)))
	const w = right
		? clamp(to.x - from.x, lim.wMin, lim.wMax)
		: left
			? clamp(from.x + from.w - to.x, lim.wMin, lim.wMax)
			: from.w
	const h = bottom
		? clamp(to.y - from.y, lim.hMin, lim.hMax)
		: top
			? clamp(from.y + from.h - to.y, lim.hMin, lim.hMax)
			: from.h
	return {
		x: left ? from.x + from.w - w : from.x,
		y: top ? from.y + from.h - h : from.y,
		w,
		h,
	}
}

/**
 * A sticky's type size scale: the size and the leading for it. The `size=` values
 * in the marker are taken from it, and the automatic pick goes down it until the
 * text fits the box.
 *
 * The leading is `4/3` of the size rounded to a multiple of four, except on the
 * smallest step: at 13 pixels one and a half intervals already fall a paragraph
 * apart into lines, and 16 reads denser.
 *
 * The scale itself is not invented: it is the common type size scale of
 * Whimsical's board, taken from their code (docs/sticky-whimsical.md, section 4).
 * Taking it whole makes sense because its steps are chosen so that neighbours
 * differ noticeably but not twofold.
 */
export const STICKY_SIZES = [
	{ fs: 13, lh: 16 },
	{ fs: 15, lh: 20 },
	{ fs: 18, lh: 24 },
	{ fs: 21, lh: 28 },
	{ fs: 27, lh: 36 },
	{ fs: 36, lh: 48 },
] as const

/** The size by a step's name; `undefined` — there is no such step in the scale. */
export const stickySize = (fs: number) => STICKY_SIZES.find((s) => s.fs === fs)

/**
 * A neighbouring step of the scale: `d` — by how many steps, with a sign.
 *
 * The size arrives from the screen, and there it could have been set by the
 * automatic pick, which the scale does not rule — it chooses from its own five
 * steps. So first the nearest step is looked for: "one larger" counts from it,
 * and the step always stays on the scale rather than beside it.
 *
 * Past the scale's edges the edge remains. The panel has no grey button (why — in
 * the header of `rail.ts`), and "larger" on the top step simply changes nothing:
 * that is more honest than a button that demands an explanation.
 */
export function stepSize(cur: number, d: number): number {
	let i = 0
	for (let j = 1; j < STICKY_SIZES.length; j++) {
		if (Math.abs(STICKY_SIZES[j]!.fs - cur) < Math.abs(STICKY_SIZES[i]!.fs - cur)) i = j
	}
	return STICKY_SIZES[Math.min(STICKY_SIZES.length - 1, Math.max(0, i + d))]!.fs
}

/**
 * Tight: the rectangles intersect or stand closer than the gap.
 *
 * Their code only says "does not put one on top of another", and that is not
 * enough: a sheet standing edge to edge with another looks like a mistake rather
 * than like adjacency. The choice is ours, and it also keeps the row even —
 * checked with numbers in the tests: a third sheet blocked by the first two
 * stands exactly one gap past the last, not flush against it.
 *
 * Exactly a gap is no longer tight: otherwise the place measured out by the rule
 * itself would be rejected by that same rule.
 */
const tight = (a: Rect, b: Rect, gap: number) =>
	a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap

/**
 * A place for a neighbouring sticky: the same axis, a `STICKY_GAP` gap, and if it
 * is taken — further by a step of the same gap until it is free (section 9).
 * Taken means "closer than a gap" as well, see `tight`.
 *
 * The step is a gap, not a sticky's width, and that is a choice: what has to be
 * found is the nearest free place, not the nearest free cell. The gap equals the
 * grid's coarse step, so the candidate does not come off the grid.
 *
 * There are two sizes here, and they really are different. `from` is what is seen
 * on the sticky being created from: the inset is counted from its edge, and the
 * text could have stretched it. `size` is the future sticky's size: it takes room
 * itself, and upwards it is put its own height away, so exactly a gap stays below.
 *
 * If all forty-five are taken, the last place checked is returned. Refusing to
 * create the sticky would be worse: the press would be left without an answer,
 * while moving two sheets apart is one drag's work.
 */
export function stickySpot(
	from: Rect,
	size: { w: number; h: number },
	side: StickySide,
	taken: Rect[]
): { x: number; y: number } {
	const dx = side === 'r' ? STICKY_GAP : side === 'l' ? -STICKY_GAP : 0
	const dy = side === 'b' ? STICKY_GAP : side === 't' ? -STICKY_GAP : 0
	// The first candidate stands flush one gap away and is aligned on the axis:
	// sideways — by the top edge, up and down — by the left one.
	const x0 =
		side === 'r'
			? from.x + from.w + STICKY_GAP
			: side === 'l'
				? from.x - STICKY_GAP - size.w
				: from.x
	const y0 =
		side === 'b'
			? from.y + from.h + STICKY_GAP
			: side === 't'
				? from.y - STICKY_GAP - size.h
				: from.y
	let spot = { x: x0, y: y0 }
	for (let i = 0; i < STICKY_TRIES; i++) {
		spot = { x: x0 + dx * i, y: y0 + dy * i }
		if (!taken.some((o) => tight({ ...spot, w: size.w, h: size.h }, o, STICKY_GAP))) break
	}
	return spot
}

export function layoutSticky(block: Block): Rect {
	const n = block.nodes[0]
	if (!n) return { x: 0, y: 0, w: 0, h: 0 }
	n.x = 0
	n.y = 0
	n.h = Math.min(n.h, block.picture ? STICKY_PICTURE_MAX_H : block.embed ? STICKY_EMBED_MAX_H : STICKY_MAX_H)
	block.deco = []
	return { x: 0, y: 0, w: n.w, h: n.h }
}
