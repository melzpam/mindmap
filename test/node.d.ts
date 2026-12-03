/**
 * Встроенные модули node — ровно в том объёме, в каком их зовут тесты.
 *
 * Полные типы живут в `@types/node`: целый пакет ради трёх импортов, который
 * вдобавок надо держать в ногу с версией node. Проект обходится без него —
 * здесь объявлено только то, чем тесты пользуются. Позовут что-то ещё,
 * `tsc` об этом скажет, и строка допишется сюда.
 */

declare module 'node:test' {
	export function test(name: string, fn: () => void | Promise<void>): void
}

declare module 'node:assert/strict' {
	interface Assert {
		(value: unknown, message?: string): asserts value
		/** Сужает тип: после `assert.ok(m)` значение уже не `null`. */
		ok(value: unknown, message?: string): asserts value
		equal(actual: unknown, expected: unknown, message?: string): void
		notEqual(actual: unknown, expected: unknown, message?: string): void
		deepEqual(actual: unknown, expected: unknown, message?: string): void
		match(value: string, re: RegExp, message?: string): void
		doesNotMatch(value: string, re: RegExp, message?: string): void
		throws(fn: () => unknown, expected?: RegExp | ((e: unknown) => boolean)): void
		doesNotThrow(fn: () => unknown, message?: string): void
	}
	const assert: Assert
	export default assert
}

declare module 'node:fs' {
	export function readFileSync(path: string | URL, encoding: 'utf8'): string
}
