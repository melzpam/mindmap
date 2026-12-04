import { flowGeom, type EdgeGeom, type GeomBox } from './edges.ts'
import type { Link, Rect } from '../types.ts'

/*
 * Links between blocks: the pass that runs after all the others.
 *
 * Every block is laid out on its own and knows nothing of its neighbours — that
 * is the rule the whole layout stands on, and it is not touched here. A link is
 * not part of a block: it joins two objects that may lie in different blocks, in
 * blocks of different kinds, or be whole blocks themselves. So it is counted
 * last, when every block already has its `bounds`, and it works with rectangles
 * alone — it has no business knowing what is inside them.
 *
 * The line itself is drawn by the diagram's own geometry (`flowGeom`): a link
 * between two blocks and an edge inside one are one and the same line for the
 * eye, and giving them two different shapes would be inventing a difference that
 * is not there.
 */

/** The rectangle of a link's end: a node's own box, or a whole block's. */
export function endRect(end: Link['a']): Rect | null {
	if (!end) return null
	const n = end.node
	// A node's live box, not the one the layout settled on: while the canvas is
	// animating, the link must travel with what it is tied to.
	if (n) return { x: n.ax, y: n.ay, w: n.aw, h: n.ah }
	const b = end.block.bounds
	return b.w > 0 || b.h > 0 ? b : null
}

/**
 * A rectangle as the geometry sees it. The shape is always `rect`: the corners of
 * a diagram's box are square, and a node's own shape is already accounted for by
 * its own box — a link comes into the box, not into the figure's outline.
 */
const boxOf = (r: Rect): GeomBox => ({ ax: r.x, ay: r.y, aw: r.w, ah: r.h, shape: 'rect' })

/**
 * The line of a link, or null when either end leads nowhere.
 *
 * A link onto itself is not drawn: both ends on one box would give a loop around
 * an object that is already joined to itself by standing there.
 */
export function linkGeom(l: Link): EdgeGeom | null {
	const from = endRect(l.a)
	const to = endRect(l.b)
	if (!from || !to) return null
	if (from.x === to.x && from.y === to.y && from.w === to.w && from.h === to.h) return null
	// `lines: angular` is not asked here, and that is on purpose: a diagram's own
	// edges do not ask it either — it shapes a map's branches. A link and an edge
	// of a flow are one line for the eye, and two shapes for them would be a
	// difference invented rather than found.
	return flowGeom({ from: boxOf(from), to: boxOf(to), bend: l.hand ?? [] })
}
