import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { parseDoc, serializeBlock, serializeDoc, STICKY_H, STICKY_W } from '../src/md.ts'
import {
	sizeByCorner,
	STICKY_GAP,
	STICKY_SIZES,
	STICKY_TRIES,
	stepSize,
	stickySpot,
} from '../src/layout/sticky.ts'
import { FIT_FLOOR } from '../src/layout/fit.ts'
import { PALETTE, PALETTE_NAMES, STICKY_CONTRAST, stickySwatch } from '../src/palette.ts'

const doc = (...lines: string[]) => parseDoc(lines.join('\n'))
const norm = (t: string) => t.trim().replace(/[ \t]+$/gm, '')

const MARK = '> <!-- mm: kind=sticky color=plum at=1240,-320 w=280 -->'

test('цитата с меткой становится стикером', () => {
	const d = doc('# t', '', MARK, '> ### Маркетинг', '> 1. ASO, SEO')
	const b = d.blocks[0]!
	assert.equal(b.kind, 'sticky')
	assert.equal(b.color, 'plum')
	assert.deepEqual(b.at, { x: 1240, y: -320 })
	assert.equal(b.width, 280)
	assert.equal(b.nodes[0]!.text, '### Маркетинг\n1. ASO, SEO')
	// Имя блока берётся из заголовка тела: по нему стикер ищут в ⌘K.
	assert.equal(b.title, 'Маркетинг')
})

test('цитата без метки остаётся заметкой — это защита старых документов', () => {
	// Главный тест всей возможности: ни один уже написанный документ
	// не должен поменять смысла от того, что появились стикеры.
	const d = doc('# t', '', '- узел', '', '> просто цитата', '> вторая строка')
	assert.equal(d.blocks.length, 1)
	assert.equal(d.blocks[0]!.kind, 'mindmap')
	assert.match(d.blocks[0]!.note ?? '', /просто цитата/)
})

test('метка mm без kind=sticky не молчит', () => {
	const d = doc('# t', '', '> <!-- mm: color=plum -->', '> текст')
	assert.equal(d.blocks.length, 0)
	assert.ok(
		d.warnings.some((w) => w.includes('kind=sticky')),
		d.warnings.join('; ')
	)
})

test('стикер проходит круг без потерь', () => {
	const src = ['# t', '', MARK, '> ### Маркетинг', '>', '> 1. ASO, SEO', '>   вдвинутая строка'].join('\n')
	const once = serializeDoc(parseDoc(src))
	assert.equal(norm(once), norm(src))
	// Пустая строка внутри тела и отступ — часть текста, а не мусор.
	assert.match(once, /^>$/m)
	assert.match(once, /^>   вдвинутая строка$/m)
})

test('стикер без места встаёт в столбец, со местом — выпадает из него', () => {
	const d = doc('# t', '', '> <!-- mm: kind=sticky -->', '> где поставят')
	assert.equal(d.blocks[0]!.at, undefined)
	const e = doc('# t', '', '> <!-- mm: kind=sticky at=10,20 -->', '> своё место')
	assert.deepEqual(e.blocks[0]!.at, { x: 10, y: 20 })
})

test('ширина зажимается в разумные пределы', () => {
	const a = doc('# t', '', '> <!-- mm: kind=sticky w=1 -->', '> узкий')
	assert.equal(a.blocks[0]!.width, STICKY_W.min)
	const b = doc('# t', '', '> <!-- mm: kind=sticky w=9000 -->', '> широкий')
	assert.equal(b.blocks[0]!.width, STICKY_W.max)
})

test('кривые значения дают замечание, а не молчание', () => {
	const d = doc(
		'# t',
		'',
		'> <!-- mm: kind=sticky color=неизвестный at=право w=много h=низко size=99 bzzz=1 -->',
		'> тело'
	)
	const w = d.warnings.join('; ')
	for (const part of ['color=неизвестный', 'at=право', 'w=много', 'h=низко', 'size=99', 'bzzz']) {
		assert.ok(w.includes(part), `${part} не замечено: ${w}`)
	}
	// Но сам стикер при этом получился: одна опечатка не роняет блок.
	assert.equal(d.blocks[0]!.kind, 'sticky')
	assert.equal(d.blocks[0]!.color, '')
})

