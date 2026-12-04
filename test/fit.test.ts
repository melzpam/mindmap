import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FIT_FLOOR, FIT_STEPS, FIT_TOP, fitSize, type Size } from '../src/layout/fit.ts'
import { STICKY_SIZES } from '../src/layout/sticky.ts'

/**
 * Поддельный замерщик: считает, сколько строк займёт текст при этом кегле,
 * по ширине коробки, и возвращает высоту. Браузерной обёртки он не повторяет
 * и не должен — проверяется не она, а спуск по лестнице.
 */
const paper = (chars: number, width: number) => {
	const calls: number[] = []
	const height = (s: Size) => {
		calls.push(s.fs)
		// Полширины кегля на знак — грубо, но монотонно, а больше от замера
		// подбору ничего и не нужно.
		return Math.ceil((chars * s.fs * 0.5) / width) * s.lh
	}
	return { height, calls }
}

test('короткому тексту достаётся верхняя ступень, и замер всего один', () => {
	const p = paper(6, 240)
	const s = fitSize(240, p.height)
	assert.equal(s.fs, FIT_TOP)
	assert.deepEqual(p.calls, [FIT_TOP])
})

test('кегль спускается, пока текст не влезет в коробку', () => {
	const p = paper(300, 240)
	const s = fitSize(240, p.height)
	// По арифметике поддельного замерщика 300 знаков дают 612 пикселей на 27,
	// 392 на 21, 288 на 18 и 200 на 15 — первая влезшая ступень и есть ответ.
	assert.equal(s.fs, 15)
	// Меряется каждая ступень сверху вниз, ни одна дважды, и ниже найденной
	// не меряется ни одна: поиск останавливается на первой подошедшей.
	assert.deepEqual(p.calls, [27, 21, 18, 15])
})

test('ниже пола кегль не опускается, и сам пол не меряется', () => {
	const p = paper(4000, 240)
	const s = fitSize(240, p.height)
	assert.deepEqual(s, FIT_FLOOR)
	assert.equal(s.fs, 13)
	// Замеров ровно на одну меньше, чем ступеней: пол возвращается без него.
	assert.equal(p.calls.length, FIT_STEPS.length - 1)
	assert.ok(!p.calls.includes(FIT_FLOOR.fs))
})

test('текст ровно по коробке считается влезшим', () => {
	// Высота 240 при 240 — это «влезло»: предел включительный, иначе текст,
	// набранный точно в размер, уезжал бы на ступень вниз без причины.
	const s = fitSize(240, (step) => (step.fs === FIT_TOP ? 240 : 0))
	assert.equal(s.fs, FIT_TOP)
})

test('ступени автоподбора — из общей шкалы, сверху вниз, и крупнее 27 среди них нет', () => {
	assert.deepEqual(
		FIT_STEPS.map((s) => s.fs),
		[27, 21, 18, 15, 13]
	)
	// Каждая ступень — та же пара кегль/интерлиньяж, что в шкале: автоподбор
	// не заводит своих размеров, иначе `size=` и подобранный кегль разошлись бы.
	for (const s of FIT_STEPS) assert.ok(STICKY_SIZES.some((x) => x.fs === s.fs && x.lh === s.lh), `${s.fs}`)
	// 36 в шкале есть, но подбор до него не поднимается: только рукой.
	assert.ok(STICKY_SIZES.some((s) => s.fs === 36))
	assert.ok(!FIT_STEPS.some((s) => s.fs === 36))
})
