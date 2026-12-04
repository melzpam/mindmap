import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FAVOURITES, retitle, Store, titleOf, type StorageLike } from '../src/store.ts'

/**
 * The store is checked against a stand-in localStorage: an ordinary map of strings.
 * That is its whole outer world, so no browser is needed here.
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

test('the title is taken from the first heading line', () => {
	assert.equal(titleOf('# Project launch\n\n## Map\n'), 'Project launch')
	assert.equal(titleOf('\n\n### The third level is a heading too\n'), 'The third level is a heading too')
})

test('the title: with no hash the first live line is taken', () => {
	assert.equal(titleOf('\n\n- Product\n  - What we solve\n'), 'Product')
	assert.equal(titleOf('   \n\n'), 'Untitled')
})

test('renaming edits the text itself, not a label beside it', () => {
	// Otherwise the list would show one thing and the document would begin with another.
	assert.equal(retitle('# Was\n\n- node\n', 'Became'), '# Became\n\n- node\n')
	assert.equal(titleOf(retitle('- node\n', 'New')), 'New')
	// The level of the heading does not change: it could have been chosen deliberately.
	assert.equal(retitle('## Was\n', 'Became'), '## Became\n')
})

test('a document is created, read and survives a restart', () => {
	const io = fake()
	const a = new Store(io)
	const id = a.create('# Map\n\n- node\n')
	a.setCurrent(id)

	const b = new Store(io)
	assert.equal(b.lib.current, id)
	assert.equal(b.text(id), '# Map\n\n- node\n')
	assert.equal(b.lib.docs[0]!.title, 'Map')
})

test('a write updates the title in the list', () => {
	const s = new Store(fake())
	const id = s.create('# Was\n')
	s.write(id, '# Became\n')
	assert.equal(s.lib.docs[0]!.title, 'Became')
})

test('projects: a document is moved over, an empty project stays', () => {
	const s = new Store(fake())
	const p = s.addProject('Launch')
	const id = s.create('# Map\n')
	s.move(id, p)

	const g = s.groups()
	assert.equal(g.length, 1)
	assert.equal(g[0]!.project!.name, 'Launch')
	assert.deepEqual(g[0]!.docs.map((d) => d.id), [id])
})

test('projects: deleting a project does not carry the documents away', () => {
	// What is deleted is the grouping, not the work: the documents come back to the common list.
	const s = new Store(fake())
	const p = s.addProject('Launch')
	const id = s.create('# Map\n', p)
	s.removeProject(p)

	assert.equal(s.lib.docs.length, 1)
	assert.equal(s.text(id), '# Map\n')
	const g = s.groups()
	assert.equal(g.length, 1)
	assert.equal(g[0]!.project, null)
})

test('groups: inside a project the one edited last is on top', () => {
	const s = new Store(fake())
	const p = s.addProject('Launch')
	const old = s.create('# The old one\n', p)
	const fresh = s.create('# The fresh one\n', p)
	s.lib.docs.find((d) => d.id === old)!.updated = 1
	s.lib.docs.find((d) => d.id === fresh)!.updated = 2

	assert.deepEqual(s.groups()[0]!.docs.map((d) => d.id), [fresh, old])
})

test('the starred ones stand in their own group and stay in their project too', () => {
	// A star is a second way to a document, not a move: a document that vanished
	// from its project the moment it was starred would make the panel lie about
	// where it lies.
	const s = new Store(fake())
	const p = s.addProject('Launch')
	const id = s.create('# Map\n', p)
	s.setFav(id, true)

	const g = s.groups()
	assert.equal(g[0]!.project!.id, FAVOURITES.id)
	assert.deepEqual(g[0]!.docs.map((d) => d.id), [id])
	assert.equal(g[1]!.project!.name, 'Launch')
	assert.deepEqual(g[1]!.docs.map((d) => d.id), [id])
})

test('without stars there is no group of them', () => {
	const s = new Store(fake())
	const id = s.create('# Map\n')
	s.setFav(id, true)
	s.setFav(id, false)

	assert.equal(s.groups().every((g) => g.project?.id !== FAVOURITES.id), true)
	// The key is not merely false: it is not in the index at all.
	assert.equal('fav' in s.lib.docs[0]!, false)
})

test('a star survives a reload: it lies in the index', () => {
	const io = fake()
	const first = new Store(io)
	const id = first.create('# Map\n')
	first.setFav(id, true)

	assert.equal(new Store(io).lib.docs[0]!.fav, true)
})

test('a document from a vanished project is not lost from the list', () => {
	// The index could have come from an old version or from the hands of the person.
	const io = fake()
	io.setItem(
		'mm-lib',
		JSON.stringify({ docs: [{ id: 'd1', title: 'Map', project: 'no-such-thing', updated: 1 }], projects: [], current: 'd1' })
	)
	const s = new Store(io)
	assert.deepEqual(s.groups()[0]!.docs.map((d) => d.id), ['d1'])
})

test('a broken index does not drop the library', () => {
	const io = fake()
	io.setItem('mm-lib', '{not json')
	const s = new Store(io)
	assert.deepEqual(s.lib.docs, [])
	assert.doesNotThrow(() => s.create('# New\n'))
})

test('a store with no writing works in memory', () => {
	// A private window and a full quota throw on setItem; the canvas must not
	// fall over from that.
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
		id = s.create('# New\n')
	})
	assert.equal(s.lib.docs.length, 1)
	assert.equal(s.lib.docs[0]!.id, id)
})

test('deleting a document moves the current one over to its neighbour', () => {
	const s = new Store(fake())
	const a = s.create('# The first\n')
	const b = s.create('# The second\n')
	s.setCurrent(b)
	s.remove(b)
	assert.equal(s.lib.current, a)
	assert.equal(s.text(b), '')
})

test('a duplicate lands in the same project and does not share its text with the original', () => {
	const s = new Store(fake())
	const p = s.addProject('Launch')
	const a = s.create('# Map\n', p)
	const b = s.duplicate(a)
	s.write(b, '# A copy\n')

	assert.notEqual(a, b)
	assert.equal(s.lib.docs.find((d) => d.id === b)!.project, p)
	assert.equal(s.text(a), '# Map\n')
})

/** A store that can be forbidden to write at any moment. */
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

