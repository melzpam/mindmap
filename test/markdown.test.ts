import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { findAnchor, parseDoc, serializeBlock, serializeDoc, setBlockTitle, slug } from '../src/md.ts'
import type { Block, Node } from '../src/types.ts'

/**
 * Главное свойство формата: разбор и запись обратны друг другу.
 *
 * Проверять выход против выхода мало: кусок, который разбор вообще не узнал,
 * сохраняется как есть и круг всё равно сходится. Поэтому почти каждый тест
 * сначала сверяет РАЗОБРАННОЕ с исходником, и только потом круг.
 */

const norm = (t: string) => t.trim().replace(/[ \t]+$/gm, '')

/** Текст → документ → текст → документ: второй текст должен совпасть с первым. */
function roundTrip(src: string): string {
	const once = serializeDoc(parseDoc(src))
	const twice = serializeDoc(parseDoc(once))
	assert.equal(norm(twice), norm(once), 'повторная запись разошлась с первой')
	return once
}

const kidsOf = (b: Block): Node[] => b.root!.children

/**
 * Что пишет сама запись — то есть что получит файл после правки блока.
 *
 * Нетронутый блок в файл не переписывают: он возвращается своими строками,
 * и `roundTrip` показывает именно их. Поэтому правила записи проверяются
 * здесь, у `serializeBlock`, а не через круг.
 */
const written = (src: string) => serializeBlock(parseDoc(src).blocks[0]!).join('\n')

test('круг: демо-документ возвращается дословно', () => {
	// Главное обещание: открыть файл и сохранить — не потерять ни символа.
	// В демо-документе собрано всё, чего запись не умеет: `after a1` у задач
	// gantt, выравнивание столбцов, цепочки `a --> b --> c`, идентификатор
	// корня mermaid-карты. Пока блоки не правили, их никто и не переписывает.
	const md = readFileSync(new URL('../src/example.md', import.meta.url), 'utf8')
	assert.equal(serializeDoc(parseDoc(md)), md)
})

// ───────────────────────────── карта ─────────────────────────────────────────

test('карта: вложенность задаёт дерево', () => {
	const d = parseDoc(['# t', '', '- a', '  - b', '    - c', '- d'].join('\n'))
	const k = kidsOf(d.blocks[0]!)
	assert.deepEqual(
		k.map((n) => n.text),
		['a', 'd']
	)
	assert.equal(k[0]!.children[0]!.text, 'b')
	assert.equal(k[0]!.children[0]!.children[0]!.text, 'c')
	assert.equal(k[1]!.children.length, 0)
})

test('карта: отступ любой ширины, лишь бы рос', () => {
	for (const pad of ['  ', '   ', '    ', '\t']) {
		const d = parseDoc(`# t\n\n- a\n${pad}- b\n`)
		assert.equal(kidsOf(d.blocks[0]!)[0]!.children[0]!.text, 'b', `отступ ${JSON.stringify(pad)}`)
	}
})

test('карта: многострочный узел собирается из строк-продолжений', () => {
	// Регрессия: сканер документа обрывал блок на первой строке без маркера,
	// и остаток списка молча уходил в обычный текст.
	const src = ['# t', '', '- Узел', '  вторая', '  третья', '- Второй'].join('\n')
	const k = kidsOf(parseDoc(src).blocks[0]!)
	assert.equal(k.length, 2)
	assert.equal(k[0]!.text, 'Узел\nвторая\nтретья')
	assert.equal(k[1]!.text, 'Второй')
	assert.equal(norm(roundTrip(src)).includes('  вторая'), true)
})

test('карта: галочки читаются и пишутся', () => {
	const src = ['# t', '', '- [ ] Открыт', '- [x] Закрыт', '- Обычный'].join('\n')
	const k = kidsOf(parseDoc(src).blocks[0]!)
	assert.deepEqual(
		k.map((n) => n.checked),
		[false, true, undefined]
	)
	assert.deepEqual(
		k.map((n) => n.text),
		['Открыт', 'Закрыт', 'Обычный']
	)
	const out = roundTrip(src)
	assert.match(out, /- \[ \] Открыт/)
	assert.match(out, /- \[x\] Закрыт/)
	assert.match(out, /^- Обычный$/m)
})

test('карта: ребёнок и строка-продолжение различаются', () => {
	// Строка с маркером — ребёнок, без маркера — продолжение текста.
	const d = parseDoc(['# t', '', '- a', '  - ребёнок', '- b', '  продолжение'].join('\n'))
	const k = kidsOf(d.blocks[0]!)
	assert.equal(k[0]!.children.length, 1)
	assert.equal(k[1]!.children.length, 0)
	assert.equal(k[1]!.text, 'b\nпродолжение')
})