test('заголовок документа достаётся стикеру, если он есть', () => {
	const d = doc('# t', '', '## Смета', '', '> <!-- mm: kind=sticky -->', '> тело без заголовка')
	assert.equal(d.blocks[0]!.title, 'Смета')
	assert.ok(d.blocks[0]!.srcTitle >= 0)
})

test('имя стикера из длинной строки обрезается', () => {
	const long = 'слово '.repeat(20).trim()
	const d = doc('# t', '', '> <!-- mm: kind=sticky -->', `> ${long}`)
	assert.ok(d.blocks[0]!.title.length <= 41, d.blocks[0]!.title)
	assert.match(d.blocks[0]!.title, /…$/)
})

/*
 * Контраст по WCAG. Формула выписана здесь заново, а не взята из палитры:
 * мерить палитру её же арифметикой — значит проверять, что она равна себе.
 * Два независимых вывода одной формулы обязаны сойтись.
 */
const lum = (hex: string) => {
	const c = [0, 1, 2].map((i) => {
		const s = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255
		return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
	})
	return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!
}

const contrast = (a: string, b: string) => {
	const x = lum(a)
	const y = lum(b)
	return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

test('бумага стикера держит букву в каждом из десяти цветов', () => {
	for (const name of PALETTE_NAMES) {
		const sw = stickySwatch(name)
		const r = contrast(sw.fill, sw.ink)
		assert.ok(r >= STICKY_CONTRAST, `${name}: ${r.toFixed(2)} вместо ${STICKY_CONTRAST}`)
		// Тон при этом не потерян: он остаётся рядом с бумагой как сам тон —
		// по нему стикер узнаётся в палитре панели.
		assert.equal(sw.stroke, PALETTE[name]!.stroke)
	}
	// Чернила одни на все десять: это свойство листка, а не цвета.
	assert.equal(new Set(PALETTE_NAMES.map((n) => stickySwatch(n).ink)).size, 1)
	// Неизвестному цвету достаётся тон по умолчанию, а не пустота.
	assert.equal(stickySwatch('такого-нет').stroke, stickySwatch(undefined).stroke)
})

test('порог держится и для цвета, которого в палитре нет', () => {
	// Белый приходится затемнять, чёрный — оставить как есть, и ни тот,
	// ни другой не должен дать лист, на котором не видно букв.
	for (const hex of ['#ffffff', '#000000', '#ff0000', '#123456']) {
		const sw = stickySwatch(hex)
		const r = contrast(sw.fill, sw.ink)
		assert.ok(r >= STICKY_CONTRAST, `${hex}: ${r.toFixed(2)} вместо ${STICKY_CONTRAST}`)
	}
})

test('встроенный документ: метка читается, тело остаётся ссылкой', () => {
	const d = doc('# t', '', '> <!-- mm: kind=sticky embed=yes -->', '> [Идеи роста](идеи-роста.md)')
	const b = d.blocks[0]!
	assert.equal(b.embed, true)
	// В файле лежит ссылка, и только она: содержимое подставляется при показе.
	assert.equal(b.nodes[0]!.text, '[Идеи роста](идеи-роста.md)')
	// Имя — текст ссылки, а не её исходник со скобками.
	assert.equal(b.title, 'Идеи роста')
})

test('встроенный документ переживает круг', () => {
	const src = ['# t', '', '> <!-- mm: kind=sticky color=teal embed=yes -->', '> [План](план.md)'].join('\n')
	assert.equal(norm(serializeDoc(parseDoc(src))), norm(src))
})

test('embed=no — обычный стикер со ссылкой внутри', () => {
	const d = doc('# t', '', '> <!-- mm: kind=sticky embed=no -->', '> [План](план.md)')
	assert.equal(d.blocks[0]!.embed, false)
	// И сама запись «embed» тогда не пишет: умолчание не нуждается в записи.
	assert.ok(!serializeBlock(d.blocks[0]!).join('\n').includes('embed'))
	// Из файла слово при этом не вычёркивается: стикер не правили, а написали
	// его так руками — значит, так он и останется.
	assert.ok(serializeDoc(d).includes('embed=no'))
})

test('высота читается и зажимается теми же пределами, что раскладка', () => {
	const d = doc('# t', '', '> <!-- mm: kind=sticky w=240 h=300 -->', '> тело')
	assert.equal(d.blocks[0]!.height, 300)
	const low = doc('# t', '', '> <!-- mm: kind=sticky h=1 -->', '> тело')
	assert.equal(low.blocks[0]!.height, STICKY_H.min)
	// Верхний предел — тот же, которым раскладка режет высоту по тексту:
	// запись, которую раскладка тут же урежет, была бы неправдой в файле.
	const high = doc('# t', '', '> <!-- mm: kind=sticky h=9000 -->', '> тело')
	assert.equal(high.blocks[0]!.height, STICKY_H.max)
	// Без записи высоты нет: её считает текст.
	assert.equal(doc('# t', '', '> <!-- mm: kind=sticky -->', '> тело').blocks[0]!.height, undefined)
})

test('у листка со встроенным документом потолок высоты свой', () => {
	// Предпросмотр чужого файла не растёт до полотна: ему хватит прежних 400.
	const d = doc('# t', '', '> <!-- mm: kind=sticky embed=yes h=900 -->', '> [План](план.md)')
	assert.equal(d.blocks[0]!.height, STICKY_H.embed)
	// Порядок записей в метке свободный: `embed=` после `h=` значит то же,
	// что и до него, — иначе потолок зависел бы от того, как человек печатал.
	const back = doc('# t', '', '> <!-- mm: kind=sticky h=900 embed=yes -->', '> [План](план.md)')
	assert.equal(back.blocks[0]!.height, STICKY_H.embed)
	// А обычному листку те же 900 достаются целиком: его потолок вчетверо выше.
	const plain = doc('# t', '', '> <!-- mm: kind=sticky h=900 -->', '> тело')
	assert.equal(plain.blocks[0]!.height, 900)
	assert.ok(STICKY_H.max > STICKY_H.embed)
})

test('кегль берётся только из шкалы', () => {
	for (const { fs } of STICKY_SIZES) {
		const d = doc('# t', '', `> <!-- mm: kind=sticky size=${fs} -->`, '> тело')
		assert.equal(d.blocks[0]!.size, fs, `ступень ${fs} не принята`)
	}
	// Между ступенями — не кегль, а опечатка: 20 похоже на 21 и на 18 сразу.
	const off = doc('# t', '', '> <!-- mm: kind=sticky size=20 -->', '> тело')
	assert.equal(off.blocks[0]!.size, undefined)
	assert.ok(off.warnings.some((w) => w.includes('size=20')), off.warnings.join('; '))
})

test('size=auto — это отсутствие кегля, но слово из файла не вычёркивается', () => {
	const src = ['# t', '', '> <!-- mm: kind=sticky size=auto -->', '> тело'].join('\n')
	const d = parseDoc(src)
	assert.equal(d.blocks[0]!.size, undefined)
	assert.equal(d.warnings.length, 0, d.warnings.join('; '))
	// Сам блок не трогали — значит, в файл он возвращается строкой из файла,
	// как и `embed=no`.
	assert.ok(serializeDoc(d).includes('size=auto'))
	// А собранный заново — без записи: умолчание не нуждается в ней.
	assert.ok(!serializeBlock(d.blocks[0]!).join('\n').includes('size='))
})

test('высота и кегль проходят круг', () => {
	const src = [
		'# t',
		'',
		'> <!-- mm: kind=sticky color=plum at=10,20 w=240 h=240 size=21 -->',
		'> ### Смета',
	].join('\n')
	assert.equal(norm(serializeDoc(parseDoc(src))), norm(src))
	// Порядок записи тоже закреплён: размер идёт за местом, кегль — за размером.
	const b = parseDoc(src).blocks[0]!
	assert.equal(
		serializeBlock(b)[0],
		'> <!-- mm: kind=sticky color=plum at=10,20 w=240 h=240 size=21 -->'
	)
})

test('кегль шагает по шкале и за её краями стоит', () => {
	assert.equal(stepSize(18, 1), 21)
	assert.equal(stepSize(18, -1), 15)
	// Края: шкала кончается, кнопка остаётся — и ничего не портит.
	assert.equal(stepSize(36, 1), 36)
	assert.equal(stepSize(13, -1), 13)
	// Шаг больше одного тоже по шкале, а не арифметикой по пикселям.
	assert.equal(stepSize(13, 2), 18)
})

test('шаг считается от ближайшей ступени, даже если кегль не с шкалы', () => {
	// Кегль приходит с экрана: там мог стоять и подобранный, и, когда-нибудь,
	// чужой. Ближайшая к 14 — 13 (разница 1 против 1 у 15 — берётся первая
	// в шкале), и «крупнее» от неё — 15.
	assert.equal(stepSize(14, 1), 15)
	assert.equal(stepSize(16, 1), 18)
	assert.equal(stepSize(16, -1), 13)
	// Запредельное число не ломает поиск: ближайшая ступень — крайняя.
	assert.equal(stepSize(900, -1), 27)
	assert.equal(stepSize(0, 1), 15)
})

test('ширина шагом ровно приходит на пол, а не упирается в него зажимом', () => {
	// Главное про шаг 48: от умолчания он ведёт на пол без промаха, и
	// нажатие «уже» у пола — это настоящее нажатие, а не зажим.
	const steps = (STICKY_W.def - STICKY_W.min) / STICKY_W.step
	assert.equal(steps, 4)
	assert.equal(Number.isInteger(steps), true)
	// И вверх шаг тоже ложится на потолок: 240 + 48 × 10 = 720.
	assert.equal((STICKY_W.max - STICKY_W.def) % STICKY_W.step, 0)
	// Зазор до соседа — тот же шаг, поделённый надвое: 24 и 48 это одна сетка.
	assert.equal(STICKY_W.step, STICKY_GAP * 2)
})

test('стилевое умолчание кегля совпадает с полом шкалы', () => {
	// На это умолчание опирается панель: у листка без коробки кегля в DOM
	// нет, и «на ступень крупнее» считается от пола. Если в style.css
	// появится другое число, шаг пойдёт не от того, что видно.
	const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8')
	const m = /--sfs,\s*(\d+)px/.exec(css)
	assert.ok(m, 'в style.css не найдено умолчание --sfs')
	assert.equal(Number(m![1]), FIT_FLOOR.fs)
})

test('удалённый листок уходит из файла целиком, без пустой цитаты', () => {
	// Удаляли листок раньше по узлу, а узел у него один и есть весь блок:
	// в файле оставалась метка с пустым телом, и разбор возвращал пустую
	// бумагу, которую уже нечем было выделить.
	const src = [
		'# t',
		'',
		'> <!-- mm: kind=sticky at=0,0 -->',
		'> Первый',
		'',
		'> <!-- mm: kind=sticky at=300,0 -->',
		'> Второй',
		'',
	].join('\n')
	const d = parseDoc(src)
	const out = serializeDoc(d, d.blocks[0]!)
	assert.ok(!out.includes('Первый'), out)
	assert.ok(out.includes('Второй'), out)
	assert.equal((out.match(/kind=sticky/g) ?? []).length, 1)
	// Ни метки, ни осиротевшей строки цитаты.
	assert.ok(!/^>\s*$/m.test(out), JSON.stringify(out))
	// Списком — так уходит выделение из нескольких листков разом.
	const both = serializeDoc(d, d.blocks)
	assert.ok(!both.includes('kind=sticky'), JSON.stringify(both))
	assert.equal(parseDoc(both).blocks.length, 0)
})

test('поля листка — доля ширины, с полом и потолком из их кода', () => {
	// Числа не наши: `Wjt=.06, Gjt=4, Kjt=20` (раздел 10 разбора). Само
	// правило считает браузер — поле это функция от ширины, а ширина уже
	// лежит в стилях переменной, — поэтому проверяется запись в style.css
	// и сразу арифметика на краях, ради которых долю и взяли.
	const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8')
	const m = /--sticky-pad:\s*clamp\(\s*(\d+)px\s*,\s*calc\(\s*var\(--sw[^)]*\)\s*\*\s*([\d.]+)\s*\)\s*,\s*(\d+)px\s*\)/.exec(css)
	assert.ok(m, 'в style.css не найдено правило полей')
	const [lo, k, hi] = [Number(m![1]), Number(m![2]), Number(m![3])]
	assert.deepEqual([lo, k, hi], [4, 0.06, 20])
	const pad = (w: number) => Math.min(hi, Math.max(lo, w * k))
	// Пол ширины — и пол полей: лист в 48 пикселей ими не съедается.
	assert.equal(pad(STICKY_W.min), lo)
	// Умолчание — 14,4 пикселя: доля, а не прежние 12 / 14. Сравнение
	// до десятых: 240 × 0.06 в двоичной дроби даёт 14,399999999999999,
	// и столько же насчитает браузер — округляет здесь не правило, а запись.
	assert.equal(pad(STICKY_W.def).toFixed(1), '14.4')
	// Потолок наступает там же, где у них, — около 333.
	assert.ok(pad(333) < hi)
	assert.equal(pad(334), hi)
	assert.equal(pad(STICKY_W.max), hi)
	// И поля никогда не съедают лист целиком: даже на полу остаётся место
	// под слово — ради этого пол ширины и равен 48.
	assert.ok(STICKY_W.min - 2 * pad(STICKY_W.min) >= 40)
})

