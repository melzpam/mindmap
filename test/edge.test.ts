import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EDGE, edgePull, edgeRate, edgeStep } from '../src/edge.ts'

/*
 * Холст в окне 1440 × 900 с панелью документов слева: кромка выделения
 * проходит по краю холста, то есть на 240, а не на нуле.
 */
const host = { x: 240, y: 0, w: 1200, h: 900 }
const mid = { x: host.x + host.w / 2, y: host.y + host.h / 2 }
/** Полный ход: задержка и разгон позади, кадр ровно 60 Гц. */
const full = (pull: { x: number; y: number }, rect = host) => edgeStep(pull, 1000, EDGE.frame, rect)

test('полоса считается от кромки холста, а в середине тяги нет', () => {
	assert.deepEqual(edgePull(mid, host), { x: 0, y: 0 })
	// Левая кромка: на ней — полная тяга вправо, на границе полосы — нуля.
	assert.equal(edgePull({ x: 240, y: mid.y }, host).x, 1)
	assert.equal(edgePull({ x: 244, y: mid.y }, host).x, 0.5)
	assert.equal(edgePull({ x: 248, y: mid.y }, host).x, 0)
	// Панель документов занимает полосу 0…240, и внутри неё холст не едет:
	// до прокрутки у края эти 8 пикселей были её, и такими остались.
	assert.equal(edgePull({ x: 236, y: mid.y }, host).x, 1)
	// Правая и нижняя кромки тянут в минус, то есть содержимое влево и вверх.
	assert.equal(edgePull({ x: 1440, y: mid.y }, host).x, -1)
	assert.equal(edgePull({ x: 1436, y: mid.y }, host).x, -0.5)
	assert.equal(edgePull({ x: mid.x, y: 900 }, host).y, -1)
	assert.equal(edgePull({ x: mid.x, y: 0 }, host).y, 1)
})

test('под палец полоса шире: 12 пикселей вместо 8', () => {
	assert.equal(edgePull({ x: 246, y: mid.y }, host, true).x, 0.5)
	assert.equal(edgePull({ x: 251, y: mid.y }, host).x, 0)
	assert.ok(edgePull({ x: 251, y: mid.y }, host, true).x > 0)
	assert.equal(edgePull({ x: 252, y: mid.y }, host, true).x, 0)
})

test('первые 200 мс у кромки холст стоит, потом разгоняется кубически', () => {
	assert.equal(edgeRate(0), 0)
	assert.equal(edgeRate(199), 0)
	assert.equal(edgeRate(EDGE.delay), 0)
	// Середина разгона — не половина скорости, а восьмая: easeInCubic.
	assert.equal(edgeRate(300), 0.125)
	assert.equal(edgeRate(EDGE.delay + EDGE.ramp), 1)
	assert.equal(edgeRate(5000), 1)
	// Пока разгон нулевой, шага нет вовсе — даже у самой кромки.
	assert.deepEqual(edgeStep({ x: 1, y: 0 }, 100, EDGE.frame, host), { dx: 0, dy: 0 })
})

test('на полном ходу — 25 пикселей за кадр 60 Гц, вполовину ближе к полосе', () => {
	assert.equal(full({ x: 1, y: 0 }).dx, 25)
	assert.equal(full({ x: -1, y: 0 }).dx, -25)
	assert.equal(full({ x: 0, y: 0.5 }).dy, 12.5)
	// Угол тянет по обеим осям сразу, и ровно по диагонали.
	const corner = edgePull({ x: host.x, y: host.y }, host)
	const d = full(corner)
	assert.deepEqual(d, { dx: 25, dy: 25 })
})

test('частота кадров ничего не меняет: за секунду уезжает одно и то же', () => {
	// 120 Гц — вдвое чаще и вдвое короче шаг. Без этой поправки холст на таком
	// дисплее уезжал бы вдвое быстрее.
	assert.equal(edgeStep({ x: 1, y: 0 }, 1000, EDGE.frame / 2, host).dx, 12.5)
	const hz60 = full({ x: 1, y: 0 }).dx * 60
	const hz120 = edgeStep({ x: 1, y: 0 }, 1000, EDGE.frame / 2, host).dx * 120
	assert.equal(hz60, hz120)
	assert.equal(Math.round(hz60), 1500)
})

test('свёрнутая вкладка не отрабатывает пропущенные секунды одним прыжком', () => {
	const jump = edgeStep({ x: 1, y: 0 }, 1000, 5000, host).dx
	assert.equal(jump, EDGE.speed * EDGE.jump)
	assert.ok(jump < 5000 / EDGE.frame)
	// Назад время тоже не идёт: отрицательный `elapsed` — это просто ноль.
	assert.equal(edgeStep({ x: 1, y: 0 }, 1000, -50, host).dx, 0)
})

test('на телефоне те же пиксели — это дальше, и холст едет медленнее', () => {
	const phone = { x: 0, y: 0, w: 375, h: 812 }
	assert.equal(full({ x: 1, y: 0 }, phone).dx, EDGE.speed * EDGE.slow)
	// Ноутбук 1600 × 900 телефоном не считается, хотя по высоте тоже меньше
	// тысячи: смотрим на бóльшую сторону.
	assert.equal(full({ x: 1, y: 0 }, { x: 0, y: 0, w: 1600, h: 900 }).dx, EDGE.speed)
})
