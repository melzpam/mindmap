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
	const h = href.trim().replace(/^\.\//, '')
	return /^[^/\\#?:]+\.md$/i.test(h) ? h.slice(0, -3) : ''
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
