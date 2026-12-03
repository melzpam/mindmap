import assert from 'node:assert/strict'
import { test } from 'node:test'
import { treePath } from '../src/layout/edges.ts'
import { layoutBoard } from '../src/layout/board.ts'
import { layoutGantt, parseDuration } from '../src/layout/gantt.ts'
import { assignFlowColumns, layoutLayered } from '../src/layout/layered.ts'
import { layoutSequence } from '../src/layout/sequence.ts'
import { layoutTable } from '../src/layout/table.ts'
import { layoutTidy } from '../src/layout/tidy.ts'
import { parseDoc } from '../src/md.ts'
import type { Block, LayoutOptions, Node } from '../src/types.ts'

/**
 * Раскладки — чистая арифметика, их можно считать без браузера. В обычной
 * работе размеры узлов приходят замером DOM, поэтому здесь они проставляются
 * руками: это единственное, что раскладка берёт извне.
 */

const OPTS: LayoutOptions = {
	gapX: 56,
	gapY: 20,
	laneGap: 64,
	nodeGap: 48,
	twoSided: false,
	vertical: false,
	lines: 'curvy',
}

function sized(b: Block, w = 100, h = 40): Block {
	for (const n of b.nodes) {
		n.w = w
		n.h = h
		n.aw = w
		n.ah = h
	}
	return b
}

const visible = (n: Node, out: Node[] = []): Node[] => {
	out.push(n)
	if (!n.collapsed) for (const c of n.children) visible(c, out)
	return out
}

const overlap = (a: Node, b: Node) =>
	a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

const mapBlock = (src: string) => sized(parseDoc(`# t\n\n${src}\n`).blocks[0]!)
const flowBlock = (body: string) => sized(parseDoc(`# t\n\n\`\`\`mermaid\n${body}\n\`\`\`\n`).blocks[0]!)

// ───────────────────────────── дерево ────────────────────────────────────────

const TREE = ['- a', '  - a1', '  - a2', '    - a21', '- b', '  - b1', '- c'].join('\n')

test('дерево: узлы не накладываются', () => {
	const b = mapBlock(TREE)
	layoutTidy(b, OPTS)
	const ns = visible(b.root!)
	for (let i = 0; i < ns.length; i++) {
		for (let j = i + 1; j < ns.length; j++) {
			assert.equal(overlap(ns[i]!, ns[j]!), false, `${ns[i]!.text} и ${ns[j]!.text} налезли друг на друга`)
		}
	}
})

test('дерево: высокий узел не налезает на соседа', () => {
	// Так выглядит многострочный узел рядом с обычным: он выше всех своих
	// детей вместе взятых, и раньше вылезал за отведённую полосу, потому что
	// центрировался по детям, прижатым к её верху.
	const b = mapBlock(['- a', '- b', '  - b1', '- c'].join('\n'))
	for (const n of b.nodes) if (n.text === 'b') n.h = n.ah = 240
	layoutTidy(b, OPTS)
	const ns = visible(b.root!)
	for (let i = 0; i < ns.length; i++) {
		for (let j = i + 1; j < ns.length; j++) {
			assert.equal(
				overlap(ns[i]!, ns[j]!),
				false,
				`${ns[i]!.text} и ${ns[j]!.text} налезли друг на друга`
			)
		}
	}
})

test('дерево: узел любой высоты остаётся в своей полосе', () => {
	// Перебор вместо примера: перекрытие ловится не на той высоте, которую
	// придумаешь, а на той, которую даст чужой шрифт.
	let seed = 7
	const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
	for (let round = 0; round < 60; round++) {
		const b = mapBlock(['- a', '  - a1', '  - a2', '    - a21', '- b', '  - b1', '- c', '  - c1', '    - c11'].join('\n'))
		for (const n of b.nodes) {
			n.h = n.ah = 28 + Math.round(rnd() * 200)
			n.w = n.aw = 60 + Math.round(rnd() * 120)
		}
		layoutTidy(b, { ...OPTS, twoSided: round % 2 === 1 })
		const ns = visible(b.root!)
		for (let i = 0; i < ns.length; i++) {
			for (let j = i + 1; j < ns.length; j++) {
				assert.equal(
					overlap(ns[i]!, ns[j]!),
					false,
					`круг ${round}: ${ns[i]!.text} (${ns[i]!.h}) и ${ns[j]!.text} (${ns[j]!.h}) налезли`
				)
			}
		}
	}
})

