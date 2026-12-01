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
	// Код раньше остальных: внутри обратных кавычек звёздочки не разметка.
	s = s.replace(/`([^`]+)`/g, '<code>$1</code>')
	s = s.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
	s = s.replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, '$1<i>$2</i>')
	s = s.replace(/~~([^~]+)~~/g, '<s>$1</s>')
	s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<u>$1</u>')
	return s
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
