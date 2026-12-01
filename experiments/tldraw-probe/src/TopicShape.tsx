import {
	Geometry2d,
	HTMLContainer,
	RecordProps,
	Rectangle2d,
	ShapeUtil,
	T,
	TLResizeInfo,
	TLShape,
	resizeBox,
} from 'tldraw'

export const TOPIC = 'topic'

declare module 'tldraw' {
	export interface TLGlobalShapePropsMap {
		[TOPIC]: {
			w: number
			h: number
			text: string
			parentTopicId: string | null
			depth: number
		}
	}
}

export type TopicShape = TLShape<typeof TOPIC>

const PALETTE = ['#7c5cff', '#3b7cd7', '#2aa39a', '#c9823c', '#b4566f', '#5a6a85']

export class TopicShapeUtil extends ShapeUtil<TopicShape> {
	static override type = TOPIC
	static override props: RecordProps<TopicShape> = {
		w: T.number,
		h: T.number,
		text: T.string,
		parentTopicId: T.string.nullable(),
		depth: T.number,
	}

	getDefaultProps(): TopicShape['props'] {
		return { w: 160, h: 44, text: 'Topic', parentTopicId: null, depth: 0 }
	}

	override canEdit() {
		return false
	}
	override canResize() {
		return true
	}

	getGeometry(shape: TopicShape): Geometry2d {
		return new Rectangle2d({ width: shape.props.w, height: shape.props.h, isFilled: true })
	}

	override onResize(shape: TopicShape, info: TLResizeInfo<TopicShape>) {
		return resizeBox(shape, info)
	}

	component(shape: TopicShape) {
		const color = PALETTE[shape.props.depth % PALETTE.length]
		return (
			<HTMLContainer
				style={{
					width: shape.props.w,
					height: shape.props.h,
					background: shape.props.depth === 0 ? color : '#ffffff',
					color: shape.props.depth === 0 ? '#fff' : '#1b1f26',
					border: `2px solid ${color}`,
					borderRadius: 10,
					display: 'flex',
					alignItems: 'center',
					justifyContent: 'center',
					fontFamily: 'Inter, system-ui, sans-serif',
					fontSize: 14,
					fontWeight: shape.props.depth === 0 ? 600 : 400,
					padding: '0 10px',
					boxSizing: 'border-box',
					overflow: 'hidden',
					whiteSpace: 'nowrap',
					pointerEvents: 'all',
				}}
			>
				{shape.props.text}
			</HTMLContainer>
		)
	}

	getIndicatorPath(shape: TopicShape) {
		const p = new Path2D()
		p.roundRect(0, 0, shape.props.w, shape.props.h, 10)
		return p
	}
}
