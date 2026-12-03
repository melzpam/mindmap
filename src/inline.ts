/**
 * Встроенная разметка внутри подписи узла.
 *
 * Текст узла — это кусок markdown, поэтому `**жирный**`, `*курсив*` и
 * `` `код` `` должны и выглядеть соответственно. Полноценный парсер тут не
 * нужен: внутри одной строки встречаются ровно эти три вещи плюс ссылки.
 *
 * Сначала экранируем HTML, потом подставляем теги — иначе текст узла стал бы
 * дырой, через которую в страницу попадает чужая разметка.
 */

const ESCAPE: Record<string, string> = {
	'&': '&amp;',
	'<': '&lt;',
	'>': '&gt;',
	'"': '&quot;',
}

export function escapeHtml(s: string): string {
	return s.replace(/[&<>"]/g, (c) => ESCAPE[c]!)
}

export function renderInline(src: string): string {
	let s = escapeHtml(src)

	// Код вынимается целиком и возвращается в конце. Просто обернуть его
	// первым мало: звёздочки внутри остаются в строке, и следующие замены
	// всё равно сделают из них курсив.
	const code: string[] = []
	s = s.replace(/`([^`]+)`/g, (_, body) => `\u0000${code.push(body) - 1}\u0000`)

	// Картинка тегом: единственный HTML, который мы пропускаем, и только ради
	// размеров. Картинка из markdown меряется, когда загрузится, и до тех пор
	// узел стоит размером с пустое место; с `width` и `height` он встаёт
	// правильным сразу. Берём только четыре атрибута, остальное отбрасываем:
	// всё прочее в чужом теге — это дыра в страницу.
	s = s.replace(/&lt;img\s+([\s\S]*?)\/?&gt;/gi, (whole, attrs: string) => {
		const at = (name: string) => {
			// Значение в кавычках берём лениво до закрывающей: внутри адреса
			// попадается `&amp;`, и запрет на `&` обрезал бы ссылку.
			const m = new RegExp(`${name}\\s*=\\s*(?:&quot;(.*?)&quot;|'(.*?)'|([^\\s]+))`, 'i').exec(attrs)
			return (m?.[1] ?? m?.[2] ?? m?.[3] ?? '').trim()
		}
		const src = at('src')
		if (!safeHref(src)) return whole
		const size = (name: string) => {
			const v = at(name)
			return /^\d{1,4}$/.test(v) ? ` ${name}="${v}"` : ''
		}
		return `<img class="mm-img" src="${src}" alt="${at('alt')}"${size('width')}${size('height')} />`
	})

	// Картинка разбирается до ссылки: `![alt](url)` отличается от `[текст](url)`
	// одним восклицательным знаком, и разбор ссылкой съел бы её хвост.
	s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (whole, alt, href) =>
		safeHref(href) ? `<img class="mm-img" src="${href}" alt="${alt}" />` : whole
	)

	// Вики-ссылка Obsidian на соседний документ. Разбирается до обычной
	// ссылки: `[[Имя]]` — это тоже квадратные скобки, и разбор ссылкой
	// откусил бы от неё половину.
	s = s.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, name, text) => docLink(name, text || name))

	s = s.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
	s = s.replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, '$1<i>$2</i>')
	s = s.replace(/~~([^~]+)~~/g, '<s>$1</s>')
	// `==выделенный==` — расширение GFM, которое понимают Obsidian и markmap.
	s = s.replace(/==([^=]+)==/g, '<mark>$1</mark>')
	// Перед скобкой не должно быть восклицательного знака: это картинка,
	// её уже разобрали выше, а отвергнутую — не дело превращать в огрызок.
	// Внутренняя ссылка (`#якорь`) ведёт по этому же документу, и открывать
	// её новой вкладкой незачем: по ней едет камера, а не браузер.
	s = s.replace(/(^|[^!])\[([^\]]+)\]\(([^)\s]+)\)/g, (_, pre, text, href) => {
		const doc = docName(href)
		if (doc) return `${pre}${docLink(doc, text)}`
		if (!safeHref(href)) return `${pre}${text}`
		return href.startsWith('#')
			? `${pre}<a href="${href}" class="mm-jump">${text}</a>`
			: `${pre}<a href="${href}" target="_blank" rel="noopener noreferrer">${text}</a>`
	})

	return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${code[Number(i)]}</code>`)
}

/**
 * Имя соседнего документа из адреса ссылки — или пусто, если это не он.
 *
 * Своим считается только голое имя файла `.md` рядом: ни схемы, ни пути,
 * ни запроса. Всё остальное — чужой адрес, и уводить по нему в библиотеку
 * значило бы угадывать за человека.
 */
export function docName(href: string): string {
	const h = unescapeHref(href.trim()).replace(/^\.\//, '')
	return /^[^/\\#?:]+\.md$/i.test(h) ? h.slice(0, -3) : ''
}

/**
 * Процентные последовательности обратно в буквы.
 *
 * Пробел внутри круглых скобок разрывает ссылку — `[Ветка](Запуск проекта.md)`
 * не считает ссылкой ни наша разметка, ни GitHub, ни Obsidian, — поэтому
 * в файл пробел уходит как `%20`. Имя документа — то, что получается обратно:
 * иначе в библиотеке искали бы «Запуск%20проекта».
 *
 * Битую последовательность возвращаем как есть: `decodeURIComponent` на ней
 * бросает, а ссылка с одиноким процентом — всё ещё ссылка.
 */
function unescapeHref(h: string): string {
	if (!h.includes('%')) return h
	try {
		return decodeURIComponent(h)
	} catch {
		return h
	}
}

/**
 * Ссылка на соседний документ рисуется БЕЗ `href`: по ней открывают документ
 * библиотеки, а не страницу. С адресом промах обработчика уводил бы браузер
 * со страницы вместе с несохранённой правкой; без адреса уходить некуда.
 */
const docLink = (name: string, text: string) =>
	`<a class="mm-doc" data-doc="${name.trim()}">${text}</a>`

/**
 * Файл могли открыть откуда угодно, а текст узла попадает в разметку страницы.
 * Поэтому ссылкой становится только то, что ведёт наружу обычным способом;
 * всё остальное — включая `javascript:` — показывается просто текстом.
 */
export function safeHref(href: string): boolean {
	return /^(https?:\/\/|mailto:|\/|#)/i.test(href.trim())
}

/** Текст узла без обёртки ссылки — для повторной правки. */
export function stripLink(text: string): { text: string; href: string } | null {
	const m = /^\s*\[([^\]]+)\]\(([^)\s]+)\)\s*$/.exec(text)
	return m ? { text: m[1]!, href: m[2]! } : null
}

/** Обернуть выделенный кусок строки парой маркеров либо снять их. */
export function toggleWrap(text: string, mark: string): string {
	const t = text.trim()
	const m = mark.length
	if (t.startsWith(mark) && t.endsWith(mark) && t.length > m * 2) {
		return t.slice(m, -m)
	}
	return `${mark}${t}${mark}`
}

/*
 * Блочная разметка — только для тела стикера.
 *
 * Узел схемы или карты это подпись: в нём есть строчная разметка и нет
 * абзацев. Стикер устроен иначе — это кусок документа, и на присланном
 * образце внутри него заголовок, нумерованный список и вложенный список
 * второго уровня. Значит, нужен блочный разбор, и ровно настолько
 * блочный, насколько внутри листка бумаги вообще бывает текста:
 * заголовки, списки с вложенностью, абзацы. Таблиц и схем здесь нет —
 * схема внутри стикера это блок внутри блока, то есть другая возможность
 * с другой ценой.
 *
 * Нумерация вложенного уровня — средствами списка, а не руками: `<ol>`
 * внутри `<li>`. Иначе её пришлось бы считать самим, а браузер это умеет.
 */

const HEAD = /^(#{1,6})\s+(.*)$/
const ITEM = /^(\s*)(?:[-*+]|(\d+)[.)])\s+(.*)$/

/** Ширина отступа: таб считается четырьмя, как и в разборе карты. */
const indentOf = (s: string) => [...s].reduce((a, c) => a + (c === '\t' ? 4 : 1), 0)

export function renderBlocks(src: string): string {
	const out: string[] = []
	/**
	 * Открытые списки: отступ и тип. У каждого последний `<li>` остаётся
	 * открытым — вложенный список обязан лежать ВНУТРИ пункта, а не рядом
	 * с ним, иначе второй уровень оказывается соседом первого.
	 */
	const open: { indent: number; ord: boolean }[] = []
	let para: string[] = []

	const tag = (ord: boolean, num?: string) => (ord ? `<ol start="${num ?? 1}">` : '<ul>')
	const closeLists = (to: number) => {
		while (open.length && open[open.length - 1]!.indent >= to) {
			out.push('</li>', open.pop()!.ord ? '</ol>' : '</ul>')
		}
	}
	const flushPara = () => {
		if (!para.length) return
		out.push(`<div class="mm-p">${para.map(renderInline).join('<br>')}</div>`)
		para = []
	}

	const lines = src.split('\n')
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i]!

		// Ограда кода: внутри неё разметки нет, там каждый знак значит себя.
		// Без этого встроенный в стикер документ вывалил бы исходник схемы
		// строками, а три апострофа показал бы текстом.
		if (/^\s*```/.test(line)) {
			flushPara()
			closeLists(0)
			const body: string[] = []
			i++
			while (i < lines.length && !/^\s*```/.test(lines[i]!)) body.push(lines[i++]!)
			out.push(`<pre>${escapeHtml(body.join('\n'))}</pre>`)
			continue
		}

		const item = ITEM.exec(line)
		if (item) {
			flushPara()
			const indent = indentOf(item[1]!)
			const ord = item[2] !== undefined
			closeLists(indent + 1)
			const top = open[open.length - 1]
			if (!top || top.indent < indent) {
				// Новый уровень: открывается внутри незакрытого пункта выше.
				open.push({ indent, ord })
				out.push(tag(ord, item[2]))
			} else if (top.ord !== ord) {
				// Тот же отступ, но другой маркер — это другой список:
				// продолжать нумерацию чужого было бы враньём.
				out.push('</li>', top.ord ? '</ol>' : '</ul>')
				open[open.length - 1] = { indent, ord }
				out.push(tag(ord, item[2]))
			} else out.push('</li>')
			out.push(`<li>${renderInline(item[3]!)}`)
			continue
		}

		// Цитата. Встроенный в стикер документ сам полон цитат — это его
		// стикеры, — и показывать их знаком «больше» было бы враньём
		// про то, что в файле написано.
		const quote = /^ {0,3}>\s?(.*)$/.exec(line)
		if (quote) {
			flushPara()
			closeLists(0)
			out.push(`<div class="mm-q">${renderInline(quote[1]!)}</div>`)
			continue
		}

		const head = HEAD.exec(line)
		if (head) {
			flushPara()
			closeLists(0)
			out.push(`<div class="mm-h" data-l="${head[1]!.length}">${renderInline(head[2]!)}</div>`)
			continue
		}

		if (!line.trim()) {
			flushPara()
			closeLists(0)
			continue
		}
		// Вдвинутая строка после пункта — его продолжение, а не новый абзац:
		// то же правило, что и в разборе карты.
		if (open.length && /^\s/.test(line)) {
			out.push(`<div class="mm-cont">${renderInline(line.trim())}</div>`)
			continue
		}
		flushPara()
		closeLists(0)
		para.push(line)
	}
	flushPara()
	closeLists(0)
	return out.join('')
}
