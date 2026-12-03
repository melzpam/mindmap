import assert from 'node:assert/strict'
import { test } from 'node:test'
import { retitle, Store, titleOf, type StorageLike } from '../src/store.ts'

/**
 * Хранилище проверяется на подставном localStorage: обычная карта строк.
 * Это и есть весь его внешний мир, поэтому браузер здесь не нужен.
 */
function fake(): StorageLike & { map: Map<string, string> } {
	const map = new Map<string, string>()
	return {
		map,
		getItem: (k) => map.get(k) ?? null,
		setItem: (k, v) => void map.set(k, v),
		removeItem: (k) => void map.delete(k),
	}
}

test('заголовок берётся из первой строки-заголовка', () => {
	assert.equal(titleOf('# Запуск проекта\n\n## Карта\n'), 'Запуск проекта')
	assert.equal(titleOf('\n\n### Третий уровень тоже заголовок\n'), 'Третий уровень тоже заголовок')
})

test('заголовок: без решётки берётся первая живая строка', () => {
	assert.equal(titleOf('\n\n- Продукт\n  - Что решаем\n'), 'Продукт')
	assert.equal(titleOf('   \n\n'), 'Без названия')
})

test('переименование правит сам текст, а не метку рядом', () => {
	// Иначе список показывал бы одно, а документ начинался с другого.
	assert.equal(retitle('# Было\n\n- узел\n', 'Стало'), '# Стало\n\n- узел\n')
	assert.equal(titleOf(retitle('- узел\n', 'Новый')), 'Новый')
	// Уровень заголовка не меняется: он мог быть выбран осознанно.
	assert.equal(retitle('## Было\n', 'Стало'), '## Стало\n')
})

test('документ создаётся, читается и переживает перезапуск', () => {
	const io = fake()
	const a = new Store(io)
	const id = a.create('# Карта\n\n- узел\n')
	a.setCurrent(id)

	const b = new Store(io)
	assert.equal(b.lib.current, id)
	assert.equal(b.text(id), '# Карта\n\n- узел\n')
	assert.equal(b.lib.docs[0]!.title, 'Карта')
})

test('запись обновляет заголовок в списке', () => {
	const s = new Store(fake())
	const id = s.create('# Было\n')
	s.write(id, '# Стало\n')
	assert.equal(s.lib.docs[0]!.title, 'Стало')
})

test('проекты: документ переносится, пустой проект остаётся', () => {
	const s = new Store(fake())
	const p = s.addProject('Запуск')
	const id = s.create('# Карта\n')
	s.move(id, p)

	const g = s.groups()
	assert.equal(g.length, 1)
	assert.equal(g[0]!.project!.name, 'Запуск')
	assert.deepEqual(g[0]!.docs.map((d) => d.id), [id])
})

test('проекты: удаление проекта не уносит документы', () => {
	// Удаляют группировку, а не работу: документы возвращаются в общий список.
	const s = new Store(fake())
	const p = s.addProject('Запуск')
	const id = s.create('# Карта\n', p)
	s.removeProject(p)

	assert.equal(s.lib.docs.length, 1)
	assert.equal(s.text(id), '# Карта\n')
	const g = s.groups()
	assert.equal(g.length, 1)
	assert.equal(g[0]!.project, null)
})

test('группы: внутри проекта сверху то, что правили последним', () => {
	const s = new Store(fake())
	const p = s.addProject('Запуск')
	const old = s.create('# Старый\n', p)
	const fresh = s.create('# Свежий\n', p)
	s.lib.docs.find((d) => d.id === old)!.updated = 1
	s.lib.docs.find((d) => d.id === fresh)!.updated = 2

	assert.deepEqual(s.groups()[0]!.docs.map((d) => d.id), [fresh, old])
})

test('документ из пропавшего проекта не теряется из списка', () => {
	// Индекс мог прийти от старой версии или из рук пользователя.
	const io = fake()
	io.setItem(
		'mm-lib',
		JSON.stringify({ docs: [{ id: 'd1', title: 'Карта', project: 'нет-такого', updated: 1 }], projects: [], current: 'd1' })
	)
	const s = new Store(io)
	assert.deepEqual(s.groups()[0]!.docs.map((d) => d.id), ['d1'])
})

