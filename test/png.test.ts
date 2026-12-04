import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CANVAS_SAFE, fitScale, PNG_SCALE, pngLadder } from '../src/export.ts'

/*
 * Выгрузка PNG упиралась в потолок канваса молча: браузер за ним не ругается,
 * а отдаёт пустую картинку. Числа здесь — с нашего демо-документа, замеренные
 * в браузере 3 декабря (docs/tldraw-canvas.md, раздел 3): SVG 5368 × 8508,
 * то есть 45,7 мегапикселя, а PNG вдвое — 182,7.
 */
const DEMO = { w: 5368, h: 8508 }

const px = (n: number, s: number) => Math.floor(n * s)
const fits = (w: number, h: number, s: number, limit = CANVAS_SAFE) =>
	px(w, s) <= limit.side && px(h, s) <= limit.side && px(w, s) * px(h, s) <= limit.area

test('демо-документ в двойном масштабе за потолок выходит, в подобранном — нет', () => {
	// То, что было: вдвое — и втрое выше потолка лучших браузеров.
	assert.ok(!fits(DEMO.w, DEMO.h, PNG_SCALE))
	assert.equal(px(DEMO.w, PNG_SCALE) * px(DEMO.h, PNG_SCALE) > 180e6, true)
	// То, что стало: подобранный масштаб влезает и по стороне, и по площади.
	const s = fitScale(DEMO.w, DEMO.h, PNG_SCALE)
	assert.ok(fits(DEMO.w, DEMO.h, s))
	// Площадь при этом использована почти вся: подбор не перестраховывается.
	assert.ok(px(DEMO.w, s) * px(DEMO.h, s) > CANVAS_SAFE.area * 0.99)
})

test('подбор упирается в ту преграду, которая ближе', () => {
	// Длинный и узкий лист ограничен стороной, а не площадью.
	const long = fitScale(400, 30000, 2)
	assert.equal(long, CANVAS_SAFE.side / 30000)
	// Широкий и ровный — площадью: сторона у него ещё в запасе.
	const wide = fitScale(6000, 6000, 2)
	assert.equal(Math.round(wide * 1e6) / 1e6, Math.round((4096 / 6000) * 1e6) / 1e6)
	assert.ok(wide < CANVAS_SAFE.side / 6000)
})

test('маленький холст подбор не трогает', () => {
	// Главное, чего нельзя: испортить картинку тем, кому потолок не мешает.
	assert.equal(fitScale(800, 600, PNG_SCALE), PNG_SCALE)
	assert.equal(pngLadder(800, 600, PNG_SCALE)[0], PNG_SCALE)
})

test('лестница масштабов спускается и кончается тем, что держит любой браузер', () => {
	const ladder = pngLadder(DEMO.w, DEMO.h, PNG_SCALE)
	// Первая ступень — как просили: Chromium наш канвас принимает, и портить
	// ему картинку ради чужого потолка не за что.
	assert.equal(ladder[0], PNG_SCALE)
	// Строго вниз, без повторов.
	for (let i = 1; i < ladder.length; i++) assert.ok(ladder[i]! < ladder[i - 1]!, String(ladder))
	// Последняя — та, что влезает в предел наверняка.
	assert.equal(ladder[ladder.length - 1], fitScale(DEMO.w, DEMO.h, PNG_SCALE))
	assert.ok(fits(DEMO.w, DEMO.h, ladder[ladder.length - 1]!))
	// Середина — один к одному: столько пикселей, сколько в самом SVG.
	assert.deepEqual(ladder.slice(0, 2), [2, 1])
})

test('у маленького холста лестница тоже есть — на случай упрямого браузера', () => {
	// Проба может не пройти и на скромном размере: канвас отдаёт память,
	// а не обещания. Тогда остаётся ступень пониже.
	const ladder = pngLadder(800, 600, PNG_SCALE)
	assert.ok(ladder.length >= 2, String(ladder))
	assert.deepEqual(ladder, [2, 1])
})