test('a failed write is spoken of once, not on every edit', () => {
	// Keeping quiet is not allowed: the person is editing a document that is no longer saved.
	// But speaking on every letter is not either — the message would pour in a stream.
	const io = brittle()
	const s = new Store(io)
	const id = s.create('# Map\n')
	let said = 0
	s.onStuck = () => void said++

	assert.equal(s.live, true)
	io.full = true
	s.write(id, '# A map and a node\n')
	assert.equal(said, 1)
	assert.equal(s.live, false)

	s.write(id, '# A map and two nodes\n')
	s.write(id, '# And three\n')
	assert.equal(said, 1, 'repeated failures keep quiet — the state did not change')
})

test('a write that comes right again puts the store back in service, and the next failure is announced anew', () => {
	const io = brittle()
	const s = new Store(io)
	const id = s.create('# Map\n')
	let said = 0
	s.onStuck = () => void said++

	io.full = true
	s.write(id, '# One\n')
	assert.equal(said, 1)

	io.full = false
	s.write(id, '# Two\n')
	assert.equal(s.live, true)
	assert.equal(s.text(id), '# Two\n', 'the write reaches the store again')

	io.full = true
	s.write(id, '# Three\n')
	assert.equal(said, 2)
})

test('a failure at startup is visible through `live`, when there is nowhere to report it yet', () => {
	// The first launch writes an example into the store — before there is a summary
	// in which the messages are shown. So the application asks first.
	const io = brittle()
	io.full = true
	const s = new Store(io)
	s.create('# An example\n')
	assert.equal(s.live, false)
})
