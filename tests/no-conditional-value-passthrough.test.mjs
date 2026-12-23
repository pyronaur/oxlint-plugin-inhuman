import { Linter } from "eslint";
import assert from "node:assert/strict";
import { it } from "node:test";
import plugin from "../oxlint/inhuman.plugin.js";

function lint(source) {
	return new Linter().verify(source, {
		plugins: { inhuman: plugin },
		rules: { "inhuman/no-conditional-value-passthrough": "error" },
	});
}

for (const literal of ["undefined", "null", "\"banana\"", "false", "0", "-1", "3n", "`fruit`"]) {
	it(`reports the matching branch for ${literal} in either order`, () => {
		const expected = ["null", "undefined"].includes(literal) ? "absence" : "specialCase";
		for (
			const source of [
				`x === ${literal} ? ${literal} : transform(x)`,
				`${literal} !== x ? transform(x) : ${literal}`,
			]
		) {
			const messages = lint(source);
			assert.equal(messages.length, 1);
			assert.equal(messages[0].messageId, expected);
			assert.ok(messages[0].message.includes(literal));
			assert.equal(messages[0].fix, undefined);
		}
	});
}

it("compares primitive values independently of quote style", () => {
	assert.equal(lint("x === \"banana\" ? 'banana' : f(x)")[0].messageId, "specialCase");
});

it("leaves other branches, conversions, and shadowed identifiers alone", () => {
	for (
		const source of [
			"x === undefined ? null : f(x)",
			"x !== null ? null : fallback",
			"x == null ? null : f(x)",
			"x === 0 ? '0' : f(x)",
			"x === y ? y : f(x)",
			"x === /abc/ ? /abc/ : f(x)",
			"function handle(undefined) { return x === undefined ? undefined : f(x) }",
			"x ? undefined : null",
		]
	) {
		assert.deepEqual(lint(source), [], source);
	}
});

const absenceCases = [
	"if (x === undefined) return; return transform(x)",
	"if (x !== undefined) return transform(x)",
	"const absent = x === undefined; return absent ? x : transform(x)",
	"const value = x; return x === undefined ? value : transform(x)",
	"function isMissing(v) { return v === undefined } return isMissing(x) ? undefined : transform(x)",
	"const {is} = Object; return is(x, undefined) ? undefined : transform(x)",
	"return Object['is'](x, undefined) ? undefined : transform(x)",
	"const missing = [undefined]; return missing.includes(x) ? undefined : transform(x)",
	"return [undefined].indexOf(x) !== -1 ? undefined : transform(x)",
	"return [x].includes(undefined) ? undefined : transform(x)",
	"return [undefined].some(v => v === x) ? undefined : transform(x)",
	"return (x === undefined || false) ? undefined : transform(x)",
	"return (x === undefined ?? false) ? undefined : transform(x)",
	"return x === undefined ? x?.value : transform(x)",
	"return x === undefined ? void x?.value : transform(x)",
	"return x === undefined ? (v => v)(x) : transform(x)",
	"const result = x !== undefined ? transform : null; return result?.(x)",
	"let result; if (x === undefined) result = undefined; else result = transform(x); return result",
	"if (x !== undefined) x = transform(x); return x",
	"return x === undefined ? [x][0] : transform(x)",
	"const record = {value:x}; const key = 'value'; return record[key] === undefined ? record[key] : transform(x)",
	"return x === undefined ? undefined : x * 100",
	"return x === null ? null : new Date(x).toISOString()",
	"return x === undefined ? undefined : {id:x}",
	"x === undefined ? x : transform(x)",
	"x === undefined ? void 0 : transform(x)",
	"x === globalThis.undefined ? undefined : transform(x)",
	"x === undefined ? (0, undefined) : transform(x)",
	"x === undefined ? (null ?? undefined) : transform(x)",
	"x === undefined ? (false || undefined) : transform(x)",
	"!(x !== undefined) ? undefined : transform(x)",
	"(x === undefined) === true ? undefined : transform(x)",
	"(x === undefined && true) ? undefined : transform(x)",
	"(0, x === undefined) ? undefined : transform(x)",
	"Boolean(x === undefined) ? undefined : transform(x)",
	"Object.is(x, undefined) ? undefined : transform(x)",
	"[undefined].includes(x) ? undefined : transform(x)",
	"new Set([undefined]).has(x) ? undefined : transform(x)",
	"typeof x === 'undefined' && x !== null && x === undefined ? undefined : transform(x)",
	"const missing = undefined; return x === missing ? missing : transform(x)",
	"const absent = x === undefined; return absent ? undefined : transform(x)",
	"const isMissing = v => v === undefined; return isMissing(x) ? undefined : transform(x)",
	"x === undefined ? [][0] : transform(x)",
	"x === undefined ? (() => {})() : transform(x)",
	"if (x === undefined) return undefined; return transform(x)",
	"switch (x) { case undefined: return undefined; default: return transform(x) }",
	"(x === undefined ? () => undefined : transform)(x)",
	"(x !== undefined ? {value:transform(x)} : {})?.value",
	"(x !== undefined ? transform : null)?.(x)",
	"(x !== undefined && (() => transform(x)) || (() => undefined))()",
	"if (x === null) { x = null }",
	"entry['portrait'] === undefined ? entry.portrait : lookup(entry.portrait)",
	"x === undefined ? globalThis['undefined'] : f(x)",
	"if (x !== null) return transform(x); return x",
	"entry.portrait === undefined ? entry.portrait : lookup(entry.portrait)",
	"typeof x === 'undefined' ? undefined : transform(x)",
];