test('дерево: ребёнок правее родителя, зазор выдержан', () => {
	const b = mapBlock(TREE)
	layoutTidy(b, OPTS)
	for (const n of visible(b.root!)) {
		for (const c of n.children) {
			assert.ok(c.x >= n.x + n.w + OPTS.gapX - 0.5, `${c.text} стоит слишком близко к ${n.text}`)
		}
	}
})

test('дерево: родитель посередине между первым и последним ребёнком', () => {
	const b = mapBlock(TREE)
	layoutTidy(b, OPTS)
	const a = b.root!.children[0]!
	const mid = (a.children[0]!.y + a.children[a.children.length - 1]!.y + a.children[0]!.h) / 2
	assert.ok(Math.abs(a.y + a.h / 2 - mid) < 0.5, 'родитель не по центру детей')
})

test('дерево: вертикальное — это то же дерево с переставленными осями', () => {
	// Узлы квадратные намеренно: только тогда поворот даёт точное зеркало.
	// На прямоугольных шаг между уровнями и шаг между соседями опираются
	// на разные стороны узла, и габариты закономерно расходятся.
	const h = sized(mapBlock(TREE), 60, 60)
	const v = sized(mapBlock(TREE), 60, 60)
	const rh = layoutTidy(h, OPTS)
	const rv = layoutTidy(v, { ...OPTS, vertical: true })
	assert.ok(Math.abs(rh.w - rv.h) < 1, `ширина ${rh.w} против высоты ${rv.h}`)
	assert.ok(Math.abs(rh.h - rv.w) < 1, `высота ${rh.h} против ширины ${rv.w}`)
	for (const n of visible(v.root!)) {
		for (const c of n.children) {
			assert.ok(c.y > n.y, `${c.text} должен быть ниже ${n.text}`)
		}
	}
})

test('дерево: свёрнутая ветка не занимает места', () => {
	const b = mapBlock(TREE)
	const full = layoutTidy(b, OPTS)
	b.root!.children[0]!.collapsed = true
	const small = layoutTidy(b, OPTS)
	assert.ok(small.h < full.h, 'свёртка не уменьшила высоту')
})

test('дерево: двусторонняя раскладка разводит ветки по обе стороны', () => {
	const b = mapBlock(TREE)
	layoutTidy(b, { ...OPTS, twoSided: true })
	const sides = new Set(b.root!.children.map((c) => c.side))
	assert.deepEqual([...sides].sort(), [-1, 1])
})

// ───────────────────────────── рёбра ─────────────────────────────────────────

test('рёбра дерева: все четыре сочетания дают корректный путь', () => {
	const b = mapBlock('- a\n  - b')
	layoutTidy(b, OPTS)
	const [p, c] = [b.root!.children[0]!, b.root!.children[0]!.children[0]!]
	for (const n of [p, c]) {
		n.ax = n.x
		n.ay = n.y
	}
	for (const vertical of [false, true]) {
		for (const angular of [false, true]) {
			const d = treePath(p, c, vertical, angular)
			assert.match(d, /^M[-\d.]+,[-\d.]+/, `путь не начинается с M: ${d}`)
			assert.doesNotMatch(d, /NaN|Infinity/, `в пути мусор: ${d}`)
		}
	}
})

