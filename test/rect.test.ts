import assert from 'node:assert/strict'
import { test } from 'node:test'
import { union } from '../src/rect.ts'
import type { Rect } from '../src/types.ts'

const r = (x: number, y: number, w = 100, h = 40): Rect => ({ x, y, w, h })

test('общий прямоугольник накрывает все переданные', () => {
	assert.equal(union([]), null)
	assert.deepEqual(union([r(10, 10, 20, 20), r(100, 50, 10, 10)]), { x: 10, y: 10, w: 100, h: 50 })
})

test('общий прямоугольник одного — он сам', () => {
	assert.deepEqual(union([r(-40, 12, 30, 7)]), { x: -40, y: 12, w: 30, h: 7 })
})

test('вложенный прямоугольник ничего не добавляет', () => {
	assert.deepEqual(union([r(0, 0, 100, 100), r(20, 20, 10, 10)]), { x: 0, y: 0, w: 100, h: 100 })
})
