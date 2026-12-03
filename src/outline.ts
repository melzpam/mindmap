/*
 * Чужие планы: OPML и FreeMind.
 *
 * Оба формата — одно и то же дерево подписей, записанное в XML: у OPML это
 * вложенные `<outline text="…">`, у FreeMind `<node TEXT="…">`. Поэтому
 * и читаются они одним проходом, и превращаются в один и тот же список
 * markdown, из которого дальше всё делает обычный разбор.
 *
 * Своего разбора XML здесь ровно столько, сколько нужно на вложенные теги
 * с атрибутами. Полноценный парсер пришлось бы либо писать, либо приносить
 * библиотекой, а взамен он дал бы то, чего в этих двух форматах нет:
 * пространства имён, CDATA в подписях, смешанное содержимое. Зато разбор
 * работает и в тестах, где DOMParser браузера взять неоткуда.
 */

/** Узел чужого плана: подпись и дети. */
export interface Outline {
	text: string
	kids: Outline[]
}

const ENTITIES: Record<string, string> = {
	amp: '&',
	lt: '<',
	gt: '>',
	quot: '"',
	apos: "'",
	nbsp: ' ',
}

/** Развернуть сущности XML. Числовые тоже: FreeMind пишет ими переносы строк. */
export function unxml(s: string): string {
	return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, body: string) => {
		if (body[0] === '#') {
			const code = body[1]?.toLowerCase() === 'x' ? parseInt(body.slice(2), 16) : Number(body.slice(1))
			return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : whole
		}
		return ENTITIES[body.toLowerCase()] ?? whole
	})
}

const xmlEsc = (s: string) =>
	s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

/** Значение атрибута без оглядки на регистр имени: `text`, `TEXT`, `Text`. */
function attr(tag: string, name: string): string {
	const m = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(tag)
	return unxml(m?.[2] ?? m?.[3] ?? '')
}

/**
 * Прочитать OPML или FreeMind. Какой именно — видно по имени тега, и гадать
 * по заголовку файла незачем: ни один из них не бывает без своего тега.
 */
export function parseOutline(xml: string): Outline[] {
	const roots: Outline[] = []
	const stack: Outline[] = []
	// Интересны только теги узлов; всё прочее — обёртка формата.
	const re = /<\s*(\/?)\s*(outline|node)\b([^>]*?)(\/?)\s*>/gi
	let m: RegExpExecArray | null
	while ((m = re.exec(xml))) {
		const closing = m[1] === '/'
		const body = m[3] ?? ''
		const selfClosing = m[4] === '/'
		if (closing) {
			stack.pop()
			continue
		}
		// У OPML подпись в `text`, у FreeMind в `TEXT`; `_note` и прочее
		// не берём: в список markdown им негде лечь.
		const node: Outline = { text: attr(body, 'text').trim(), kids: [] }
		const parent = stack[stack.length - 1]
		if (parent) parent.kids.push(node)
		else roots.push(node)
		if (!selfClosing) stack.push(node)
	}
	return roots
}

/**
 * План — в markdown. Первый уровень становится пунктами списка; заголовок
 * документа берётся из переданного имени, потому что в самом плане он лежит
 * в обёртке формата, а не в дереве.
 */
export function outlineToMarkdown(roots: Outline[], title = 'Карта'): string {
	const out: string[] = [`# ${title}`, '']
	const walk = (n: Outline, depth: number) => {
		// Узел без подписи сам в список не ложится: пункт без текста
		// в markdown неотличим от пустой строки и рвёт его. Но дети при нём
		// остаются — поднимаются на его место. Так ведёт себя FreeMind,
		// когда подпись лежит в `<richcontent>`, а не в атрибуте: потерять
		// вместе с пустым узлом целое поддерево было бы хуже, чем показать
		// его на уровень выше.
		if (!n.text) {
			for (const k of n.kids) walk(k, depth)
			return
		}
		out.push(`${'  '.repeat(depth)}- ${n.text.replace(/\r?\n/g, ' ')}`)
		for (const k of n.kids) walk(k, depth + 1)
	}
	for (const r of roots) walk(r, 0)
	return `${out.join('\n')}\n`
}

/** Обратно в OPML: тот же план, который поймут XMind, FreeMind и Workflowy. */
export function toOpml(title: string, roots: Outline[]): string {
	const body: string[] = []
	const walk = (n: Outline, depth: number) => {
		const pad = '\t'.repeat(depth + 2)
		if (n.kids.length === 0) {
			body.push(`${pad}<outline text="${xmlEsc(n.text)}"/>`)
			return
		}
		body.push(`${pad}<outline text="${xmlEsc(n.text)}">`)
		for (const k of n.kids) walk(k, depth + 1)
		body.push(`${pad}</outline>`)
	}
	for (const r of roots) walk(r, 0)
	return [
		'<?xml version="1.0" encoding="UTF-8"?>',
		'<opml version="2.0">',
		'\t<head>',
		`\t\t<title>${xmlEsc(title)}</title>`,
		'\t</head>',
		'\t<body>',
		...body,
		'\t</body>',
		'</opml>',
		'',
	].join('\n')
}