test('рёбра дерева: в «classic» ветка идёт серединой подчёркивания и ведёт его под подписью', () => {
	const b = mapBlock('- a\n  - b')
	layoutTidy(b, OPTS)
	const [p, c] = [b.root!.children[0]!, b.root!.children[0]!.children[0]!]
	for (const n of [p, c]) {
		n.ax = n.x
		n.ay = n.y
	}
	const r1 = (v: number) => (Math.round(v * 10) / 10).toString()
	const rule = { from: 2.5, to: 1.75 }
	const d = treePath(p, c, false, false, rule)

	// Хвост пути — подчёркивание: во всю ширину узла, по середине толщины.
	const mid = c.ay + c.ah - rule.to / 2
	assert.equal(d.slice(d.lastIndexOf('M')), `M${r1(c.ax)},${r1(mid)}H${r1(c.ax + c.aw)}`)

	// Кривая приходит туда же, а не на низ узла, и выходит из середины
	// подчёркивания родителя: иначе на стыке ступенька в полтолщины.
	const curve = d.slice(0, d.lastIndexOf('M'))
	const end = curve.match(/([-\d.]+),([-\d.]+)$/)!
	assert.equal(end[2], r1(mid), `ветка пришла не на подчёркивание: ${d}`)
	assert.equal(end[1], r1(c.side === 1 ? c.ax : c.ax + c.aw))
	assert.ok(curve.startsWith(`M${r1(p.ax + (p.side === 1 ? p.aw : 0))},${r1(p.ay + p.ah - rule.from / 2)}`), d)

	// Без толщин (темы «карточки» и «ветки») подчёркивания нет вовсе.
	const plain = treePath(p, c, false, false)
	assert.equal(plain.indexOf('M'), plain.lastIndexOf('M'), `лишнее подчёркивание: ${plain}`)
})

// ───────────────────────────── слои ──────────────────────────────────────────

test('схема: слой ребёнка больше слоя родителя', () => {
	const b = flowBlock(['flowchart TD', '  a --> b', '  b --> c', '  a --> c'].join('\n'))
	layoutLayered(b, OPTS)
	const by = new Map(b.nodes.filter((n) => !n.dummy).map((n) => [n.key, n.depth]))
	assert.ok(by.get('b')! > by.get('a')!)
	assert.ok(by.get('c')! > by.get('b')!)
})

test('схема: длинное ребро получает точки изгиба', () => {
	// a → c перепрыгивает слой, значит между ними встаёт пустышка.
	const b = flowBlock(['flowchart TD', '  a --> b', '  b --> c', '  a --> c'].join('\n'))
	layoutLayered(b, OPTS)
	const long = b.edges.find((e) => e.from.key === 'a' && e.to.key === 'c')!
	assert.ok(long.bend.length > 0, 'у длинного ребра нет изгиба')
})

test('схема: цикл не вешает раскладку', () => {
	const b = flowBlock(['flowchart TD', '  a --> b', '  b --> c', '  c --> a'].join('\n'))
	const r = layoutLayered(b, OPTS)
	assert.ok(Number.isFinite(r.w) && Number.isFinite(r.h))
	assert.equal(b.nodes.filter((n) => !n.dummy).length, 3)
})

test('схема: ручные позиции алгоритм не трогает', () => {
	const b = flowBlock(['flowchart TD', '  a --> b', '  %% pos a 11 22', '  %% pos b 33 44'].join('\n'))
	layoutLayered(b, OPTS)
	const a = b.nodes.find((n) => n.key === 'a')!
	assert.deepEqual([a.x, a.y], [11, 22])
})

const handy = (...extra: string[]) =>
	flowBlock(['flowchart TD', '  a --> b', '  %% pos a 0 0', '  %% pos b 0 200', ...extra].join('\n'))

test('схема: ручной маршрут становится маршрутом связи', () => {
	const b = handy('  %% bend a b 150 100')
	layoutLayered(b, OPTS)
	assert.deepEqual(b.edges[0]!.bend, [{ x: 150, y: 100 }])
})

test('схема: маршрут отдаётся копией, а не теми же точками', () => {
	// Вид прибавляет к `bend` смещение блока на каждом проходе. Отдай
	// раскладка те же объекты — смещение копилось бы в ручном маршруте,
	// и связь уезжала бы с каждой пересборкой.
	const b = handy('  %% bend a b 150 100')
	layoutLayered(b, OPTS)
	b.edges[0]!.bend[0]!.x += 1000
	layoutLayered(b, OPTS)
	assert.deepEqual(b.edges[0]!.bend, [{ x: 150, y: 100 }])
	assert.deepEqual(b.edges[0]!.hand, [{ x: 150, y: 100 }])
})

test('схема: точка изгиба входит в габарит блока', () => {
	// Иначе «вписать всё» обрежет собственный маршрут связи.
	const plain = handy()
	const bent = handy('  %% bend a b 400 100')
	const r0 = layoutLayered(plain, OPTS)
	const r1 = layoutLayered(bent, OPTS)
	assert.ok(r1.w > r0.w, `${r1.w} не больше ${r0.w}`)
	assert.ok(r1.x + r1.w >= 400, 'точка осталась за границей блока')
})