// ───────────────────────────── сосед по «плюсу» ─────────────────────────────

const SHEET = { x: 0, y: 0, w: 240, h: 240 }
const sq = (n = 240) => ({ w: n, h: n })

test('сосед встаёт через зазор и по той же оси', () => {
	// Четыре стороны — четыре разных места, и ни одно не наугад: вбок лист
	// отходит на свою ширину плюс зазор и держит верхнюю кромку, вверх и вниз —
	// на свою высоту плюс зазор и держит левую.
	const spot = (side: 't' | 'r' | 'b' | 'l') => stickySpot(SHEET, sq(), side, [])
	assert.deepEqual(spot('r'), { x: SHEET.w + STICKY_GAP, y: 0 })
	assert.deepEqual(spot('l'), { x: -(SHEET.w + STICKY_GAP), y: 0 })
	assert.deepEqual(spot('b'), { x: 0, y: SHEET.h + STICKY_GAP })
	assert.deepEqual(spot('t'), { x: 0, y: -(SHEET.h + STICKY_GAP) })
})

test('вверх и влево лист кладут за его собственный размер, а не за чужой', () => {
	// Исходный вытянут текстом до 600, новый будет 240: вниз зазор считается
	// от видимой кромки исходного, а вверх — от высоты нового, иначе снизу
	// у него осталась бы дыра в те самые 360 пикселей разницы.
	const tall = { x: 0, y: 0, w: 600, h: 600 }
	assert.deepEqual(stickySpot(tall, sq(), 'b', []), { x: 0, y: 624 })
	const up = stickySpot(tall, sq(), 't', [])
	assert.deepEqual(up, { x: 0, y: -264 })
	assert.equal(tall.y - (up.y + 240), STICKY_GAP)
	const left = stickySpot(tall, sq(), 'l', [])
	assert.equal(tall.x - (left.x + 240), STICKY_GAP)
})

