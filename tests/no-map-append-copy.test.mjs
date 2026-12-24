import { Linter } from "eslint";
import assert from "node:assert/strict";
import { it } from "node:test";
import { noMapAppendCopyRule } from "../oxlint/rules/no-map-append-copy.js";

const start = "const m = new Map();";
const append = "m.set(k, [...(m.get(k) ?? []), item]);";
const loop = `for (const k of keys) { ${append} }`;

function verify(body, expected = []) {
	const diagnostics = new Linter().verify(`function build(keys, item) { ${body} }`, {
		plugins: { local: { rules: { copies: noMapAppendCopyRule } } },
		rules: { "local/copies": "error" },
	});
	assert.deepEqual(diagnostics.map(d => d.messageId), expected, body);
	assert.ok(diagnostics.every(d => !d.fix));
}

it("reports repeated copies of privately accumulated groups", () => {
	verify(`${start} ${loop} return m;`, ["appendCopy"]);
	verify(`${start} ${loop.replace(".set", "['set']").replace(".get", "['get']")}`, ["appendCopy"]);
	verify(`${start} while (more()) { ${append.replace("??", "||")} }`, ["appendCopy"]);
	verify(`${start} for (const row of rows) ${loop}`, ["appendCopy"]);
	verify(`${start} ${loop.replaceAll("(k", "('fixed'")}`, ["appendCopy"]);
});

it("allows external maps, observable snapshots and unrelated operations", () => {
	for (
		const body of [
			loop,
			`const m = new Map(source); ${loop}`,
			`class Map {} ${start} ${loop}`,
			`${start} share(m); ${loop}`,
			`${start} ${loop.replace(append, append + " save(m.get(k))")}`,
			`${start} ${loop} function snapshot() { return m.get(k) }`,
			`${start} for (const k of keys) save(${append.slice(0, -1)});`,
			`${start} for (const k of keys) callback(() => { ${append} });`,
			`for (const k of keys) { ${start} ${append} }`,
			`${start} ${append}`,
			`${start} ${loop.replace("get(k)", "get(other)")}`,
			`${start} ${loop.replace("m.get", "other.get")}`,
			`${start} ${loop.replace("[]", "[initial]")}`,
			`${start} ${loop.replace(", item", "")}`,
			`${start} ${loop.replace("??", "&&")}`,
			`${start} ${loop.replaceAll("(k", "(next()")}`,
		]
	) {
		verify(body);
	}
});
