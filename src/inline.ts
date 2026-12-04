/**
 * Inline markup inside a node's label.
 *
 * A node's text is a piece of markdown, so `**bold**`, `*italic*` and
 * `` `code` `` have to look the part. No full parser is needed here: inside one
 * line there are exactly these three things plus links.
 *
 * First we escape the HTML, then we substitute the tags — otherwise a node's text
 * would become a hole through which someone else's markup reaches the page.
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

	// Code is taken out whole and put back at the end. Simply wrapping it first is
	// not enough: the asterisks inside stay in the string, and the next
	// substitutions would still turn them into italics.
	const code: string[] = []
	s = s.replace(/`([^`]+)`/g, (_, body) => `\u0000${code.push(body) - 1}\u0000`)

	// An image as a tag: the only HTML we let through, and only for the sake of
	// dimensions. An image from markdown is measured once it loads, and until then
	// the node stands the size of an empty space; with `width` and `height` it
	// comes out right at once. We take only four attributes and drop the rest:
	// everything else in a foreign tag is a hole into the page.
	s = s.replace(/&lt;img\s+([\s\S]*?)\/?&gt;/gi, (whole, attrs: string) => {
		const at = (name: string) => {
			// A quoted value is taken lazily up to the closing quote: an address may
			// contain `&amp;`, and banning `&` would cut the link short.
			const m = new RegExp(`${name}\\s*=\\s*(?:&quot;(.*?)&quot;|'(.*?)'|([^\\s]+))`, 'i').exec(attrs)
			return (m?.[1] ?? m?.[2] ?? m?.[3] ?? '').trim()
		}
		const src = at('src')
		if (!safeSrc(src)) return whole
		const size = (name: string) => {
			const v = at(name)
			return /^\d{1,4}$/.test(v) ? ` ${name}="${v}"` : ''
		}
		return `<img class="mm-img" src="${src}" alt="${at('alt')}"${size('width')}${size('height')} />`
	})

	// An image is parsed before a link: `![alt](url)` differs from `[text](url)` by
	// one exclamation mark, and link parsing would eat its tail.
	s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (whole, alt, href) =>
		safeSrc(href) ? `<img class="mm-img" src="${href}" alt="${alt}" />` : whole
	)

	// An Obsidian wiki link to a neighbouring document. Parsed before an ordinary
	// link: `[[Name]]` is square brackets too, and link parsing would bite half
	// of it off.
	s = s.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, name, text) => docLink(name, text || name))

	s = s.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
	s = s.replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, '$1<i>$2</i>')
	s = s.replace(/~~([^~]+)~~/g, '<s>$1</s>')
	// `==highlighted==` — a GFM extension that Obsidian and markmap understand.
	s = s.replace(/==([^=]+)==/g, '<mark>$1</mark>')
	// There must be no exclamation mark before the bracket: that is an image, it was
	// parsed above, and turning a rejected one into a stub is not right. An internal
	// link (`#anchor`) leads within this same document, and there is no reason to
	// open it in a new tab: the camera travels to it, not the browser.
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
 * The name of a neighbouring document from a link's address — or empty if not one.
 *
 * Ours is only a bare `.md` file name next to us: no scheme, no path, no query.
 * Everything else is someone else's address, and taking it into the library
 * would mean guessing on the person's behalf.
 */