test('занятое место сосед обходит шагом в зазор и не встаёт вплотную', () => {
	// Чужой лист стоит там, где сосед появился бы сам. Кандидат ползёт
	// шагом 24, пока не отойдёт от чужого хотя бы на зазор: 264 → 576.
	const other = { x: 300, y: 0, w: 240, h: 240 }
	const got = stickySpot(SHEET, sq(), 'r', [other])
	assert.deepEqual(got, { x: 576, y: 0 })
	assert.ok(got.x - (other.x + other.w) >= STICKY_GAP)
	// Шаг — зазор, поэтому место кратно ему от первого кандидата.
	assert.equal((got.x - (SHEET.w + STICKY_GAP)) % STICKY_GAP, 0)
})

test('ряд остаётся ровным: двое мешают, и третий встаёт за ними через зазор', () => {
	// Так растёт ряд, если «плюс» нажимать у первого листка. Первый сосед
	// встал на 264, второй на 528, и третьему остаётся 792 — ровно ещё один
	// шаг «ширина плюс зазор», а не «вплотную к последнему».
	const row = [
		{ x: 264, y: 0, w: 240, h: 240 },
		{ x: 528, y: 0, w: 240, h: 240 },
	]
	const got = stickySpot(SHEET, sq(), 'r', row)
	assert.deepEqual(got, { x: 792, y: 0 })
	assert.equal(got.x - (row[1]!.x + row[1]!.w), STICKY_GAP)
})

