/*
 * Other people's outlines: OPML and FreeMind.
 *
 * Both formats are the same tree of labels written in XML: in OPML these are
 * nested `<outline text="…">`, in FreeMind `<node TEXT="…">`. That is why they are
 * read in a single pass and turn into one and the same markdown list, out of
 * which everything else is done by the ordinary parser.
 *
 * There is exactly as much XML parsing of our own here as nested tags with
 * attributes need. A full parser would have to be either written or brought in as
 * a library, and in return it would give what these two formats do not have:
 * namespaces, CDATA in labels, mixed content. In exchange this parsing works in
 * tests too, where the browser's DOMParser is nowhere to be found.
 */

/** A node of someone else's outline: a label and children. */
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

/** Expand XML entities. Numeric ones too: FreeMind writes line breaks with them. */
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

/** An attribute value regardless of the name's case: `text`, `TEXT`, `Text`. */
function attr(tag: string, name: string): string {
	const m = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(tag)
	return unxml(m?.[2] ?? m?.[3] ?? '')
}

/**
 * Read OPML or FreeMind. Which one is visible from the tag name, and there is no
 * reason to guess from the file header: neither comes without its own tag.
 */
export function parseOutline(xml: string): Outline[] {
	const roots: Outline[] = []
	const stack: Outline[] = []
	// Only node tags are of interest; everything else is the format's wrapper.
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
		// In OPML the label is in `text`, in FreeMind in `TEXT`; `_note` and the rest
		// are not taken: there is nowhere for them to lie in a markdown list.
		const node: Outline = { text: attr(body, 'text').trim(), kids: [] }
		const parent = stack[stack.length - 1]
		if (parent) parent.kids.push(node)
		else roots.push(node)
		if (!selfClosing) stack.push(node)
	}
	return roots
}

/**
 * The outline as markdown. The first level becomes list items; the document title
 * is taken from the given name, because in the outline itself it lies in the
 * format's wrapper rather than in the tree.
 */
export function outlineToMarkdown(roots: Outline[], title = 'Map'): string {
	const out: string[] = [`# ${title}`, '']
	const walk = (n: Outline, depth: number) => {
		// A node with no label does not go into the list itself: an item with no text
		// is indistinguishable from an empty line in markdown and breaks it. But the
		// children stay with it — they rise into its place. That is how FreeMind
		// behaves when the label lies in `<richcontent>` rather than in an attribute:
		// losing a whole subtree along with an empty node would be worse than showing
		// it one level up.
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

/** Back to OPML: the same outline that XMind, FreeMind and Workflowy understand. */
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
