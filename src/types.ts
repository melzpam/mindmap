/**
 * Общая модель для обоих видов схем.
 *
 * Mindmap — это граф, рёбра которого образуют дерево. Алгоритмическая схема —
 * произвольный орграф: со слияниями, циклами и рёбрами через уровень. Поэтому
 * модель одна, графовая, а различается только раскладка и форма узлов.
 */

export type NodeShape =
	| 'round' // прямоугольник со скруглением — обычный блок, узел mindmap
	| 'rect' // процесс
	| 'stadium' // начало / конец
	| 'diamond' // развилка
	| 'parallelogram' // ввод / вывод
	| 'circle' // точка соединения
	| 'hexagon' // подготовка

export type EdgeStyle = 'solid' | 'dashed' | 'thick'

export interface Node {
	id: string
	/**
	 * Устойчивый идентификатор: переживает повторный разбор файла.
	 * Для карты это путь по индексам детей (`b0/1/0`), для схемы — имя узла
	 * (`b1:check`). Нужен, чтобы при правке markdown узлы не пересоздавались,
	 * а доезжали на новое место: по нему переиспользуются элементы DOM
	 * и переносится состояние анимации.
	 */
	uid: string
	/**
	 * Имя узла в исходном файле (`A`, `check`). Генерируемый `id` уникален
	 * глобально и годится для DOM, но писать его обратно в .md нельзя:
	 * файл менял бы все имена при каждом сохранении, и диффы стали бы нечитаемы.
	 */
	key: string
	text: string
	shape: NodeShape
	/** Имя цвета из палитры либо произвольный #rrggbb. Пусто — цвет по форме. */
	color?: string
	/**
	 * Узел-галочка: в файле это `- [ ]` или `- [x]`, штатный синтаксис списка
	 * задач. undefined — обычный узел, галочки нет вовсе.
	 */
	checked?: boolean

	/** Только для деревьев: родитель и дети. У схем остаются пустыми. */
	parent: Node | null
	children: Node[]
	collapsed: boolean

	/** Глубина (дерево) или номер слоя (схема). */
	depth: number
	/** Сторона относительно корня — для двусторонней раскладки mindmap. */
	side: -1 | 1
	/** Номер ветки первого уровня: от него берётся цвет всего поддерева. */
	branch: number
	/** Узел-пустышка: ставится на длинное ребро, чтобы оно огибало слои. */
	dummy: boolean

	// --- цель: куда поставила раскладка, в мировых координатах ---
	x: number
	y: number
	w: number
	h: number
	/** Вертикальный размер поддерева вместе с промежутками (только дерево). */
	extent: number
	/** Позиция внутри слоя — рабочее поле слоёной раскладки. */
	order: number
	/** Позиция, заданная рукой. Если есть — раскладка узел не трогает. */
	mx?: number
	my?: number
	/** gantt: границы задачи во времени и её секция. */
	ganttStart?: number
	ganttEnd?: number
	ganttSection?: string
	/** gantt: отметки задачи — done, active, crit, milestone. */
	ganttTags?: string[]
	/** Доска: номер полосы (строки) и колонки. */
	lane?: number
	col?: number
	/** journey: оценка настроения 1–5, по ней строится кривая. */
	score?: number

	// --- то, что сейчас на экране; это читают рендер и построение рёбер ---
	ax: number
	ay: number
	aw: number
	ah: number
	/** 0 — узла ещё/уже нет, 1 — он полностью проявлен. */
	alive: number

	// --- откуда поехали: снимок на старте текущей анимации ---
	sx: number
	sy: number
	sw: number
	sh: number
	sAlive: number
}

export interface Edge {
	id: string
	uid: string
	from: Node
	to: Node
	label: string
	style: EdgeStyle
	arrow: boolean
	/** sequence: номер строки сообщения — определяет его высоту. */
	row?: number
	/** sequence: сообщение самому себе рисуется петлёй. */
	selfLoop?: boolean
	/** Промежуточные точки, которые расставила раскладка (узлы-пустышки). */
	bend: { x: number; y: number }[]
	/**
	 * Маршрут, выставленный руками. Своё поле, а не `bend`, по двум причинам:
	 * видно, какой из двух маршрутов сейчас в силе, и `bend` раскладка вправе
	 * перетирать каждый проход — а ручной маршрут живёт в файле и переживает
	 * перезагрузку. Координаты в той же системе, что `mx`/`my` у узлов.
	 */
	hand?: { x: number; y: number }[]
}

export type BlockKind = 'mindmap' | 'flow' | 'sequence' | 'gantt' | 'board' | 'table' | 'code'

/**
 * Украшения блока: то, что рисуется помимо узлов и связей, — линии жизни
 * у sequence, полосы секций и шкала времени у gantt. Примитивы намеренно
 * простые: раскладка их заполняет, вид просто рисует, ничего не зная
 * про конкретный тип диаграммы.
 */
