import { flowGeom, type EdgeGeom, type GeomBox } from './edges.ts'
import type { Link, Node, Rect } from '../types.ts'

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

/**
 * What stands for a node on the screen while the branch above it is folded.
 *
 * A fold hides what is under it and moves nothing: the nodes of a folded branch
 * keep the boxes the layout last gave them, in a place where nothing is drawn any
 * more. A link into such a place points at a patch of empty canvas — and the
 * wider the branch had spread, the further off the mark.
 *
 * What the fold leaves in their stead is a node of its own: the one drawn with
 * the count of what it holds. So a link to anything inside a fold goes to that
 * node, and unfolding gives the link its own end back — the row in the file never
 * changed, only the box it is counted by.
 *
 * The walk goes up to the root rather than stopping at the first fold: a fold
 * inside a fold is hidden itself, and the end belongs to the outermost one.
 */
function shownBy(n: Node): Node {
	let out = n
	for (let p = n.parent; p; p = p.parent) if (p.collapsed) out = p
	return out
}

/** The rectangle of a link's end: a node's own box, or a whole block's. */
export function endRect(end: Link['a']): Rect | null {
	if (!end) return null
	const n = end.node ? shownBy(end.node) : null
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
 * The box of an end, ready for the geometry. The connector asks for it before
 * there is a link to ask about: while the second end is still being aimed at, the
 * hint line is drawn from this box to the cursor.
 */
export function endBox(end: Link['a']): GeomBox | null {
	const r = endRect(end)
	return r && boxOf(r)
}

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
	return flowGeom(
		{ from: boxOf(from), to: boxOf(to), bend: l.hand ?? [], label: l.label },
		fanPort(l, from, to)
	)
}

/** The step the lines of one bunch are spread by, where the boxes allow it. */
const FAN_STEP = 18

/**
 * Where on the face a link of a bunch comes out and in.
 *
 * Two links between one pair leave the same side at the same point: drawn as they
 * are counted, they lie on top of each other and read as one line with two names
 * on it. So a bunch is spread along the face it leaves, symmetrically about the
 * middle — and symmetrically about the same middle at the other end, or the lines
 * would cross each other on the way.
 *
 * The step is cut to the smaller of the two boxes: on a card of forty pixels the
 * full step would take the line off the face and leave it hanging beside it. A
 * route laid by hand is not spread at all — there the person said where the line
 * goes, and a port of ours would move what they laid.
 */
function fanPort(l: Link, from: Rect, to: Rect): [number, number] | undefined {
	if (!l.fan || l.fan.n < 2 || l.hand?.length) return undefined
	const room = Math.min(from.w, from.h, to.w, to.h)
	const step = Math.max(6, Math.min(FAN_STEP, (room - 16) / l.fan.n))
	const off = (l.fan.i - (l.fan.n - 1) / 2) * step
	return [off, off]
}
