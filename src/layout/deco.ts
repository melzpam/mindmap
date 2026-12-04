/*
 * A block's decorations on the canvas.
 *
 * The layout of every diagram type computes its decorations in its own
 * coordinates, from zero — that is simpler and that way they are checked
 * separately. On the canvas the blocks stand one under another, so before drawing
 * the whole decoration is shifted to the block's place. Only that shift is here:
 * the single place where all the kinds of decoration are listed together with
 * which numbers mean a point in each of them.
 *
 * A file of its own — because until now one path (journey's mood curve) was
 * shifted not like the rest but by a transform while drawing: two mechanisms for
 * one thing, and neither of them checked with numbers. Now the mechanism is one.
 */

import type { Deco } from '../types.ts'

/** Shifts a block's decorations to its place on the canvas. Edits them in place. */
export function shiftDeco(deco: Deco[], dx: number, dy: number) {
	for (const d of deco) {
		if (d.kind === 'vline') {
			d.x += dx
			d.y1 += dy
			d.y2 += dy
		} else if (d.kind === 'hline') {
			d.y += dy
			d.x1 += dx
			d.x2 += dx
		} else if (d.kind === 'path') {
			// The path is given by points rather than a ready `d` string, exactly for this.
			for (const p of d.pts) {
				p.x += dx
				p.y += dy
			}
		} else {
			// A band, a frame, a caption and a point: all of them have their top left
			// corner or the point itself in `x`/`y`, and sizes do not depend on the shift.
			d.x += dx
			d.y += dy
		}
	}
}