test('схема: на автоматической раскладке ручной маршрут молчит', () => {
	// Там маршрут прокладывает алгоритм — через пустышки на длинных рёбрах.
	const b = flowBlock(['flowchart TD', '  a --> b', '  %% bend a b 150 100'].join('\n'))
	layoutLayered(b, OPTS)
	assert.deepEqual(b.edges[0]!.bend, [])
})

test('схема: LR кладёт слои вбок, а не вниз', () => {
	const td = flowBlock(['flowchart TD', '  a --> b'].join('\n'))
	const lr = flowBlock(['flowchart LR', '  a --> b'].join('\n'))
	layoutLayered(td, OPTS)
	layoutLayered(lr, OPTS)
	const d = (bl: Block) => {
		const [x, y] = [bl.nodes[0]!, bl.nodes[1]!]
		return { dx: Math.abs(y.x - x.x), dy: Math.abs(y.y - x.y) }
	}
	assert.ok(d(td).dy > d(td).dx, 'TD должен расти вниз')
	assert.ok(d(lr).dx > d(lr).dy, 'LR должен расти вбок')
})

test('схема: стороны узла не путаются ни при каком направлении', () => {
	// Регрессия: при LR и RL ширина с высотой менялись местами дважды —
	// сначала ради расчёта в повёрнутых осях, потом ещё раз при повороте
	// результата. Узел оставался с перепутанными сторонами, из-за чего ручки
	// выделения вставали вокруг мнимого бокса, а связи упирались мимо краёв.
	for (const dir of ['TD', 'LR', 'BT', 'RL']) {
		const b = flowBlock([`flowchart ${dir}`, '  a[Раз] --> b[Два]'].join('\n'))
		// sized() выставил всем 100×40 — после раскладки должно остаться так же.
		layoutLayered(b, OPTS)
		for (const n of b.nodes.filter((x) => !x.dummy)) {
			assert.equal(n.w, 100, `${dir}: ширина узла поехала`)
			assert.equal(n.h, 40, `${dir}: высота узла поехала`)
		}
	}
})

// ───────────────────────────── доска ─────────────────────────────────────────

test('доска: каждая карточка лежит внутри своей ячейки', () => {
	const b = flowBlock(['kanban', '  Раз', '    k1[A]', '    k2[B]', '  Два', '    k3[C]'].join('\n'))
	layoutBoard(b)
	for (const n of b.nodes) {
		const cell = b.cells!.find((c) => c.lane === n.lane && c.col === n.col)!
		assert.ok(n.x >= cell.x - 0.5 && n.x + n.w <= cell.x + cell.w + 0.5, `${n.text} вылез по горизонтали`)
		assert.ok(n.y >= cell.y - 0.5 && n.y + n.h <= cell.y + cell.h + 0.5, `${n.text} вылез по вертикали`)
	}
})

test('доска: карточки в одной ячейке идут стопкой, не внахлёст', () => {
	const b = flowBlock(['kanban', '  Раз', '    k1[A]', '    k2[B]'].join('\n'))
	layoutBoard(b)
	const [a, c] = b.nodes
	assert.ok(c!.y >= a!.y + a!.h, 'карточки наложились')
})

test('дорожки: колонка из слоёв, строка из группы', () => {
	const b = flowBlock(
		['flowchart LR', '  subgraph Один', '    a[A]', '  end', '  subgraph Два', '    c[C]', '  end', '  a --> c'].join('\n')
	)
	assignFlowColumns(b)
	layoutBoard(b)
	const a = b.nodes.find((n) => n.key === 'a')!
	const c = b.nodes.find((n) => n.key === 'c')!
	assert.equal(a.lane, 0)
	assert.equal(c.lane, 1)
	assert.ok(c.col! > a.col!, 'шаг-потомок должен быть в колонке правее')
})

// ───────────────────────────── время ─────────────────────────────────────────