test('забитая ось не отменяет листок: после всех попыток он всё равно встаёт', () => {
	// Полоса, в которой свободного места нет вовсе. Листок появляется
	// на последнем проверенном месте: нажатие без ответа было бы хуже.
	const wall = [{ x: 250, y: -2000, w: 4000, h: 4000 }]
	const got = stickySpot(SHEET, sq(), 'r', wall)
	assert.equal(STICKY_TRIES, 45)
	assert.deepEqual(got, { x: SHEET.w + STICKY_GAP + STICKY_GAP * (STICKY_TRIES - 1), y: 0 })
})

test('шаг сетки держит числа листка, а не наоборот', () => {
	// Шаг 8 разбора: 24 выбрано не на глаз, а как общий делитель того, что
	// на холсте уже есть. Число живёт в `view.ts` — он тянет за собой DOM
	// и в тест не импортируется, поэтому читается текстом, как и поля
	// в `style.css` выше.
	const src = readFileSync(new URL('../src/view.ts', import.meta.url), 'utf8')
	const m = /export const GRID = (\d+)/.exec(src)
	assert.ok(m, 'в view.ts не найден шаг сетки')
	const grid = Number(m![1])
	// Зазор до соседа и есть шаг сетки: сосед по «плюсу» встаёт на точку сам.
	assert.equal(grid, STICKY_GAP)
	// И вся ширина листка кратна шагу — от пола до потолка, вместе с шагом
	// кнопок «уже / шире»: 240 = 10 × 24, 48 = 2 × 24, 720 = 30 × 24.
	for (const n of [STICKY_W.min, STICKY_W.def, STICKY_W.max, STICKY_W.step]) {
		assert.equal(n % grid, 0, String(n))
	}
	// Место соседа — «ширина плюс зазор», и оно тоже на сетке.
	assert.equal((STICKY_W.def + STICKY_GAP) % grid, 0)
	// Прежние 26 не держали ничего: прежний размер листка 260 на них ложился,
	// нынешний 240 — нет. Проверка на то, чтобы число не вернули молча.
	assert.notEqual(grid, 26)
})

