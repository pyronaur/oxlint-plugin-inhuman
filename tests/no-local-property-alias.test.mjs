import { Linter } from "eslint";
import assert from "node:assert/strict";
import { it } from "node:test";
import { noLocalPropertyAliasRule } from "../oxlint/rules/no-local-property-alias.js";

const wrapped = [
	"const searchId = response.id ?? null",
	"const searchId = response.id || fallback",
	"const searchId = response && response.id",
	"let searchId; searchId = ok ? response.id : null",
	"const searchId = (log(), response.id ?? fallback)",
];

const direct = [
	"const { searchId = response.id } = options",
	"function handle(searchId = response.id) {}",
	"let id; const searchId = id = response.id",
	"const [searchId] = [response.id]",
	"const searchId = [response.id][0]",
	"const searchId = response[`i${\"d\"}`]",
	"const key = \"id\"; const searchId = response[key]",
	"class Request { #id; read() { const searchId = this.#id } }",
	"let searchId = response.id; searchId ??= searchId.anything",
	"let searchId = response.id; searchId = searchId.anything",

	"const { id: searchId } = response",
	"const { data: { id: searchId } } = response",
	"const { id: searchId = null } = response",
	"const { [\"id\"]: searchId } = response",
	"let searchId; searchId = response.id",
	"let searchId; ({ id: searchId } = response)",
	"function handle({ id: searchId }) {}",
	"responses.map(({ id: searchId }) => searchId)",
	"for (const { id: searchId } of responses) {}",
	"const searchId = response[`id`]",
	"const searchId = response[\"i\" + \"d\"]",
];

const valid = [
	"const id = response.ready && response.id",
	"let area = element.parentElement; area = area?.parentElement ?? null",
	"const key = \"id\"; function read(key) { const result = response[key] }",
	"const key = other; const other = key; const result = response[key]",

	"const { id, data: { name } } = response",
	"const { id: originalId } = response",
	"const id = response.id ?? null",
	"const searchId = normalize(response.id)",
	"const searchId = response[key]",
	"let area = element.parentElement; area = area.parentElement",
];

function check(source, expected, options = {}) {
	const messages = new Linter().verify(source, {
		plugins: { local: { rules: { alias: noLocalPropertyAliasRule } } },
		rules: { "local/alias": ["error", options] },
	});
	assert.deepEqual(messages.map(message => message.messageId),
		Array(expected).fill("noLocalPropertyAlias"), source);
}

it("checks each property alias including repeated writes", () => {
	for (const source of [...direct, ...wrapped]) {
		check(source, 1);
	}
	check("let searchId = response.id; searchId = response.id", 2);
});

it("allows wrapped expressions independently of direct aliases", () => {
	const options = { "allow-expression-wrapping": true };
	for (const source of wrapped) {
		check(source, 0, options);
	}
	for (const source of direct) {
		check(source, 1, options);
	}
});

it("preserves same names, snapshots, transformations and cursors", () => {
	for (const source of valid) {
		check(source, 0);
	}
});
