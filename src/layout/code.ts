import type { Block, Rect } from '../types.ts'

/*
 * Раскладка блока кода: раскладывать нечего — узел один.
 *
 * Своя функция всё-таки нужна, и не ради трёх строк: это единственное место,
 * где у блока есть поля вокруг содержимого. Их рисует рамка, и без отступа
 * она прошла бы вплотную по буквам.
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