/*
 * Размер за угол (разбор, раздел 8): тянут один угол, противоположный стоит,
 * пропорции свободны, пол 48 × 48. Лист взят на сетке: 120, 96 — точки шага 24.
 */
const sheet = { x: 120, y: 96, w: 240, h: 240 }
const lim = { wMin: STICKY_W.min, wMax: STICKY_W.max, hMin: STICKY_H.min, hMax: STICKY_H.max }

test('угол листка ведёт две стороны, противоположный угол стоит', () => {
	// Правый нижний на +100, +40. Пропорции не держатся: квадрат у листка —
	// это умолчание, а не правило.
	assert.deepEqual(sizeByCorner(sheet, 'br', { x: 460, y: 376 }, lim), { x: 120, y: 96, w: 340, h: 280 })
	// Левый верхний: подвижны левая и верхняя кромки, две другие стоят.
	const tl = sizeByCorner(sheet, 'tl', { x: 72, y: 120 }, lim)
	assert.deepEqual(tl, { x: 72, y: 120, w: 288, h: 216 })
	assert.equal(tl.x + tl.w, sheet.x + sheet.w)
	assert.equal(tl.y + tl.h, sheet.y + sheet.h)
	// Правый верхний ведёт верх и право: левая кромка и низ на месте.
	const tr = sizeByCorner(sheet, 'tr', { x: 456, y: 48 }, lim)
	assert.deepEqual(tr, { x: 120, y: 48, w: 336, h: 288 })
	// Левый нижний — зеркально.
	const bl = sizeByCorner(sheet, 'bl', { x: 24, y: 408 }, lim)
	assert.deepEqual(bl, { x: 24, y: 96, w: 336, h: 312 })
})