const specialCases = [
	"const Math = custom; return x === 0 ? 0 : x * Math.log(x)",
	"if (x === 0) return 0; return transform(x)",
	"return x === 0 ? 0 : y * Math.log(y)",
	"return x === 'banana' ? `${x}` : transform(x)",
	"return x === 'banana' ? x + '' : transform(x)",
	"const fruit = {banana:'banana'}; return x === fruit.banana ? fruit.banana : transform(x)",
	"return x === 'banana' ? x.toString() : transform(x)",
	"return x === 'banana' ? ['ban','ana'].join('') : transform(x)",
	"if (x === 'banana') { const value = x; return value } return transform(x)",
	"return x === 'banana' && x || transform(x)",
	"return x === 'auto' ? 'auto' : Number(x)",
	"return x === false ? false : Math.max(100, x)",
	"return x === '' ? '' : new URL(x).href",
	"return x === 'auto' ? 'auto' : `${'${x}'}px`",
	"return x === 0 ? 0 : transform(x)",
	"x === 'banana' ? 'ban' + 'ana' : transform(x)",
	"x === 'banana' ? `ban${'ana'}` : transform(x)",
	"x === 'banana' ? String(x) : transform(x)",
	"x === 'banana' ? ({fruit:'banana'}).fruit : transform(x)",
	"if (x === 'foo') { x = 'foo' }",
];

for (
	const [messageId, cases] of Object.entries({ absence: absenceCases, specialCase: specialCases })
) {
	it(`detects equivalent branches for ${messageId}`, () => {
		const misses = cases.filter(body => {
			const messages = lint(`function run(x, transform) { ${body} }`);
			return messages.length !== 1 || messages[0].messageId !== messageId;
		});
		assert.deepEqual(misses, []);
	});
}

it("ignores uncertain values and unrelated writes", () => {
	for (
		const body of [
			"return Object.is(x, -0) ? 0 : x",
			"return x === null && (x ??= 'default') ? x : transform(x)",
			"return x.value === null && Object.assign(x, {value: 7}) ? x.value : 0",
			"const stream = {get next() { return x.shift() }}; return stream.next === null ? stream.next : 0",
			"return x === undefined ? ({0: 'first'})['0'] : transform(x)",
			"return x === null ? (function x() { return x })() : transform(x)",
			"return x === null ? (() => x)(x = 7) : transform(x)",
			"return x === null ? ({old: x = 7, value: x}).value : transform(x)",
			"return (async () => (await x) === null ? x && 7 : transform(x))()",
			"if (x.status === 'idle') x.status = 'idle'; return x.writes",
			"return x === null ? (function () { return x })(transform()) : 'a'",
			"switch (x) { case 'none': case null: return null; default: return transform(x) }",
			"return x === 0 ? 0 : x * Math.log(x)",
			"return typeof x === 'number' ? `${'${x}'}px` : x",
			"const a = [null]; a.push(2); return a.includes(x) ? null : f(x)",
			"if (x === undefined) return; transform(x)",
			"if (x !== undefined) transform(x)",
			"const a = x; x = 1; return x === null ? a : transform(x)",
			"const a = { value: null }; a.value = 2; return x === null ? a.value : transform(x)",
			"return x === null ? (x => x)(123) : transform(x)",
			"return x === undefined ? [x, log()][0] : transform(x)",
			"return x === null ? (function x() {return x})() : f(x)",
			"return x === undefined ? x?.name ?? 1 : f(x)",

			"return x === false ? true : transform(x)",
			"const isMissing = v => v === null; return isMissing(y) ? x : f(x)",
			"return (x === undefined || y) ? undefined : transform(x)",
			"return x === undefined ? undefinedValue : transform(x)",
			"if (x === 0) return 0; return x * Math.log(x)",
			"return x === 0 ? 0 : 1 / x",
			"return x !== 0 ? 5 % x : 0",
			"return typeof x === 'number' ? `${x}px` : x",
			"const before = x.value; x.value = null; return x.value === null ? before : f(x)",
			"if (x !== undefined) return transform(x); else { log(x); return 42 }",
			"if (x === undefined) return fallback",
			"if (x === 'foo') y = 'foo'",
			"if (x === null) { log(x); return null }",
			"if (x !== null) log(x); return null",
			"const absent = x === null; x = 1; return absent ? x : f(x)",
			"const a = b; const b = a; return x === a ? b : f(x)",
			"let a = null; return x === a ? a : f(x)",
			"const Object = custom; return Object.is(x, null) ? null : f(x)",
			"const Boolean = custom; return Boolean(x === null) ? null : f(x)",
			"const String = custom; return x === 'foo' ? String(x) : f(x)",
			"return [null, 1].includes(x) ? null : f(x)",
			"return x === null || ready ? null : f(x)",
			"return x === null ? (() => { log(x) })() : f(x)",
			"return x === undefined ? void log(x) : f(x)",
			"return x === undefined ? (log(), undefined) : f(x)",
			"return x === undefined ? null : f(x)",
			"return x === null ? (async () => null)() : f(x)",
			"return x === 'foo' ? String(y) : f(x)",
			"return x === null ? other.x : f(x)",
			"return read() === null ? read() : f(x)",
			"return x === undefined ? ({...obj}).value : f(x)",
			"return x === 1 ? 2 : 1",
			"return x === undefined ? [log()][1] : f(x)",
			"return entry[key] === null ? entry.key : f(x)",
			"return (x === undefined ? {value: 1} : {}).value",
			"return x === undefined ? ({__proto__: obj}).value : f(x)",
		]
	) {
		assert.deepEqual(lint(`function run(x) { ${body} }`), [], body);
	}
});
