import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Cmds, rank } from '../src/cmd.ts'

test('the commands are kept in registration order and found by name', () => {
	const c = new Cmds()
	c.add({ id: 'a', title: 'The first', run: () => {} }, { id: 'b', title: 'The second', run: () => {} })
	assert.deepEqual(
		c.all().map((x) => x.id),
		['a', 'b']
	)
	assert.equal(c.get('b')?.title, 'The second')
	assert.equal(c.get('none'), undefined)
})

test('running calls the command and reports that it was found', () => {
	const c = new Cmds()
	let called = 0
	c.add({ id: 'a', title: 'The first', run: () => void called++ })
	assert.equal(c.run('a'), true)
	assert.equal(called, 1)
})

test('an unknown command is not run and does not drop', () => {
	const c = new Cmds()
	assert.equal(c.run('none'), false)
})

test('an inapplicable command is not run', () => {
	// This is the same check by which a row is not shown in a menu: the decision is
	// one and lives in one place.
	const c = new Cmds()
	let called = 0
	c.add({ id: 'a', title: 'The first', when: () => false, run: () => void called++ })
	assert.equal(c.run('a'), false)
	assert.equal(called, 0)
	assert.equal(c.usable(c.get('a')!), false)
})

test('a repeated identifier is an error rather than a silent overwrite', () => {
	// Otherwise two surfaces will start calling different things under one name.
	const c = new Cmds()
	c.add({ id: 'a', title: 'The first', run: () => {} })
	assert.throws(() => c.add({ id: 'a', title: 'Another', run: () => {} }), /already registered/)
})

// ──────────────────────────── the key as data ────────────────────────────────

test('a key leads to a command: there is no second list of bindings', () => {
	const c = new Cmds()
	let called = ''
	c.add(
		{ id: 'undo', title: 'Undo', keys: '⌘Z', run: () => void (called = 'undo') },
		{ id: 'redo', title: 'Redo', keys: '⌘⇧Z', run: () => void (called = 'redo') }
	)
	assert.equal(c.byKey({ key: 'z', metaKey: true })?.id, 'undo')
	assert.equal(c.byKey({ key: 'z', metaKey: true, shiftKey: true })?.id, 'redo')
	assert.equal(c.byKey({ key: 'z' }), undefined)
	c.byKey({ key: 'z', metaKey: true })!.run()
	assert.equal(called, 'undo')
})

test('one key is shared by condition: the first applicable is taken', () => {
	// That is how six different "Tab"s live in six different kinds of block.
	const c = new Cmds()
	let kind = 'board'
	c.add(
		{ id: 'card', title: 'Card', keys: 'Tab', when: () => kind === 'board', run: () => {} },
		{ id: 'row', title: 'Row', keys: 'Tab', when: () => kind === 'table', run: () => {} }
	)
	assert.equal(c.byKey({ key: 'Tab' })?.id, 'card')
	kind = 'table'
	assert.equal(c.byKey({ key: 'Tab' })?.id, 'row')
	kind = 'flow'
	assert.equal(c.byKey({ key: 'Tab' }), undefined)
})

test('an inapplicable command does not take the key away', () => {
	// By this the handler decides whether to eat the event or give it to the browser:
	// ⌘D with no selection must go to the browser.
	const c = new Cmds()
	c.add({ id: 'dup', title: 'Duplicate', keys: '⌘D', when: () => false, run: () => {} })
	assert.equal(c.byKey({ key: 'd', metaKey: true }), undefined)
})

test('an unconditional command takes the key for good', () => {
	// A second one on the same key would never fire, yet would promise it in the
	// hint. The error flies at the registry's assembly — on the first launch.
	const c = new Cmds()
	c.add({ id: 'find', title: 'Find', keys: '⌘F', run: () => {} })
	assert.throws(
		() => c.add({ id: 'filter', title: 'Filter', keys: '⌘F', run: () => {} }),
		/already belongs to "find"/
	)
	// And a record of two keys takes both.
	c.add({ id: 'next', title: 'Next', keys: 'Tab / Enter', run: () => {} })
	assert.throws(() => c.add({ id: 'other', title: 'Other', keys: 'Enter', run: () => {} }), /already belongs to "next"/)
})

test('conditional neighbours on a key are lawful in any number', () => {
	const c = new Cmds()
	assert.doesNotThrow(() =>
		c.add(
			{ id: 'a', title: 'The first', keys: '⌫', when: () => true, run: () => {} },
			{ id: 'b', title: 'The second', keys: '⌫', when: () => true, run: () => {} }
		)
	)
})

// ───────────────────────────── the picking for ⌘K ────────────────────────────

const items = [
	{ id: 'a', title: 'Diagram' },
	{ id: 'b', title: 'New diagram' },
	{ id: 'c', title: '.md code', alt: 'markdown source' },
	{ id: 'd', title: 'Export PNG' },
	{ id: 'e', title: 'Skin: dark', alt: 'theme' },
]

test('an empty query raises the recent, the rest goes as it was', () => {
	assert.deepEqual(
		rank(items, '', ['d', 'a']).map((x) => x.id),
		['d', 'a', 'b', 'c', 'e']
	)
})

test('the start of a line weighs more than the start of a word', () => {
	// "Diagram" starts with the query, "New diagram" only its second word.
	assert.deepEqual(
		rank(items, 'dia').map((x) => x.id),
		['a', 'b']
	)
})

test('the case does not matter', () => {
	assert.deepEqual(
		rank(items, 'SKIN').map((x) => x.id),
		['e']
	)
	assert.deepEqual(
		rank(items, 'DARK').map((x) => x.id),
		['e']
	)
})

test('a synonym finds a command whose name says it differently', () => {
	assert.deepEqual(
		rank(items, 'markdown').map((x) => x.id),
		['c']
	)
})

test('a match by name beats a match by synonym', () => {
	const pair = [
		{ id: 'alt', title: 'Something else', alt: 'theme' },
		{ id: 'name', title: 'Theme of the styling' },
	]
	assert.deepEqual(
		rank(pair, 'theme').map((x) => x.id),
		['name', 'alt']
	)
})

test('what did not match is not shown', () => {
	assert.deepEqual(rank(items, 'nothing like it'), [])
})