test('пол 48 × 48: угол, уведённый за противоположный, не тащит за собой лист', () => {
	// Тянем правый нижний далеко влево-вверх: коробка встала на пол, а левый
	// верхний угол не сдвинулся — ровно это и было замерено у них.
	assert.deepEqual(sizeByCorner(sheet, 'br', { x: -500, y: -500 }, lim), { x: 120, y: 96, w: 48, h: 48 })
	// И наоборот: пол держит неподвижным правый нижний угол.
	const tl = sizeByCorner(sheet, 'tl', { x: 1000, y: 1000 }, lim)
	assert.deepEqual(tl, { x: 312, y: 288, w: 48, h: 48 })
	assert.equal(tl.x + tl.w, sheet.x + sheet.w)
	assert.equal(tl.y + tl.h, sheet.y + sheet.h)
	assert.equal(lim.wMin, 48)
	assert.equal(lim.hMin, 48)
})

test('потолок у размера тот же, что у формата: лист не растёт мимо пределов', () => {
	const big = sizeByCorner(sheet, 'br', { x: 9000, y: 9000 }, lim)
	assert.deepEqual(big, { x: 120, y: 96, w: STICKY_W.max, h: STICKY_H.max })
	// У листка со встроенным документом высота вчетверо ниже — и ручка знает
	// про это тот же предел, которым раскладка останавливает рост.
	const embed = sizeByCorner(sheet, 'br', { x: 9000, y: 9000 }, { ...lim, hMax: STICKY_H.embed })
	assert.equal(embed.h, STICKY_H.embed)
	assert.equal(embed.h, 400)
})

test('дробь зума не сдвигает кромку, которой не касались', () => {
	// Мировая точка на зуме приходит дробной. Сторона округляется, а подвижный
	// край считается от неподвижного — поэтому правая кромка остаётся ровно
	// на 360, а не уезжает на десятую пикселя.
	const tl = sizeByCorner(sheet, 'tl', { x: 71.6, y: 119.4 }, lim)
	// Округляется сторона, а не точка: 288,4 и 216,6 дают 288 и 217, и от них
	// подвижный край встаёт на 72 и 119 — там, где сходится с неподвижным.
	assert.deepEqual(tl, { x: 72, y: 119, w: 288, h: 217 })
	assert.equal(tl.x + tl.w, 360)
	assert.equal(tl.y + tl.h, 336)
	assert.ok(Number.isInteger(tl.w) && Number.isInteger(tl.h))
})

test('предпросмотр соседа и само создание берут место одной функцией', () => {
	// `app.ts` без DOM не импортировать, поэтому читается текстом — тем же
	// приёмом, которым сверяется шаг сетки.
	const src = readFileSync(new URL('../src/app.ts', import.meta.url), 'utf8')
	// Правило места одно на двоих: `stickySpot` зовётся ровно из одного места.
	// Разойтись показу и нажатию можно только через второй вызов — его и нет.
	assert.equal(src.match(/stickySpot\(/g)?.length, 1)
	// И это место — `nextSheet`: объявление плюс два обращения, показ и создание.
	assert.match(src, /function nextSheet\(/)
	assert.equal(src.match(/\bnextSheet\(/g)?.length, 3)
})
