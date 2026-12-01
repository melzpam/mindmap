import { StrictMode, useCallback, useRef, useState } from 'react'
import { createRoot as createReactRoot } from 'react-dom/client'
import { Editor, Tldraw, TLUiOverrides } from 'tldraw'
import 'tldraw/tldraw.css'
import { TOPIC, TopicShape, TopicShapeUtil } from './TopicShape'
import { addTopic, createRoot, generateTree, getTopics, layoutMindmap } from './mindmap'

const shapeUtils = [TopicShapeUtil]

const overrides: TLUiOverrides = {}

/** Прогон камеры на N секунд с замером кадров. */
function runCameraBenchmark(editor: Editor, seconds = 4) {
	return new Promise<{ fps: number; p95: number; frames: number }>((resolve) => {
		const frames: number[] = []
		const start = performance.now()
		let last = start
		const cam0 = editor.getCamera()

		const step = () => {
			const now = performance.now()
			frames.push(now - last)
			last = now
			const t = (now - start) / 1000
			if (t >= seconds) {
				editor.setCamera(cam0, { immediate: true })
				const sorted = [...frames].sort((a, b) => a - b)
				const total = frames.reduce((a, b) => a + b, 0)
				resolve({
					fps: (frames.length / total) * 1000,
					p95: sorted[Math.floor(sorted.length * 0.95)] ?? 0,
					frames: frames.length,
				})
				return
			}
			// по кругу: панорама + лёгкий зум
			const r = 900
			editor.setCamera(
				{
					x: cam0.x + Math.cos(t * 1.6) * r,
					y: cam0.y + Math.sin(t * 1.6) * r,
					z: cam0.z * (1 + Math.sin(t * 0.9) * 0.25),
				},
				{ immediate: true }
			)
			requestAnimationFrame(step)
		}
		requestAnimationFrame(step)
	})
}

function Panel({ editor }: { editor: Editor }) {
	const [log, setLog] = useState<string[]>([])
	const [busy, setBusy] = useState(false)
	const say = useCallback((s: string) => setLog((l) => [s, ...l].slice(0, 14)), [])

	const counts = () => {
		const all = editor.getCurrentPageShapeIds().size
		const topics = getTopics(editor).length
		return { all, topics, arrows: all - topics }
	}

	const gen = async (breadth: number, depth: number) => {
		setBusy(true)
		await new Promise((r) => setTimeout(r, 10))
		const ms = generateTree(editor, breadth, depth)
		const c = counts()
		say(`сгенерировано ${c.topics} узлов + ${c.arrows} стрелок = ${c.all} шейпов за ${ms.toFixed(0)} мс`)
		setBusy(false)
	}

	const doLayout = async () => {
		setBusy(true)
		const r = await layoutMindmap(editor)
		say(`ELK mrtree: ${r.nodes} узлов, раскладка ${r.ms.toFixed(0)} мс, применение ${(r.applyMs ?? 0).toFixed(0)} мс`)
		editor.zoomToFit({ animation: { duration: 200 } })
		setBusy(false)
	}

	const bench = async () => {
		setBusy(true)
		const c = counts()
		editor.zoomToFit()
		await new Promise((r) => setTimeout(r, 300))
		const r = await runCameraBenchmark(editor, 4)
		const culled = editor.getCulledShapes().size
		say(
			`бенч @ ${c.all} шейпов: ${r.fps.toFixed(1)} fps, p95 кадра ${r.p95.toFixed(1)} мс, в кадре ~${c.all - culled}`
		)
		setBusy(false)
	}

	const reset = () => {
		editor.selectAll()
		editor.deleteShapes(editor.getSelectedShapeIds())
		const id = createRoot(editor, 'Root')
		editor.select(id)
		editor.zoomToFit()
		say('сброшено')
	}

	const btn: React.CSSProperties = {
		padding: '5px 9px',
		fontSize: 12,
		borderRadius: 6,
		border: '1px solid #d6d6dd',
		background: '#fff',
		cursor: 'pointer',
	}

	return (
		<div
			style={{
				position: 'absolute',
				top: 8,
				right: 8,
				zIndex: 1000,
				width: 330,
				padding: 12,
				borderRadius: 10,
				background: 'rgba(255,255,255,0.97)',
				border: '1px solid #e3e3e8',
				boxShadow: '0 6px 24px rgba(0,0,0,.12)',
				font: '12px/1.45 Inter, system-ui, sans-serif',
				pointerEvents: 'all',
			}}
			onPointerDown={(e) => e.stopPropagation()}
			onWheel={(e) => e.stopPropagation()}
		>
			<div style={{ fontWeight: 600, marginBottom: 8 }}>tldraw probe {busy ? '· работает…' : ''}</div>
			<div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
				<button style={btn} onClick={() => gen(4, 3)}>
					~85 узлов
				</button>
				<button style={btn} onClick={() => gen(5, 4)}>
					~780 узлов
				</button>
				<button style={btn} onClick={() => gen(7, 4)}>
					~2800 узлов
				</button>
				<button style={btn} onClick={() => gen(4, 6)}>
					~5460 узлов
				</button>
			</div>
			<div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
				<button style={btn} onClick={doLayout}>
					ELK раскладка
				</button>
				<button style={btn} onClick={bench}>
					Бенч камеры 4с
				</button>
				<button style={btn} onClick={reset}>
					Сброс
				</button>
			</div>
			<div style={{ color: '#666', marginBottom: 6 }}>
				Tab — дочерний узел · Enter — соседний
			</div>
			<div style={{ maxHeight: 220, overflow: 'auto', borderTop: '1px solid #eee', paddingTop: 6 }}>
				{log.map((l, i) => (
					<div key={i} style={{ color: i === 0 ? '#111' : '#777', marginBottom: 3 }}>
						{l}
					</div>
				))}
			</div>
		</div>
	)
}

export default function App() {
	const [editor, setEditor] = useState<Editor | null>(null)
	const bound = useRef(false)

	const onMount = (ed: Editor) => {
		setEditor(ed)
		if (bound.current) return
		bound.current = true

		const id = createRoot(ed, 'Root')
		ed.select(id)
		ed.zoomToFit()

		// клавиатура mind map
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== 'Tab' && e.key !== 'Enter') return
			const sel = ed.getOnlySelectedShape()
			if (!sel || sel.type !== TOPIC) return
			e.preventDefault()
			addTopic(ed, sel as TopicShape, e.key === 'Tab' ? 'child' : 'sibling')
		}
		window.addEventListener('keydown', onKey, { capture: true })
		;(window as any).ed = ed
	}

	return (
		<div style={{ position: 'fixed', inset: 0 }}>
			<Tldraw shapeUtils={shapeUtils} overrides={overrides} onMount={onMount} />
			{editor && <Panel editor={editor} />}
		</div>
	)
}

createReactRoot(document.getElementById('root')!).render(
	<StrictMode>
		<App />
	</StrictMode>
)
