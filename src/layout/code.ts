import type { Block, Rect } from '../types.ts'

/*
 * Laying out a code block: there is nothing to lay out — there is one node.
 *
 * A function of its own is still needed, and not for the sake of three lines:
 * this is the only place where a block has margins around its content. The frame
 * draws them, and without the inset it would run right along the letters.
 */

const PAD = 14

export function layoutCode(block: Block): Rect {
	const n = block.nodes[0]
	if (!n) return { x: 0, y: 0, w: 0, h: 0 }
	n.x = PAD
	n.y = PAD
	const w = n.w + PAD * 2
	const h = n.h + PAD * 2
	block.deco = [{ kind: 'frame', x: 0, y: 0, w, h, label: '' }]
	return { x: 0, y: 0, w, h }
}