test('гант: позиция и ширина пропорциональны датам', () => {
	const b = flowBlock(
		['gantt', '  dateFormat YYYY-MM-DD', '  A :a1, 2026-01-01, 10d', '  B :b1, 2026-01-11, 20d'].join('\n')
	)
	layoutGantt(b)
	const [a, bb] = b.nodes
	assert.ok(bb!.x > a!.x, 'вторая задача должна быть правее')
	// Вдвое длиннее — вдвое шире, с точностью до округления.
	assert.ok(Math.abs(bb!.w / a!.w - 2) < 0.1, `ширины ${a!.w} и ${bb!.w} не в отношении 1:2`)
	assert.equal(typeof b.pxDay, 'number')
})

test('гант: длительности разбираются', () => {
	assert.equal(parseDuration('3d'), 3 * 86400000)
	assert.equal(parseDuration('2w'), 14 * 86400000)
	assert.equal(parseDuration('12h'), 12 * 3600000)
	assert.equal(parseDuration('ерунда'), null)
})

test('sequence: сообщения идут строками сверху вниз', () => {
	const b = flowBlock(['sequenceDiagram', '  A ->> B: раз', '  B ->> A: два', '  A ->> B: три'].join('\n'))
	const r = layoutSequence(b)
	assert.deepEqual(
		b.edges.map((e) => e.row),
		[0, 1, 2]
	)
	// Линии жизни тянутся от участников до низа диаграммы.
	const lines = b.deco.filter((d) => d.kind === 'vline')
	assert.equal(lines.length, 2)
	for (const l of lines) if (l.kind === 'vline') assert.ok(l.y2 <= r.h + 0.5)
})

test('sequence: сообщение самому себе помечается петлёй', () => {
	const b = flowBlock(['sequenceDiagram', '  A ->> A: сам себе'].join('\n'))
	layoutSequence(b)
	assert.equal(b.edges[0]!.selfLoop, true)
})

// ───────────────────────────── таблица ───────────────────────────────────────

const tableBlock = (md: string): Block => sized(parseDoc(md).blocks[0]!, 80, 20)

const TBL = ['# t', '', '| а | бб |', '|---|---|', '| 1 | 2 |', '| 3 | 4 |'].join('\n')

test('таблица: клетки стоят встык, по сетке', () => {
	const b = tableBlock(TBL)
	const r = layoutTable(b)
	const at = (lane: number, col: number) => b.nodes.find((n) => n.lane === lane && n.col === col)!
	// Колонки одной ширины: все клетки одинаковы по замеру.
	assert.equal(at(0, 1).x - at(0, 0).x, at(1, 1).x - at(1, 0).x)
	// Строки идут подряд, без зазора между ними.
	const h = at(1, 0).y - at(0, 0).y
	assert.equal(at(2, 0).y - at(1, 0).y, h)
	assert.equal(r.h, h * 3)
})

test('таблица: широкая клетка раздвигает свою колонку, а не все', () => {
	const b = tableBlock(TBL)
	const wide = b.nodes.find((n) => n.lane === 1 && n.col === 0)!
	wide.w = 300
	layoutTable(b)
	const left = b.nodes.filter((n) => n.col === 0)
	const right = b.nodes.filter((n) => n.col === 1)
	// Все клетки первой колонки на одной вертикали, второй — тоже.
	assert.equal(new Set(left.map((n) => n.x)).size, 1)
	assert.equal(new Set(right.map((n) => n.x)).size, 1)
	assert.ok(right[0]!.x > 300, `вторая колонка не отодвинулась: ${right[0]!.x}`)
})

test('таблица: шапка получает полосу, а границы — рамку', () => {
	const b = tableBlock(TBL)
	layoutTable(b)
	assert.equal(b.deco.filter((d) => d.kind === 'band').length, 1)
	assert.equal(b.deco.filter((d) => d.kind === 'frame').length, 1)
	// Линий на одну меньше, чем строк и колонок: по краям рамка.
	assert.equal(b.deco.filter((d) => d.kind === 'hline').length, 2)
	assert.equal(b.deco.filter((d) => d.kind === 'vline').length, 1)
})

test('таблица: пустая ничего не рисует', () => {
	const b = tableBlock(TBL)
	b.nodes = []
	assert.deepEqual(layoutTable(b), { x: 0, y: 0, w: 0, h: 0 })
})
