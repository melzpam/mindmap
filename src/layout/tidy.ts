import type { Block, LayoutOptions, Node, Rect } from '../types.ts'

/**
 * Укладка дерева за два прохода, O(n).
 *
 * Это упрощённый Рейнгольд—Тилфорд: дети складываются вертикально встык,
 * родитель центрируется по первому и последнему ребёнку. Полный алгоритм Уокера
 * с объединением контуров пакует плотнее за счёт вклинивания соседних поддеревьев
 * друг в друга — для mind map это как раз вредно: ветки перестают читаться
 * как отдельные колонки.
 */

function kids(n: Node): Node[] {
	return n.collapsed ? [] : n.children
}

/** Проход 1: вертикальный размер каждого поддерева. */
function measure(n: Node, o: LayoutOptions): number {
	const cs = kids(n)
	if (cs.length === 0) {
		n.extent = n.h
		return n.extent
	}
	let total = 0
	for (const c of cs) total += measure(c, o) + o.gapY
	total -= o.gapY
	n.extent = Math.max(n.h, total)
	return n.extent
}

/** Проход 2: координаты. `edge` — левый край при dir=1, правый при dir=-1. */
function place(n: Node, edge: number, yTop: number, dir: 1 | -1, o: LayoutOptions) {
	n.side = dir
	n.x = dir === 1 ? edge : edge - n.w

	const cs = kids(n)
	if (cs.length === 0) {
		n.y = yTop + (n.extent - n.h) / 2
		return
	}

	const childEdge = dir === 1 ? n.x + n.w + o.gapX : n.x - o.gapX
	// Дети встают по центру отведённой полосы, а не прижимаются к её верху:
	// узел бывает выше всех своих детей вместе взятых, и тогда полоса шире
	// их столбика. Прижать детей к верху значило бы увести за край самого
	// родителя — он центруется по ним.
	const total = sumExtents(cs, o.gapY)
	let cy = yTop + (n.extent - total) / 2
	for (const c of cs) {
		place(c, childEdge, cy, dir, o)
		cy += c.extent + o.gapY
	}

	const first = cs[0]!
	const last = cs[cs.length - 1]!
	// Середина между первым и последним ребёнком — это не середина их столбика:
	// у крайних детей бывают поддеревья разной высоты. Поэтому результат ещё
	// и зажимается в полосу: за её краями стоят соседи, и там узлу не место.
	const want = (first.y + first.h / 2 + (last.y + last.h / 2)) / 2 - n.h / 2
	n.y = Math.min(Math.max(want, yTop), yTop + n.extent - n.h)
}

function sumExtents(ns: Node[], gapY: number): number {
	if (ns.length === 0) return 0
	let t = 0
	for (const n of ns) t += n.extent + gapY
	return t - gapY
}

/**
 * Вертикальное дерево считается тем же алгоритмом, что и горизонтальное:
 * у узлов меняются местами ширина с высотой, дерево раскладывается как
 * обычно, а в конце координаты транспонируются. Писать второй проход
 * зеркально значило бы держать две копии одной логики.
 */
function transpose(root: Node) {
	const visit = (n: Node) => {
		;[n.x, n.y] = [n.y, n.x]
		;[n.w, n.h] = [n.h, n.w]
		for (const c of n.children) visit(c)
	}
	visit(root)
}

function swapSizes(root: Node) {
	const visit = (n: Node) => {
		;[n.w, n.h] = [n.h, n.w]
		for (const c of n.children) visit(c)
	}
	visit(root)
}

export function layoutTidy(block: Block, o: LayoutOptions): Rect {
	const root = block.root!
	if (o.vertical) swapSizes(root)

	// Ветка первого уровня задаёт цвет всему своему поддереву — так карта
	// читается по крупным кускам, а не по оттенкам глубины.
	root.branch = -1
	root.children.forEach((c, i) => {
		const paint = (n: Node, b: number) => {
			n.branch = b
			for (const k of n.children) paint(k, b)
		}
		paint(c, i)
	})

	if (!o.twoSided) {
		measure(root, o)
		place(root, 0, 0, 1, o)
	} else {
		const cs = kids(root)
		for (const c of cs) measure(c, o)

		// Первая половина вправо, вторая влево — порядок чтения сохраняется.
		const cut = Math.ceil(cs.length / 2)
		const right = cs.slice(0, cut)
		const left = cs.slice(cut)

		root.side = 1
		root.x = -root.w / 2
		root.y = -root.h / 2
		root.extent = Math.max(root.h, sumExtents(right, o.gapY), sumExtents(left, o.gapY))

		let cy = -sumExtents(right, o.gapY) / 2
		for (const c of right) {
			place(c, root.x + root.w + o.gapX, cy, 1, o)
			cy += c.extent + o.gapY
		}
		cy = -sumExtents(left, o.gapY) / 2
		for (const c of left) {
			place(c, root.x - o.gapX, cy, -1, o)
			cy += c.extent + o.gapY
		}
	}

	if (o.vertical) transpose(root)

	let minX = Infinity
	let minY = Infinity
	let maxX = -Infinity
	let maxY = -Infinity
	const visit = (n: Node) => {
		minX = Math.min(minX, n.x)
		minY = Math.min(minY, n.y)
		maxX = Math.max(maxX, n.x + n.w)
		maxY = Math.max(maxY, n.y + n.h)
		for (const c of kids(n)) visit(c)
	}
	visit(root)
	return { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
}
