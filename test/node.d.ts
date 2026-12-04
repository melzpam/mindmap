/**
 * The built-in node modules — exactly as much as the tests call for.
 *
 * The full types live in `@types/node`: a whole package for three imports, which
 * on top of that has to be kept in step with node's version. The project does
 * without it — only what the tests use is declared here. Call something else, and
 * `tsc` will say so, and the line will be added here.
 */

declare module 'node:test' {
	export function test(name: string, fn: () => void | Promise<void>): void
}

declare module 'node:assert/strict' {
	interface Assert {
		(value: unknown, message?: string): asserts value
		/** Narrows the type: after `assert.ok(m)` the value is no longer `null`. */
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