test('битый индекс не роняет библиотеку', () => {
	const io = fake()
	io.setItem('mm-lib', '{не json')
	const s = new Store(io)
	assert.deepEqual(s.lib.docs, [])
	assert.doesNotThrow(() => s.create('# Новый\n'))
})

test('хранилище без записи работает в памяти', () => {
	// Приватное окно и переполненная квота бросают на setItem; холст от этого
	// падать не должен.
	const io: StorageLike = {
		getItem: () => null,
		setItem: () => {
			throw new Error('QuotaExceededError')
		},
		removeItem: () => {},
	}
	const s = new Store(io)
	let id = ''
	assert.doesNotThrow(() => {
		id = s.create('# Новый\n')
	})
	assert.equal(s.lib.docs.length, 1)
	assert.equal(s.lib.docs[0]!.id, id)
})

test('удаление документа переводит текущий на соседний', () => {
	const s = new Store(fake())
	const a = s.create('# Первый\n')
	const b = s.create('# Второй\n')
	s.setCurrent(b)
	s.remove(b)
	assert.equal(s.lib.current, a)
	assert.equal(s.text(b), '')
})

test('дубликат ложится в тот же проект и не делит текст с оригиналом', () => {
	const s = new Store(fake())
	const p = s.addProject('Запуск')
	const a = s.create('# Карта\n', p)
	const b = s.duplicate(a)
	s.write(b, '# Копия\n')

	assert.notEqual(a, b)
	assert.equal(s.lib.docs.find((d) => d.id === b)!.project, p)
	assert.equal(s.text(a), '# Карта\n')
})

/** Хранилище, которому можно в любой момент запретить запись. */
function brittle(): StorageLike & { full: boolean } {
	const map = new Map<string, string>()
	const io = {
		full: false,
		getItem: (k: string) => map.get(k) ?? null,
		setItem: (k: string, v: string) => {
			if (io.full) throw new Error('QuotaExceededError')
			map.set(k, v)
		},
		removeItem: (k: string) => void map.delete(k),
	}
	return io
}

test('о сорвавшейся записи говорят один раз, а не на каждую правку', () => {
	// Молчать нельзя: человек правит документ, который уже не сохраняется.
	// Но и говорить на каждую букву нельзя — сообщение сыпалось бы потоком.
	const io = brittle()
	const s = new Store(io)
	const id = s.create('# Карта\n')
	let said = 0
	s.onStuck = () => void said++

	assert.equal(s.live, true)
	io.full = true
	s.write(id, '# Карта и узел\n')
	assert.equal(said, 1)
	assert.equal(s.live, false)

	s.write(id, '# Карта и два узла\n')
	s.write(id, '# И три\n')
	assert.equal(said, 1, 'повторные срывы молчат — состояние не менялось')
})

test('наладившаяся запись возвращает хранилище в строй, и следующий срыв объявят заново', () => {
	const io = brittle()
	const s = new Store(io)
	const id = s.create('# Карта\n')
	let said = 0
	s.onStuck = () => void said++

	io.full = true
	s.write(id, '# Раз\n')
	assert.equal(said, 1)

	io.full = false
	s.write(id, '# Два\n')
	assert.equal(s.live, true)
	assert.equal(s.text(id), '# Два\n', 'запись снова доходит до хранилища')

	io.full = true
	s.write(id, '# Три\n')
	assert.equal(said, 2)
})

test('срыв на запуске виден по `live`, когда сообщить ещё некуда', () => {
	// Первый запуск пишет в хранилище пример — до того, как есть сводка,
	// в которой показывают сообщения. Поэтому приложение сначала спрашивает.
	const io = brittle()
	io.full = true
	const s = new Store(io)
	s.create('# Пример\n')
	assert.equal(s.live, false)
})