export function docName(href: string): string {
	const h = unescapeHref(href.trim()).replace(/^\.\//, '')
	return /^[^/\\#?:]+\.md$/i.test(h) ? h.slice(0, -3) : ''
}

/**
 * Percent sequences back into letters.
 *
 * A space inside round brackets breaks a link — `[Branch](Project launch.md)` is
 * taken for a link neither by our markup, nor by GitHub, nor by Obsidian — so a
 * space goes into the file as `%20`. A document's name is what comes back out:
 * otherwise the library would be searched for "Project%20launch".
 *
 * A broken sequence is returned as it is: `decodeURIComponent` throws on it,
 * and a link with a lone percent sign is still a link.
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
 * A link to a neighbouring document is drawn WITHOUT `href`: it opens a library
 * document, not a page. With an address, a handler's miss would take the browser
 * off the page along with an unsaved edit; with no address there is nowhere to go.
 */
const docLink = (name: string, text: string) =>
	`<a class="mm-doc" data-doc="${name.trim()}">${text}</a>`

/**
 * The file could have been opened from anywhere, and a node's text goes into the
 * page's markup. So only what leads outside in the ordinary way becomes a link;
 * everything else — `javascript:` included — is shown as plain text.
 */
export function safeHref(href: string): boolean {
	return /^(https?:\/\/|mailto:|\/|#)/i.test(href.trim())
}

/**
 * A picture lying in the file itself. Dropped onto the canvas, it is written into
 * the markdown as `data:image/webp;base64,…` — and without this it would be shown
 * as a row of text rather than as a picture.
 *
 * The rule stays as narrow as it can be: the type is named, so `data:text/html`
 * is still a page inside the page and does not get in. Base64 only — a `data:`
 * body may be written as plain text too, and there the rule would have to let
 * through everything up to the comma.
 */
const DATA_IMAGE = /^data:image\/(png|jpe?g|gif|webp);base64,[a-z\d+/=]+$/i

/**
 * Where a picture is taken from — `<img src>` and `![](…)`. Wider than a link's
 * address by exactly the line above.
 *
 * A link (`<a href>`) deliberately does not get this. An address there is read by
 * a person before the press, and a hundred kilobytes of base64 in the status bar
 * say nothing about where it leads.
 */
export function safeSrc(src: string): boolean {
	const s = src.trim()
	return safeHref(s) || DATA_IMAGE.test(s)
}

/** A node's text without the link wrapper — for editing it again. */
export function stripLink(text: string): { text: string; href: string } | null {
	const m = /^\s*\[([^\]]+)\]\(([^)\s]+)\)\s*$/.exec(text)
	return m ? { text: m[1]!, href: m[2]! } : null
}

/** Wrap the selected piece of a line in a pair of markers, or strip them. */
export function toggleWrap(text: string, mark: string): string {
	const t = text.trim()
	const m = mark.length
	if (t.startsWith(mark) && t.endsWith(mark) && t.length > m * 2) {
		return t.slice(m, -m)
	}
	return `${mark}${t}${mark}`
}

/*
 * Block markup — only for a sticky's body.
 *
 * A diagram or map node is a label: it has inline markup and no
 * paragraphs. A sticky is built differently — it is a piece of a document,
 * and in the sample we were sent it holds a heading, a numbered list and a
 * nested list of the second level. So block parsing is needed, and exactly
 * as block as the text inside a sheet of paper ever gets: headings, lists
 * with nesting, paragraphs. There are no tables or diagrams here — a diagram
 * inside a sticky is a block inside a block, that is, another capability
 * with another price.
 *
 * The nested level is numbered by the list itself, not by hand: an `<ol>` inside
 * an `<li>`. Otherwise we would have to count it ourselves, and the browser can.
 */

const HEAD = /^(#{1,6})\s+(.*)$/
const ITEM = /^(\s*)(?:[-*+]|(\d+)[.)])\s+(.*)$/

/** The indent width: a tab counts as four, as in map parsing. */
const indentOf = (s: string) => [...s].reduce((a, c) => a + (c === '\t' ? 4 : 1), 0)

export function renderBlocks(src: string): string {
	const out: string[] = []
	/**
	 * Open lists: indent and type. Each one's last `<li>` stays open — a nested
	 * list must lie INSIDE the item, not beside it, otherwise the second level
	 * turns out to be a sibling of the first.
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

		// A code fence: inside it there is no markup, every sign means itself. Without
		// this, a document embedded in a sticky would spill a diagram's source as
		// lines, and show three backticks as text.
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
				// A new level: opened inside the unclosed item above.
				open.push({ indent, ord })
				out.push(tag(ord, item[2]))
			} else if (top.ord !== ord) {
				// The same indent but a different marker — that is a different list:
				// continuing someone else's numbering would be a lie.
				out.push('</li>', top.ord ? '</ol>' : '</ul>')
				open[open.length - 1] = { indent, ord }
				out.push(tag(ord, item[2]))
			} else out.push('</li>')
			out.push(`<li>${renderInline(item[3]!)}`)
			continue
		}

		// A quote. The document embedded in a sticky is itself full of quotes — those
		// are its stickies — and showing them with a "greater than" sign would lie
		// about what is written in the file.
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
		// A line indented after an item is its continuation, not a new paragraph:
		// the same rule as in map parsing.
		if (open.length && /^\s/.test(line)) {
			out.push(`<div class="mm-cont">${renderInline(line.trim())}</div>`)
			continue
		}
		// Consecutive lines make one paragraph, split by line breaks. A paragraph
		// is ended by a blank line, not by every following line: otherwise a
		// paragraph has no way at all of being two lines long, and the `<br>` in
		// `flushPara` stays dead code.
		//
		// This is not markup pedantry, it is visible to the eye. Between paragraphs
		// there is a gap, between the lines of one paragraph only the leading — and
		// while every line was a paragraph, display ran at a step of 40 where
		// editing the same line ran at 36: the text jumped by 4 pixels a line the
		// moment you touched it (measured in docs/sticky-whimsical.md, step 12).
		closeLists(0)
		para.push(line)
	}
	flushPara()
	closeLists(0)
	return out.join('')
}