export type Deco =
	| { kind: 'vline'; x: number; y1: number; y2: number; dashed?: boolean }
	| { kind: 'hline'; y: number; x1: number; x2: number; dashed?: boolean }
	| { kind: 'band'; x: number; y: number; w: number; h: number; tone?: 'odd' | 'even' }
	| { kind: 'frame'; x: number; y: number; w: number; h: number; label: string }
	| { kind: 'text'; x: number; y: number; text: string; anchor?: 'start' | 'middle' | 'end'; dim?: boolean }
	| { kind: 'path'; d: string; accent?: boolean }
	| { kind: 'dot'; x: number; y: number; r: number }
export type FlowDirection = 'TD' | 'LR' | 'BT' | 'RL'

/** Один блок документа — одна схема на холсте. */
export interface Block {
	kind: BlockKind
	title: string
	/** Корень дерева; у flow — null. */
	root: Node | null
	nodes: Node[]
	edges: Edge[]
	dir: FlowDirection
	/** Смещение блока на холсте: блоки идут сверху вниз, как в файле. */
	ox: number
	oy: number
	/** Границы блока после раскладки, уже со смещением. */
	bounds: Rect
	/** Карта пришла из блока mermaid, а не из списка, — так её и сохраняем. */
	syntax: 'list' | 'mermaid'
	/** Украшения, которые рисуются под узлами. */
	deco: Deco[]
	/** gantt: подпись диаграммы. */
	caption?: string
	/** Блок кода: язык из открывающей строки ограды, как в файле. */
	lang?: string
	/**
	 * Текст документа, который не стал ни узлом, ни схемой: абзацы, цитаты,
	 * таблицы, блоки кода не из mermaid. Раньше он просто не доезжал до холста,
	 * хотя в файле сохранялся. Здесь он привязан к блоку, рядом с которым
	 * написан, и показывается точкой у заголовка.
	 *
	 * В файл отсюда не пишется ничего: строки остаются там, где лежали,
	 * и попадают в запись общим обходом документа. Поэтому заметка не стоит
	 * нам ни одной новой записи в формате.
	 */
	note?: string
	/** Доска: заголовки полос и колонок. Пустой массив — измерения нет. */
	lanes?: string[]
	columns?: string[]
	/** Доска: что это за доска — от этого зависят мелочи отрисовки. */
	board?: 'swimlane' | 'kanban' | 'journey' | 'story'
	/** Доска: прямоугольники ячеек — по ним ищется цель перетаскивания. */
	cells?: Cell[]
	/** gantt: пикселей на сутки и начало шкалы — для перевода сдвига в даты. */
	pxDay?: number
	timeStart?: number
	/** gantt: смещение блока по горизонтали, учитывается при переводе в даты. */
	ganttX0?: number
	/** Схему разложили руками: позиции узлов берутся из файла, а не из алгоритма. */
	manual: boolean
	/** Исходные строки файла — чтобы переписать только свой кусок. */
	srcStart: number
	srcEnd: number
	/**
	 * Строка `## Заголовок` в исходнике; -1 — своего заголовка у блока нет
	 * (имя взято от документа или придумано по умолчанию).
	 */
	srcTitle: number
}

export interface Doc {
	title: string
	blocks: Block[]
	/** Исходный текст — то, что не является схемой, сохраняется как есть. */
	lines: string[]
	/**
	 * Что разбор не понял: негодное значение, неизвестный ключ, строка
	 * с нашей меткой, которая не разобралась. Раньше всё это пропадало
	 * молча — человек правил файл и не узнавал, что его правку не приняли.
	 */
	warnings: string[]
	/**
	 * Вид, заданный самим документом в начальном блоке `---`. Необязателен
	 * и перекрывает то, что помнит браузер: документ вправе сказать «меня
	 * смотреть деревом вниз», но не обязан.
	 */
	view: DocView
}

/** Что документ может сказать о том, как его смотреть. */
export interface DocView {
	skin?: 'dark' | 'light'
	theme?: 'card' | 'branch' | 'classic'
	/** Направление роста дерева: вбок или вниз. */
	grow?: 'h' | 'v'
	lines?: 'curvy' | 'angular'
}

export interface Cell {
	lane: number
	col: number
	x: number
	y: number
	w: number
	h: number
}

export interface Rect {
	x: number
	y: number
	w: number
	h: number
}

/** Прямоугольник без места: окошко миникарты, экран, размер меню. */
export interface Size {
	w: number
	h: number
}

export interface Camera {
	x: number
	y: number
	z: number
}

export interface LayoutOptions {
	/** Дерево: зазор между уровнями. */
	gapX: number
	/** Дерево: зазор между соседями. */
	gapY: number
	/** Схема: расстояние между слоями (вдоль направления потока). */
	laneGap: number
	/** Схема: расстояние между узлами внутри слоя. */
	nodeGap: number
	/** Двусторонний mindmap или только в одну сторону. */
	twoSided: boolean
	/** Дерево растёт вниз, а не вбок. */
	vertical: boolean
	/** Форма связей карты: кривые или ломаные. */
	lines: 'curvy' | 'angular'
}
