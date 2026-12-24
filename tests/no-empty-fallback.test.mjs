import { Linter } from "eslint";
import assert from "node:assert/strict";
import { it } from "node:test";
import { noEmptyFallbackRule } from "../oxlint/rules/no-empty-fallback.js";

function check(body, expected, sources = "all") {
	const messages = new Linter().verify(`function run() { ${body} }`, {
		plugins: { inhuman: { rules: { "no-empty-fallback": noEmptyFallbackRule } } },
		rules: { "inhuman/no-empty-fallback": ["error", { sources }] },
	});
	assert.deepEqual(messages.map(message => message.messageId), expected ? [expected] : [], body);
	for (const message of messages) {
		assert.equal(message.fix, undefined);
	}
}

it("reports records substituted solely to destructure missing fields", () => {
	for (
		const body of [
			"const {subjectId} = form.get({name, baseType}) ?? {}",
			"let id; ({id} = lookup() || {})",
			"const {id: userId, active = true} = row ?? {}",
			"const {id = undefined} = row ?? {}",
			"const {name: {text} = {}} = row ?? {}",
			"const {id} = row ? row : {}",
			"const {id} = row == null ? {} : row",
			"const {id} = null != row ? row : {}",
			"const {id} = !row ? {} : row",
			"const {id} = row === undefined ? {} : row",
			"const {id} = row !== null ? row : {}",
			"const {id} = row ?? (log(), {})",
			"const {id} = row ?? Object.create(null)",
			"const empty = Object.freeze({}); let a = row ?? empty; const b = a; const {id} = b",
		]
	) {
		check(body, "emptyFallback");
	}
});

it("distinguishes padding from meaningful defaults", () => {
	for (const value of ["undefined", "void 0", "globalThis.undefined", "absent"]) {
		check(`const absent = undefined; const {id} = row ?? {id: ${value}}`, "undefinedFields");
	}
});

it("allows real defaults, sparse collections, cache writes and unknown results", () => {
	for (
		const body of [
			"const {enabled = false, values = []} = row ?? {}",
			"const {...copy} = row ?? {}",
			"const {name: {text = 'anonymous'} = {}} = row ?? {}",
			"const {id} = row ?? {id: null}",
			"const {id} = row ?? Object.freeze(makeDefaults())",
			"const {id} = row ?? makeDefaults()",
			"const {id} = row ?? (() => ({id: 42}))()",
			"const {id} = row ?? {get id() {return 1}}",
			"const {id} = row ?? {...defaults}",
			"const {id} = enabled ? row : {}",
			"const {id} = row && {}",
			"const {id} = row ?? {id: lookup()}",
			"function inner(undefined) {const {id} = row ?? {id: undefined}}",
			"function inner(Object) {const {id} = row ?? Object.create(null)}",
			"const seed = {}; seed.id = 1; const {id} = row ?? seed",
			"const result = row ?? {}; fill(result); const {id} = result",
			"let a = row ?? {}; a = other; const {id} = a",
			"const a = row ?? {}; function nested(a) {const {id} = a}",
			"const a = b; const b = a; const {id} = a",
			"const entry = observations.get(key) ?? {}; entry[field] ??= value",
			"const [first] = items ?? []",
			"return (groups.get(key) ?? []).map(render)",
			"return {...(options ?? {})}",
			"for (const item of items ?? []) use(item)",
		]
	) {
		check(body);
	}
});

it("can focus on calls and indexed reads while leaving optional properties alone", () => {
	check("const {id} = getRow() ?? {}", "emptyFallback", "lookups");
	check("const match = rows.get(key); const {id} = match ?? {}", "emptyFallback", "lookups");
	check("const {id} = rows[index] ?? {id: undefined}", "undefinedFields", "lookups");
	check("const {id} = part.properties ?? {}", undefined, "lookups");
	check("const {id} = options ?? {}", undefined, "lookups");
	check("const row = get(); const {id} = row == null ? {} : row", "emptyFallback", "lookups");
	check("const {id} = rows[k] == null ? {} : rows[k]", "emptyFallback", "lookups");
	check("const {id} = rows[0] ? rows[0] : {}", "emptyFallback", "lookups");
	check("const {id} = rows[k] ? rows[j] : {}", undefined, "lookups");
});