// ───────────────────────────── flowchart ─────────────────────────────────────

const flow = (body: string) => `# t\n\n\`\`\`mermaid\n${body}\n\`\`\`\n`

test('схема: формы узлов', () => {
	const src = flow(
		['flowchart TD', '  a[рект] --> b{ромб}', '  b --> c([стадион])', '  c --> d[/ввод/]', '  d --> e((круг))', '  e --> f{{шестиугольник}}'].join('\n')
	)
	const b = parseDoc(src).blocks[0]!
	assert.deepEqual(
		b.nodes.map((n) => n.shape),
		['rect', 'diamond', 'stadium', 'parallelogram', 'circle', 'hexagon']
	)
	roundTrip(src)
})

test('схема: подписи связей в обеих формах', () => {
	const b = parseDoc(flow(['flowchart TD', '  a -->|да| b', '  a -- нет --> c'].join('\n'))).blocks[0]!
	assert.deepEqual(
		b.edges.map((e) => e.label),
		['да', 'нет']
	)
})

test('схема: пунктирное ребро с подписью не теряется', () => {
	// Регрессия: форма `-. текст .->` не ловилась ни одним шаблоном,
	// и ребро пропадало целиком.
	const src = flow(['flowchart TD', '  a --> b', '  b -.откат.-> a'].join('\n'))
	const b = parseDoc(src).blocks[0]!
	assert.equal(b.edges.length, 2)
	assert.equal(b.edges[1]!.style, 'dashed')
	assert.equal(b.edges[1]!.label, 'откат')
	assert.match(roundTrip(src), /откат/)
})

test('схема: имена узлов переживают сохранение', () => {
	// Регрессия: имена перегенерировались, и диффы становились нечитаемы.
	const out = roundTrip(flow(['flowchart TD', '  start([Начало]) --> check{Готово?}'].join('\n')))
	assert.match(out, /\bstart\(\[Начало\]\)/)
	assert.match(out, /\bcheck\{Готово\?\}/)
})

