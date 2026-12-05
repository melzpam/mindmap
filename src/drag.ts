/*
 * Gesture decisions.
 *
 * There are sixteen kinds of drag in the application, and they live in `app.ts`:
 * the `pointermove` handler is a flat run of `if (drag.kind === …) return`, where
 * every branch moves a node, a bar, a bend point or the camera. Moving is a
 * matter of execution, and it stays there: without the DOM, the canvas and the
 * camera those branches mean nothing.
 *
 * The decisions inside them, though, need neither the DOM nor the camera. "Is
 * this a click or a drag", "which gesture does a press right here begin", "where
 * will a map node land", "which cell is under the point", "by how many days was
 * the bar moved" — these are rules that can be written in numbers and checked
 * with numbers. Here they are, one per function, as in `rail.ts` and `panel.ts`.
 *
 * Hence the border: nothing that knows about `view`, `doc` or a mouse event gets
 * in here. In come numbers and rectangles, out comes a decision.
 */

import { TOUCH_SLOP, type Pt } from './gesture.ts'
import type { BlockKind, Cell } from './types.ts'

/**
 * The press went past the threshold — so this is a drag, not a click.
 *
 * The sum of the deviations, not the distance: on a diagonal the threshold trips
 * a little earlier, and that is exactly right. A finger does not go in a straight
 * line, and on a diagonal the real distance builds up slower than it feels.
 */
export const past = (from: Pt, to: Pt, slop: number) =>
	Math.abs(to.x - from.x) + Math.abs(to.y - from.y) >= slop

/** The drag threshold for a mouse: it does not shake, and its click is exact. */
export const MOUSE_SLOP = 5

/**
 * The drag threshold on the canvas's small buttons: the "pluses" at a node's
 * edge, an edge's bend points, the grips of messages.
 *
 * More than twice the ordinary finger one — tldraw has 25 against 6, with a
 * comment in the code that on a phone people drag off the panel by accident. Ours
 * is the same reason, only sharper: on a map and on a sticky the "plus" does
 * nothing when dragged, an edge is drawn only in a diagram. A finger that slid
 * fifteen pixels on a "plus" lost the press entirely — no node appeared, and the
 * person pressed a second time.
 */
export const BUTTON_SLOP = 25

/**
 * Which threshold this press takes. A finger gets more than a mouse; a finger on
 * a small button more than a finger on the canvas. One number is enough for a
 * mouse: it does not slide off a button, and if it did — the person did move it.
 */
export const dragSlop = (touch: boolean, button = false) =>
	touch ? (button ? BUTTON_SLOP : TOUCH_SLOP) : MOUSE_SLOP

/** What a press on a node begins. `null` — nothing: such a node is not dragged. */
export type Grab = 'block' | 'card' | 'bar' | 'barResize' | 'reorder' | 'move' | null

export interface Grabbed {
	kind: BlockKind
	/** Lanes are a diagram, but the cards in them are laid out by a board. */
	swimlane?: boolean
	/** A map node has a parent: a root is not re-parented in the tree. */
	hasParent?: boolean
	/** Grabbed by the right edge of a Gantt bar — it is stretched, not carried. */
	atRightEdge?: boolean
}

/**
 * Which gesture begins depends on what the kind of block allows changing at all.
 * A sticky has a place on the canvas — it moves as a whole sheet. A board has
 * cells — a card changes its cell, not its coordinate. A Gantt chart has time — a
 * bar travels along it and stretches. A map has a tree — a node changes its
 * parent. A diagram has coordinates — a node goes where it was put.
 *
 * A map's root is the exception that names the rule: inside the tree it has
 * nothing to change — no parent to leave, no siblings to stand between — but it
 * is the one node that IS the whole map, and the map has a place on the canvas
 * like any other object. So a press on it moves the block, exactly as a press on
 * a sheet does; the two are the same gesture and share a name here.
 */
export function grabKind(g: Grabbed): Grab {
	if (g.kind === 'sticky') return 'block'
	if (g.kind === 'board' || g.swimlane) return 'card'
	if (g.kind === 'gantt') return g.atRightEdge ? 'barResize' : 'bar'
	if (g.kind === 'mindmap') return g.hasParent ? 'reorder' : 'block'
	if (g.kind === 'flow') return 'move'
	return null
}

/**
 * What a "plus" pressed on this side of a map's node means.
 *
 * A tree grows from the root outwards, so of a node's two points one faces the
 * parent and the other the children. Both of them used to make a child, and on the
 * side where the parent already is that promised a branch which could not appear
 * there: the layout puts a child on the far side whatever one presses. Now the
 * near point makes a node BETWEEN this one and the parent — the only thing it can
 * mean on that side, and an ordinary thing to want: a thought turns out to need
 * one more step above it.
 *
 * Which side faces the parent is told by the layout's `side`: 1 is the half of the
 * tree that grows to the right — downwards in a vertical tree — and -1 the half
 * that grows the other way. The root has no parent, so for it both points keep
 * meaning a child.
 */
export function treeModeBySide(
	side: string,
	node: { side: number; hasParent: boolean },
	vertical: boolean
): 'child' | 'before' {
	if (!node.hasParent) return 'child'
	const towards = vertical ? (node.side === 1 ? 't' : 'b') : node.side === 1 ? 'l' : 'r'
	return side === towards ? 'before' : 'child'
}

/**
 * Where a dragged map node will stand.
 *
 * The rule is taken from Whimsical: the upper and lower thirds of a node mean
 * "become the sibling before/after", the middle means "become a child". Above
 * the node the fraction is negative, below it greater than one, and both cases
 * fall into "before" and "after" by themselves. A root cannot have a sibling:
 * "before the root" would mean a second root, so above it any zone reads as
 * "a child".
 */
export type DropMode = 'child' | 'before' | 'after'

export function dropMode(target: { y: number; h: number; hasParent: boolean }, wy: number): DropMode {
	if (!target.hasParent) return 'child'
	const t = (wy - target.y) / Math.max(target.h, 1)
	return t < 0.3 ? 'before' : t > 0.7 ? 'after' : 'child'
}

/**
 * The board cell under a world point. Cells do not overlap, so the first one that
 * fits is the answer; past them all means "nowhere", and the card stays where it
 * was.
 */
export function cellAt(cells: Cell[], wx: number, wy: number): Cell | null {
	for (const c of cells) {
		if (wx >= c.x && wx <= c.x + c.w && wy >= c.y && wy <= c.y + c.h) return c
	}
	return null
}

/**
 * Which place in the cell a dropped card takes: as many as the neighbours whose
 * middle is above the point. Counted by middles, not by top edges, so that a card
 * lands where it is seen when dropped, not half a card higher.
 */
export const cardSlot = (peers: { y: number; h: number }[], wy: number) =>
	peers.filter((p) => p.y + p.h / 2 < wy).length

/** By how many days a Gantt bar moved: the gesture's step is a day, not a pixel. */
export const barDays = (x0: number, x: number, pxDay: number) => Math.round((x - x0) / (pxDay || 1))

/**
 * The bar's new end when stretched. A bar is never shorter than a day: a bar of
 * zero length is indistinguishable from a milestone, and a milestone is another
 * matter, not set with a mouse.
 */
export const barEnd = (start: number, end: number, days: number, day: number) =>
	Math.max(start + day, end + days * day)

/** A selection frame from two points: it can be dragged in any direction. */
export function marquee(a: Pt, b: Pt) {
	return {
		x: Math.min(a.x, b.x),
		y: Math.min(a.y, b.y),
		w: Math.abs(b.x - a.x),
		h: Math.abs(b.y - a.y),
	}
}
