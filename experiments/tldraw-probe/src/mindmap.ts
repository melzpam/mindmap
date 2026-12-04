import { Editor, TLShapeId, createShapeId } from 'tldraw'
import ELK from 'elkjs/lib/elk.bundled.js'
import { TOPIC, TopicShape } from './TopicShape'

const elk = new ELK()

export function getTopics(editor: Editor): TopicShape[] {
	return editor
		.getCurrentPageShapes()
		.filter((s): s is TopicShape => s.type === TOPIC)
}

function connect(editor: Editor, fromId: TLShapeId, toId: TLShapeId) {
	const arrowId = createShapeId()
	editor.createShape({ id: arrowId, type: 'arrow', x: 0, y: 0 })
	editor.createBindings([
		{
			fromId: arrowId,
			toId: fromId,
			type: 'arrow',
			props: { terminal: 'start', normalizedAnchor: { x: 0.5, y: 0.5 }, isExact: false, isPrecise: false },
		},
		{
			fromId: arrowId,
			toId,
			type: 'arrow',
			props: { terminal: 'end', normalizedAnchor: { x: 0.5, y: 0.5 }, isExact: false, isPrecise: false },
		},
	])
	return arrowId
}

export function createRoot(editor: Editor, text = 'Root') {
	const id = createShapeId()
	editor.createShape({
		id,
		type: TOPIC as typeof TOPIC,
		x: 0,
		y: 0,
		props: { w: 160, h: 44, text, parentTopicId: null, depth: 0 },
	})
	return id
}

/** Tab: a child node. Enter: a neighbouring one. */
export function addTopic(editor: Editor, relativeTo: TopicShape, mode: 'child' | 'sibling') {
	const parentTopicId =
		mode === 'child' ? (relativeTo.id as string) : relativeTo.props.parentTopicId
	if (mode === 'sibling' && !parentTopicId) return null

	const depth = mode === 'child' ? relativeTo.props.depth + 1 : relativeTo.props.depth
	const id = createShapeId()

	editor.run(() => {
		editor.markHistoryStoppingPoint('add topic')
		editor.createShape({
			id,
			type: TOPIC,
			x: relativeTo.x + (mode === 'child' ? relativeTo.props.w + 80 : 0),
			y: relativeTo.y + (mode === 'child' ? 0 : relativeTo.props.h + 24),
			props: { w: 160, h: 44, text: 'Topic', parentTopicId, depth },
		})
		if (parentTopicId) connect(editor, parentTopicId as TLShapeId, id)
	})

	editor.select(id)
	return id
}

/**
 * A generator of a tree for a load check.
 *
 * IMPORTANT: everything is created in ONE batch call of createShapes/createBindings.
 * One-by-one createShape calls in a loop behave superlinearly: 4000 shapes one at a time —
 * ~9100 ms, the same batch — ~73 ms (measured on an M chip, a production build).
 *
 * `withArrows: false` draws the edges not with arrow shapes but in a layer of its own —
 * at an equal number of objects that is 0.7 ms/frame against 4.7 ms (see docs/tldraw-evaluation.md).
 */
export function generateTree(
	editor: Editor,
	breadth: number,
	depth: number,
	withArrows = true
) {
	const t0 = performance.now()

	type ShapePayload = Parameters<Editor['createShapes']>[0][number]
	type BindingPayload = Parameters<Editor['createBindings']>[0][number]

	const shapes: ShapePayload[] = []
	const bindings: BindingPayload[] = []

	const rootId = createShapeId()
	shapes.push({
		id: rootId,
		type: TOPIC as typeof TOPIC,
		x: 0,
		y: 0,
		props: { w: 160, h: 44, text: 'Root', parentTopicId: null, depth: 0 },
	})

	let frontier: TLShapeId[] = [rootId]
	for (let d = 1; d <= depth; d++) {
		const next: TLShapeId[] = []
		for (const parentId of frontier) {
			for (let i = 0; i < breadth; i++) {
				const id = createShapeId()
				shapes.push({
					id,
					type: TOPIC as typeof TOPIC,
					x: d * 240,
					y: next.length * 56,
					props: {
						w: 160,
						h: 44,
						text: `n${d}.${next.length}`,
						parentTopicId: parentId as string,
						depth: d,
					},
				})
				if (withArrows) {
					const arrowId = createShapeId()
					shapes.push({ id: arrowId, type: 'arrow' as const, x: 0, y: 0 })
					bindings.push(
						{
							fromId: arrowId,
							toId: parentId,
							type: 'arrow',
							props: { terminal: 'start', normalizedAnchor: { x: 0.5, y: 0.5 }, isExact: false, isPrecise: false },
						},
						{
							fromId: arrowId,
							toId: id,
							type: 'arrow',
							props: { terminal: 'end', normalizedAnchor: { x: 0.5, y: 0.5 }, isExact: false, isPrecise: false },
						}
					)
				}
				next.push(id)
			}
		}
		frontier = next
	}

	editor.run(
		() => {
			editor.selectAll()
			editor.deleteShapes(editor.getSelectedShapeIds())
			editor.createShapes(shapes)
			if (bindings.length) editor.createBindings(bindings)
		},
		{ history: 'ignore' }
	)
	return performance.now() - t0
}

/** Auto-layout through ELK mrtree. */
export async function layoutMindmap(editor: Editor, direction: 'RIGHT' | 'DOWN' = 'RIGHT') {
	const topics = getTopics(editor)
	if (topics.length === 0) return { ms: 0, nodes: 0 }

	const byId = new Map(topics.map((t) => [t.id as string, t]))
	const edges = topics
		.filter((t) => t.props.parentTopicId && byId.has(t.props.parentTopicId))
		.map((t, i) => ({ id: `e${i}`, sources: [t.props.parentTopicId!], targets: [t.id as string] }))

	const t0 = performance.now()
	const res = await elk.layout({
		id: 'root',
		layoutOptions: {
			'elk.algorithm': 'mrtree',
			'elk.direction': direction,
			'elk.spacing.nodeNode': '28',
			'elk.mrtree.spacing.nodeNode': '28',
		},
		children: topics.map((t) => ({ id: t.id as string, width: t.props.w, height: t.props.h })),
		edges,
	})
	const elkMs = performance.now() - t0

	const updates = (res.children ?? []).map((c) => ({
		id: c.id as TLShapeId,
		type: TOPIC as typeof TOPIC,
		x: c.x ?? 0,
		y: c.y ?? 0,
	}))

	const t1 = performance.now()
	editor.run(() => {
		editor.markHistoryStoppingPoint('layout')
		editor.updateShapes(updates)
	})
	const applyMs = performance.now() - t1

	return { ms: elkMs, applyMs, nodes: topics.length }
}