test('схема: цвет пишется директивой style и читается обратно', () => {
	const src = flow(['flowchart TD', '  a[раз] --> b[два]', '  style a fill:#7c8f6f33,stroke:#7c8f6f'].join('\n'))
	const b = parseDoc(src).blocks[0]!
	assert.equal(b.nodes[0]!.color, 'sage')
	assert.equal(b.nodes[1]!.color, undefined)
	assert.match(roundTrip(src), /style a fill:#7c8f6f33,stroke:#7c8f6f/)
})

test('схема: ручные позиции ездят через комментарий mermaid', () => {
	const src = flow(['flowchart TD', '  a[раз] --> b[два]', '  %% pos a 10 20', '  %% pos b 30 40'].join('\n'))
	const b = parseDoc(src).blocks[0]!
	assert.equal(b.manual, true)
	assert.deepEqual([b.nodes[0]!.mx, b.nodes[0]!.my], [10, 20])
	assert.match(roundTrip(src), /%% pos a 10 20/)
})

// ───────────────────────── точки изгиба связи ────────────────────────────────

const bent = (...extra: string[]) =>
	flow(['flowchart TD', '  a[раз] --> b[два]', '  %% pos a 10 20', '  %% pos b 30 200', ...extra].join('\n'))

test('схема: маршрут связи ездит через комментарий mermaid', () => {
	const src = bent('  %% bend a b 120 60 120 140')
	const e = parseDoc(src).blocks[0]!.edges[0]!
	assert.deepEqual(e.hand, [
		{ x: 120, y: 60 },
		{ x: 120, y: 140 },
	])
	assert.match(roundTrip(src), /%% bend a b 120 60 120 140/)
})

test('схема: связь без маршрута строки не пишет', () => {
	// Пустой маршрут и отсутствие маршрута — одно и то же; строка о нём
	// в файле была бы разницей без разницы.
	assert.ok(!/%% bend/.test(roundTrip(bent())))
})

test('схема: у связи без точек поле маршрута не заводится', () => {
	assert.equal(parseDoc(bent()).blocks[0]!.edges[0]!.hand, undefined)
})

test('схема: две связи одной пары не путают маршруты', () => {
	// Номер нужен ровно здесь: без него обе строки достались бы первой связи.
	const src = flow(
		[
			'flowchart TD',
			'  a[раз] --> b[два]',
			'  a --> b',
			'  %% pos a 10 20',
			'  %% pos b 30 200',
			'  %% bend a b 60 100',
			'  %% bend a b #2 -40 100',
		].join('\n')
	)
	const es = parseDoc(src).blocks[0]!.edges
	assert.equal(es.length, 2)
	assert.deepEqual(es[0]!.hand, [{ x: 60, y: 100 }])
	assert.deepEqual(es[1]!.hand, [{ x: -40, y: 100 }])
	const out = roundTrip(src)
	assert.match(out, /%% bend a b 60 100/)
	assert.match(out, /%% bend a b #2 -40 100/)
})

test('схема: номер пишется только со второй связи пары', () => {
	// У первой номер не пишется, и это не экономия места: строка с «#1»
	// при единственной связи заставляла бы искать вторую.
	const out = roundTrip(bent('  %% bend a b 60 100'))
	assert.ok(!/#1/.test(out), out)
})

test('схема: маршрут на автоматической схеме не пишется, но и не теряется', () => {
	// `%% bend` без `%% pos` — это маршрут вокруг схемы, которой нет:
	// раскладку считает алгоритм, и точки он проложит свои. Поэтому запись
	// такую строку не пишет. Но из файла она и не исчезает: блок не правили,
	// значит, терять в нём нечего.
	const src = flow(['flowchart TD', '  a[раз] --> b[два]', '  %% bend a b 60 100'].join('\n'))
	const d = parseDoc(src)
	assert.equal(d.blocks[0]!.manual, false)
	assert.ok(!/%% bend/.test(written(src)), written(src))
	assert.match(roundTrip(src), /%% bend a b 60 100/)
})

test('схема: дробные и отрицательные координаты маршрута округляются', () => {
	const src = bent('  %% bend a b -12.6 100.4')
	assert.deepEqual(parseDoc(src).blocks[0]!.edges[0]!.hand, [{ x: -12.6, y: 100.4 }])
	assert.match(written(src), /%% bend a b -13 100/)
	// Округляет запись, а не открытие файла: в нетронутой схеме дробь остаётся
	// такой, какой её написали руками.
	assert.match(roundTrip(src), /%% bend a b -12\.6 100\.4/)
})

test('схема: половина точки не точка', () => {
	// Нечётный хвост — это испорченная руками строка; пара без второго числа
	// не точка, и целое число читать вместо неё неоткуда.
	const e = parseDoc(bent('  %% bend a b 60 100 999')).blocks[0]!.edges[0]!
	assert.deepEqual(e.hand, [{ x: 60, y: 100 }])
})

test('схема: перенос строки в подписи ходит как <br/>', () => {
	const src = flow(['flowchart TD', '  a[Первая<br/>Вторая] --> b[Одна]'].join('\n'))
	assert.equal(parseDoc(src).blocks[0]!.nodes[0]!.text, 'Первая\nВторая')
	assert.match(roundTrip(src), /<br\/>/)
})

test('схема: subgraph читается как дорожки', () => {
	const src = flow(
		['flowchart LR', '  subgraph Клиент', '    a[Заявка]', '  end', '  subgraph Склад', '    b[Сборка]', '  end', '  a --> b'].join('\n')
	)
	const b = parseDoc(src).blocks[0]!
	assert.deepEqual(b.lanes, ['Клиент', 'Склад'])
	assert.equal(b.board, 'swimlane')
	assert.deepEqual(
		b.nodes.map((n) => n.lane),
		[0, 1]
	)
	assert.match(roundTrip(src), /subgraph Клиент/)
})

// ───────────────────────────── остальные типы ────────────────────────────────

test('sequence: участники, сообщения и пунктир', () => {
	const src = flow(['sequenceDiagram', '  participant U as Клиент', '  participant A as API', '  U ->> A: Запрос', '  A -->> U: Ответ'].join('\n'))
	const b = parseDoc(src).blocks[0]!
	assert.equal(b.kind, 'sequence')
	assert.deepEqual(
		b.nodes.map((n) => n.text),
		['Клиент', 'API']
	)
	assert.deepEqual(
		b.edges.map((e) => e.style),
		['solid', 'dashed']
	)
	roundTrip(src)
})

test('sequence: запись без пробелов читается так же, как с пробелами', () => {
	// Регрессия: имя участника жадно съедало первый дефис стрелки, и в
	// `B-->>A:` участником становился «B-». Mermaid пробелов не требует.
	const b = parseDoc(flow(['sequenceDiagram', '  A->>B: Запрос', '  B-->>A: Ответ'].join('\n')))
		.blocks[0]!
	assert.deepEqual(
		b.nodes.map((n) => n.text),
		['A', 'B']
	)
	assert.deepEqual(
		b.edges.map((e) => e.style),
		['solid', 'dashed']
	)
})

test('sequence: дефис внутри имени участника сохраняется', () => {
	const b = parseDoc(flow(['sequenceDiagram', '  web-app ->> api-v2: Запрос'].join('\n')))
		.blocks[0]!
	assert.deepEqual(
		b.nodes.map((n) => n.key),
		['web-app', 'api-v2']
	)
})

test('sequence: несколько связей между одной парой различимы', () => {
	// Регрессия: uid строился из пары узлов, повторная пара затирала первую.
	const b = parseDoc(flow(['sequenceDiagram', '  A ->> B: раз', '  A ->> B: два'].join('\n'))).blocks[0]!
	assert.equal(b.edges.length, 2)
	assert.notEqual(b.edges[0]!.uid, b.edges[1]!.uid)
})

test('gantt: даты, длительности и after', () => {
	const src = flow(
		['gantt', '  title План', '  dateFormat YYYY-MM-DD', '  section Один', '  Первая :a1, 2026-01-06, 14d', '  Вторая :after a1, 10d'].join('\n')
	)
	const b = parseDoc(src).blocks[0]!
	assert.equal(b.kind, 'gantt')
	assert.equal(b.caption, 'План')
	const [t1, t2] = b.nodes
	assert.equal(new Date(t1!.ganttStart!).toISOString().slice(0, 10), '2026-01-06')
	assert.equal((t1!.ganttEnd! - t1!.ganttStart!) / 86400000, 14)
	// `after` разрешается в конкретную дату — она же уходит в файл.
	assert.equal(t2!.ganttStart, t1!.ganttEnd)
	roundTrip(src)
})

test('gantt: отметки задают цвет', () => {
	const b = parseDoc(flow(['gantt', '  dateFormat YYYY-MM-DD', '  A :crit, x1, 2026-01-01, 1d'].join('\n'))).blocks[0]!
	assert.deepEqual(b.nodes[0]!.ganttTags, ['crit'])
	assert.equal(b.nodes[0]!.color, 'clay')
})

test('kanban: колонки и карточки', () => {
	const src = flow(['kanban', '  Сделать', '    k1[Раз]', '    k2[Два]', '  Готово', '    k3[Три]'].join('\n'))
	const b = parseDoc(src).blocks[0]!
	assert.equal(b.board, 'kanban')
	assert.deepEqual(b.columns, ['Сделать', 'Готово'])
	assert.deepEqual(
		b.nodes.map((n) => n.col),
		[0, 0, 1]
	)
	roundTrip(src)
})

test('journey: шаги, оценки и разделы', () => {
	const src = flow(['journey', '  title Путь', '  section Старт', '    Пришёл: 3: Гость', '    Понял: 5: Гость'].join('\n'))
	const b = parseDoc(src).blocks[0]!
	assert.equal(b.board, 'journey')
	assert.deepEqual(
		b.nodes.map((n) => n.score),
		[3, 5]
	)
	roundTrip(src)
})

test('mermaid mindmap: отступы задают дерево', () => {
	const src = flow(['mindmap', '  root((Корень))', '    Ветка', '      Лист'].join('\n'))
	const b = parseDoc(src).blocks[0]!
	assert.equal(b.kind, 'mindmap')
	assert.equal(b.syntax, 'mermaid')
	assert.equal(b.root!.text, 'Корень')
	assert.equal(b.root!.children[0]!.children[0]!.text, 'Лист')
	roundTrip(src)
})

// ───────────────────────────── документ целиком ──────────────────────────────

test('документ: типы блоков определяются и сохраняются', () => {
	const src = [
		'# Всё сразу',
		'',
		'## Карта',
		'',
		'- Раз',
		'  - Два',
		'',
		'## Схема',
		'',
		'```mermaid',
		'flowchart TD',
		'  a[Раз] --> b[Два]',
		'```',
		'',
		'## Время',
		'',
		'```mermaid',
		'sequenceDiagram',
		'  A ->> B: привет',
		'```',
		'',
	].join('\n')
	const kinds = (t: string) => parseDoc(t).blocks.map((b) => b.board ?? b.kind)
	assert.deepEqual(kinds(src), ['mindmap', 'flow', 'sequence'])
	assert.deepEqual(kinds(roundTrip(src)), ['mindmap', 'flow', 'sequence'])
})

test('документ: текст вне схем сохраняется дословно', () => {
	const src = ['# Заголовок', '', 'Обычный абзац, который не схема.', '', '- Узел', '', '> Цитата после.', ''].join('\n')
	const out = roundTrip(src)
	assert.match(out, /Обычный абзац, который не схема\./)
	assert.match(out, /> Цитата после\./)
})

test('документ: узлы-пустышки не попадают в файл', () => {
	// Регрессия: пустышки длинных рёбер утекали в markdown как `n80(())`.
	const src = flow(['flowchart TD', '  a --> b', '  b --> c', '  a --> c'].join('\n'))
	const doc = parseDoc(src)
	// Пустышки появляются только в раскладке, но запись не должна их знать.
	const out = serializeDoc(doc)
	assert.doesNotMatch(out, /\(\(\)\)/)
	roundTrip(src)
})

test('пустой документ не роняет разбор', () => {
	for (const src of ['', '\n\n', '# Только заголовок\n']) {
		assert.doesNotThrow(() => serializeDoc(parseDoc(src)))
	}
})

test('удаление блока уносит и его заголовок', () => {
	const src = ['# Док', '', '## Первая', '', '- Идея', '', '## Вторая', '', '- Другая', ''].join('\n')
	const doc = parseDoc(src)
	assert.equal(doc.blocks.length, 2)
	const out = serializeDoc(doc, doc.blocks[0]!)
	assert.ok(!out.includes('## Первая'), 'заголовок удалённого блока остался')
	assert.ok(!out.includes('Идея'), 'тело удалённого блока осталось')
	assert.ok(out.includes('## Вторая') && out.includes('Другая'), 'соседний блок пострадал')
})

test('переименование блока правит строку заголовка', () => {
	const doc = parseDoc(['## Старое', '', '- Идея', ''].join('\n'))
	setBlockTitle(doc, doc.blocks[0]!, 'Новое')
	const out = serializeDoc(doc)
	assert.ok(out.includes('## Новое') && !out.includes('## Старое'))
	assert.equal(parseDoc(out).blocks[0]!.title, 'Новое')
})

test('блоку без заголовка переименование его заводит', () => {
	// Список в начале файла заголовка не имеет: имя берётся от документа
	// или придумывается. Тогда строку надо вставить, а границы — подвинуть.
	const doc = parseDoc(['- Идея', '', '## Схема', '', '```mermaid', 'flowchart TD', '  a[Шаг]', '```', ''].join('\n'))
	assert.equal(doc.blocks[0]!.srcTitle, -1)
	setBlockTitle(doc, doc.blocks[0]!, 'Карта идей')
	const out = serializeDoc(doc)
	const back = parseDoc(out)
	assert.deepEqual(
		back.blocks.map((b) => b.title),
		['Карта идей', 'Схема']
	)
	assert.ok(out.includes('a[Шаг]'), 'схема уехала вместе со сдвигом границ')
})

test('якорь заголовка делается как в GitHub', () => {
	assert.equal(slug('Алгоритм публикации'), 'алгоритм-публикации')
	assert.equal(slug('Дорожки: согласование заявки'), 'дорожки-согласование-заявки')
	assert.equal(slug('  Два   пробела  '), 'два---пробела')
})

test('внутренняя ссылка находит схему, а с именем — и узел', () => {
	const doc = parseDoc(
		['# Док', '', '## Разбор запроса', '', '```mermaid', 'flowchart LR', '  in[Запрос] --> parse[Разбор]', '```', ''].join('\n')
	)
	assert.equal(findAnchor(doc, '#разбор-запроса')?.block.title, 'Разбор запроса')
	assert.equal(findAnchor(doc, '#разбор-запроса')?.node, null)
	assert.equal(findAnchor(doc, '#разбор-запроса--parse')?.node?.text, 'Разбор')
	// Имя узла годится и по тексту: ключи в файле есть не всегда.
	assert.equal(findAnchor(doc, '#разбор-запроса--запрос')?.node?.text, 'Запрос')
	assert.equal(findAnchor(doc, '#нет-такого'), null)
})

// ───────────────────────────── заметки ───────────────────────────────────────

test('проза после блока становится его заметкой', () => {
	const src = ['# t', '', '- Идея', '  - Ветка', '', 'Это замечание к карте.', ''].join('\n')
	const d = parseDoc(src)
	assert.equal(d.blocks.length, 1)
	assert.equal(d.blocks[0]!.note, 'Это замечание к карте.')
})

test('проза после заголовка достаётся следующему блоку', () => {
	// После заголовка текст вводит то, что идёт за ним, а не завершает
	// предыдущее: так читается любой документ.
	const src = ['# t', '', '- Первая', '', '## Вторая', '', 'Вводный абзац.', '', '- Пункт'].join('\n')
	const b = parseDoc(src).blocks
	assert.equal(b.length, 2)
	assert.equal(b[0]!.note, undefined)
	assert.equal(b[1]!.note, 'Вводный абзац.')
})

test('заметка не меняет текст документа', () => {
	// Главное свойство: заметка ничего не пишет в файл. Строки остаются там,
	// где лежали, и выходят общим обходом документа.
	const src = ['# t', '', '- Идея', '', 'Абзац между.', '', '## Вторая карта', '', 'И ещё абзац.', '', '- Пункт', ''].join('\n')
	assert.equal(norm(roundTrip(src)), norm(src))
	const b = parseDoc(src).blocks
	assert.deepEqual(b.map((x) => x.note), ['Абзац между.', 'И ещё абзац.'])
})

test('заметка это то, чего холст ещё не рисует', () => {
	// Граница подвижная и это нормально: заметка — запасной путь для всего,
	// что не стало ни узлом, ни схемой. Таблицу и код холст рисовать научился,
	// и они из заметок ушли; абзац остался.
	const d = parseDoc(['# t', '', '- Идея', '', 'Просто абзац.', '', '```sh', 'git tag v1.0.0', '```', ''].join('\n'))
	assert.deepEqual(d.blocks.map((b) => b.kind), ['mindmap', 'code'])
	assert.equal(d.blocks[0]!.note, 'Просто абзац.')
	assert.equal(d.blocks[1]!.note, undefined)
})

test('проза до и после одного блока собирается в одну заметку', () => {
	const src = ['# t', '', '## Схема', '', 'До.', '', '- Пункт', '', 'После.', ''].join('\n')
	assert.equal(parseDoc(src).blocks[0]!.note, 'До.\n\nПосле.')
})

test('у блока без прозы заметки нет вовсе', () => {
	// Пустая строка не заметка, и поля быть не должно: иначе точка у заголовка
	// появится там, где читать нечего.
	assert.equal(parseDoc(['# t', '', '- Идея', '', ''].join('\n')).blocks[0]!.note, undefined)
})

test('проза без единого блока никуда не девается', () => {
	const src = ['# t', '', 'Просто текст, и ни одной схемы.', ''].join('\n')
	const d = parseDoc(src)
	assert.equal(d.blocks.length, 0)
	assert.equal(norm(serializeDoc(d)), norm(src))
})

// ───────────────────────── цвет ветки карты ──────────────────────────────────

test('карта: цвет ветки ездит магическим комментарием и наследуется поддеревом', () => {
	// У пункта списка нет атрибутов, поэтому носитель — комментарий HTML
	// с пространством имён, как «магические комментарии» markmap:
	// в GitHub и Obsidian он невидим, для нас это данные.
	const src = ['# t', '', '- Идея <!-- mm: color=sage -->', '  - Ветка', '- Другая'].join('\n')
	const k = kidsOf(parseDoc(src).blocks[0]!)
	assert.equal(k[0]!.text, 'Идея')
	assert.equal(k[0]!.color, 'sage')
	// Цвет стоит на одном узле: наследование считает вид, а не файл —
	// иначе метка дублировалась бы на каждой строке поддерева.
	assert.equal(k[0]!.children[0]!.color, undefined)
	assert.equal(k[1]!.color, undefined)
	assert.match(roundTrip(src), /- Идея <!-- mm: color=sage -->/)
})

test('карта: цвет уживается с галочкой и с продолжением пункта', () => {
	const src = ['# t', '', '- [x] Сделать <!-- mm: color=clay -->', '  вторая строка'].join('\n')
	const n = kidsOf(parseDoc(src).blocks[0]!)[0]!
	assert.equal(n.text, 'Сделать\nвторая строка')
	assert.equal(n.checked, true)
	assert.equal(n.color, 'clay')
	// Метка остаётся на первой строке: продолжение — это текст пункта.
	// Запись выравнивает его под свой отступ, исходник сохраняет свой.
	assert.match(written(src), /- \[x\] Сделать <!-- mm: color=clay -->\n {6}вторая строка/)
	assert.match(roundTrip(src), /- \[x\] Сделать <!-- mm: color=clay -->\n {2}вторая строка/)
})

test('карта: узел без цвета метки не пишет', () => {
	assert.ok(!/<!-- mm:/.test(roundTrip(['# t', '', '- Идея', '  - Ветка'].join('\n'))))
})

test('карта: произвольный цвет тоже переживает круг', () => {
	const src = ['# t', '', '- Идея <!-- mm: color=#a84f32 -->'].join('\n')
	assert.equal(kidsOf(parseDoc(src).blocks[0]!)[0]!.color, '#a84f32')
	assert.match(roundTrip(src), /<!-- mm: color=#a84f32 -->/)
})

test('карта: пунктирная линия ветки ездит той же меткой', () => {
	const src = ['# t', '', '- Идея', '  - Догадка <!-- mm: line=dash -->', '  - Факт'].join('\n')
	const b = parseDoc(src).blocks[0]!
	const kid = kidsOf(b)[0]!
	const wire = (name: string) => b.edges.find((e) => e.to.text === name)!.style
	assert.equal(kid.children[0]!.text, 'Догадка')
	assert.equal(wire('Догадка'), 'dashed')
	// Сплошная — по умолчанию, и метки у неё нет.
	assert.equal(wire('Факт'), 'solid')
	const out = roundTrip(src)
	assert.match(out, /- Догадка <!-- mm: line=dash -->/)
	assert.match(out, /- Факт$/m)
})

test('карта: цвет и линия едут одной меткой, а не двумя', () => {
	const src = ['# t', '', '- Риски <!-- mm: color=clay line=thick -->'].join('\n')
	const b = parseDoc(src).blocks[0]!
	const n = kidsOf(b)[0]!
	assert.equal(n.text, 'Риски')
	assert.equal(n.color, 'clay')
	assert.equal(b.edges.find((e) => e.to === n)!.style, 'thick')
	assert.match(roundTrip(src), /- Риски <!-- mm: color=clay line=thick -->/)
})

// ───────────────────────────── таблица ───────────────────────────────────────

const table = (...rows: string[]) => `# t\n\n${rows.join('\n')}\n`

test('таблица: строки и колонки становятся ячейками', () => {
	const d = parseDoc(table('| Что | Почему |', '|---|---|', '| раз | два |'))
	const b = d.blocks[0]!
	assert.equal(b.kind, 'table')
	assert.equal(b.nodes.length, 4)
	assert.deepEqual(
		b.nodes.map((n) => [n.lane, n.col, n.text]),
		[
			[0, 0, 'Что'],
			[0, 1, 'Почему'],
			[1, 0, 'раз'],
			[1, 1, 'два'],
		]
	)
})

test('таблица: разделитель сохраняется как был', () => {
	// В нём записано выравнивание колонок, и переписывать его своими
	// дефисами значило бы терять `:---:`.
	const src = table('| а | б | в |', '|:---|:---:|---:|', '| 1 | 2 | 3 |')
	assert.deepEqual(parseDoc(src).blocks[0]!.columns, [':---', ':---:', '---:'])
	// Нетронутая таблица возвращается своей строкой, правленая — записью;
	// выравнивание держится в обеих.
	assert.match(roundTrip(src), /\|:---\|:---:\|---:\|/)
	assert.match(written(src), /\| :--- \| :---: \| ---: \|/)
})

test('таблица: круг не меняет содержимого', () => {
	const src = table('| Что | Почему |', '| --- | --- |', '| раз | два |', '| три | четыре |')
	const out = roundTrip(src)
	for (const word of ['Что', 'Почему', 'раз', 'два', 'три', 'четыре']) {
		assert.match(out, new RegExp(word))
	}
	assert.equal(parseDoc(out).blocks[0]!.nodes.length, 6)
})

test('таблица: труба внутри ячейки не делит её', () => {
	const d = parseDoc(table('| выражение |', '|---|', '| a \\| b |'))
	assert.equal(d.blocks[0]!.nodes[1]!.text, 'a | b')
	assert.match(roundTrip(table('| выражение |', '|---|', '| a \\| b |')), /a \\\| b/)
})

test('таблица: без разделителя это не таблица, а проза', () => {
	// Иначе любая строка с трубой превращалась бы в блок.
	const d = parseDoc(table('| просто текст |', 'и ещё строка'))
	assert.equal(d.blocks.length, 0)
})

test('таблица: пустые ячейки не теряются', () => {
	const src = table('| а | б |', '|---|---|', '| 1 |  |')
	const b = parseDoc(src).blocks[0]!
	assert.equal(b.nodes.length, 4)
	assert.equal(b.nodes[3]!.text, '')
	assert.equal(norm(roundTrip(src)), norm(roundTrip(roundTrip(src))))
})

// ───────────────────────────── блок кода ─────────────────────────────────────

const fence = (...body: string[]) => `# t\n\n${body.join('\n')}\n`

test('код: ограда не из mermaid становится блоком кода', () => {
	const d = parseDoc(fence('```ts', 'const a = 1', '```'))
	const b = d.blocks[0]!
	assert.equal(b.kind, 'code')
	assert.equal(b.lang, 'ts')
	assert.equal(b.nodes.length, 1)
	assert.equal(b.nodes[0]!.text, 'const a = 1')
})

test('код: пробелы и пустые строки сохраняются дословно', () => {
	// В коде значим каждый пробел, поэтому обрезать и схлопывать нечего.
	const src = fence('```py', 'def f():', '    return [', '', '        1,', '    ]', '```')
	assert.equal(norm(roundTrip(src)), norm(src))
	assert.equal(parseDoc(src).blocks[0]!.nodes[0]!.text, 'def f():\n    return [\n\n        1,\n    ]')
})

test('код: язык возвращается на место, и его отсутствие тоже', () => {
	assert.match(roundTrip(fence('```rust', 'fn main() {}', '```')), /```rust/)
	const bare = roundTrip(fence('```', 'просто текст', '```'))
	assert.match(bare, /```\nпросто текст\n```/)
})

test('код: разметка внутри остаётся текстом', () => {
	// `*звёздочка*` в коде — звёздочка, а не курсив; разбор её не трогает.
	const src = fence('```js', "const s = '**жирный**'", '```')
	assert.equal(parseDoc(src).blocks[0]!.nodes[0]!.text, "const s = '**жирный**'")
	assert.equal(norm(roundTrip(src)), norm(src))
})

test('код: mermaid по-прежнему схема, а не код', () => {
	const d = parseDoc(fence('```mermaid', 'flowchart TD', '  a --> b', '```'))
	assert.equal(d.blocks[0]!.kind, 'flow')
})

test('код: пустая ограда не падает', () => {
	const d = parseDoc(fence('```sh', '```'))
	assert.equal(d.blocks[0]!.kind, 'code')
	assert.equal(d.blocks[0]!.nodes[0]!.text, '')
})

// ───────────────────────── замечания разбора ────────────────────────────────

test('непонятая метка ветки не пропадает молча', () => {
	const d = parseDoc(['# t', '', '- Идея <!-- mm: colour=sage -->'].join('\n'))
	assert.equal(d.warnings.length, 1)
	assert.match(d.warnings[0]!, /colour/)
})

test('негодное значение линии тоже замечание', () => {
	const d = parseDoc(['# t', '', '- Идея <!-- mm: line=волнистая -->'].join('\n'))
	assert.match(d.warnings[0]!, /волнистая/)
})

test('свойство без знака равенства', () => {
	const d = parseDoc(['# t', '', '- Идея <!-- mm: thick -->'].join('\n'))
	assert.match(d.warnings[0]!, /ключ=значение/)
})

test('испорченная строка %% pos замечается', () => {
	const src = flow(['flowchart TD', '  a --> b', '  %% pos a десять 20'].join('\n'))
	assert.equal(parseDoc(src).warnings.length, 1)
	assert.match(parseDoc(src).warnings[0]!, /%% pos a/)
})

test('правильные метки замечаний не дают', () => {
	const ok = [
		'# t',
		'',
		'- Идея <!-- mm: color=clay line=dash -->',
		'',
		'```mermaid',
		'flowchart TD',
		'  a --> b',
		'  %% pos a 10 20',
		'  %% pos b 30 40',
		'  %% bend a b 15 25',
		'```',
	].join('\n')
	assert.deepEqual(parseDoc(ok).warnings, [])
})

test('одно и то же замечание не повторяется', () => {
	// Двадцать строк с одной опечаткой — это одна опечатка.
	const d = parseDoc(['# t', '', '- Раз <!-- mm: colour=a -->', '- Два <!-- mm: colour=b -->'].join('\n'))
	assert.equal(d.warnings.length, 1)
})

// ───────────────────────── вид из документа ─────────────────────────────────

const front = (...body: string[]) => `---\n${body.join('\n')}\n---\n\n# t\n\n- Идея\n`

test('документ может задать вид', () => {
	const d = parseDoc(front('mm:', '  theme: classic', '  grow: v'))
	assert.deepEqual(d.view, { theme: 'classic', grow: 'v' })
	assert.deepEqual(d.warnings, [])
})

test('начальный блок не становится заметкой', () => {
	// Иначе настройки вида повисли бы точкой у первой схемы.
	const d = parseDoc(front('mm:', '  theme: classic'))
	assert.equal(d.blocks[0]!.note, undefined)
})

test('начальный блок остаётся в файле', () => {
	const src = front('mm:', '  theme: branch')
	assert.match(roundTrip(src), /mm:\n {2}theme: branch/)
})

test('чужие ключи в начальном блоке не наши и не трогаются', () => {
	const d = parseDoc(front('title: Про всё', 'mm:', '  skin: light'))
	assert.deepEqual(d.view, { skin: 'light' })
	assert.deepEqual(d.warnings, [])
})

test('негодное значение вида — замечание, а не тихий пропуск', () => {
	const d = parseDoc(front('mm:', '  theme: полосатая'))
	assert.deepEqual(d.view, {})
	assert.match(d.warnings[0]!, /полосатая/)
})

test('незнакомая настройка вида тоже замечание', () => {
	assert.match(parseDoc(front('mm:', '  шрифт: крупный')).warnings[0]!, /шрифт/)
})

test('незакрытый начальный блок блоком не считается', () => {
	// Иначе первая же строка `---` съела бы весь документ.
	const d = parseDoc(['---', 'mm:', '  theme: classic', '', '# t', '', '- Идея'].join('\n'))
	assert.deepEqual(d.view, {})
	assert.equal(d.blocks.length, 1)
})
