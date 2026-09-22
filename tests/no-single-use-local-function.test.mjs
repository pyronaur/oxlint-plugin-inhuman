import { Linter } from "eslint";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { noSingleUseLocalFunctionRule } from "../oxlint/rules/no-single-use-local-function.js";

const RULE_NAME = "inhuman/no-single-use-local-function";
const plugin = {
	rules: {
		"no-single-use-local-function": noSingleUseLocalFunctionRule,
	},
};

function lint(source, settings = {}) {
	const linter = new Linter({ configType: "flat" });
	return linter.verify(
		source,
		[
			{
				languageOptions: {
					ecmaVersion: "latest",
					sourceType: "module",
				},
				plugins: { inhuman: plugin },
				rules: { [RULE_NAME]: "error" },
				settings,
			},
		],
		{ filename: "subject.js" },
	).filter((message) => message.ruleId === RULE_NAME);
}

const reportedCases = [
	{
		name: "a named function called once",
		source: `
			function double(value) {
				return value * 2;
			}
			double(input);
		`,
	},
	{
		name: "an arrow function called once",
		source: `
			const double = (value) => value * 2;
			double(input);
		`,
	},
	{
		name: "a function expression called once",
		source: `
			const double = function (value) {
				return value * 2;
			};
			double(input);
		`,
	},
	{
		name: "a zero-argument function called once",
		source: `
			function getLimit() {
				return config.limit;
			}
			getLimit();
		`,
	},
	{
		name: "a function passed once as a callback",
		source: `
			function decide(result) {
				return answer(result, "missing_work");
			}
			runScript(prepare, decide);
		`,
	},
	{
		name: "a function passed once as an array callback",
		source: `
			function double(value) {
				return value * 2;
			}
			values.map(double);
		`,
	},
	{
		name: "a local function that shadows an exported name",
		source: `
			export const double = sharedDouble;
			export function process(input) {
				function double(value) {
					return value * 2;
				}
				return double(input);
			}
		`,
	},
	{
		name: "a single-use function containing control flow",
		source: `
			function classify(value) {
				if (value < 0) {
					return "invalid";
				}
				return "valid";
			}
			classify(input);
		`,
	},
	{
		name: "a single-use function containing intermediate work",
		source: `
			function calculateTotal(items) {
				const subtotal = items.reduce(sumPrice, 0);
				return subtotal * TAX_RATE;
			}
			calculateTotal(items);
		`,
	},
	{
		name: "a single-use function performing a side effect",
		source: `
			function recordFailure(error) {
				logger.error(error);
			}
			recordFailure(problem);
		`,
	},
	{
		name: "an async function passed once as a callback",
		source: `
			async function loadUser(id) {
				return fetchUser(id);
			}
			registerLoader(loadUser);
		`,
	},
	{
		name: "a generator function passed once as a callback",
		source: `
			function* produce(value) {
				yield value;
			}
			registerProducer(produce);
		`,
	},
	{
		name: "a function invoked once with explicit this",
		source: `
			function readValue(fallback) {
				return this.value ?? fallback;
			}
			readValue.call(source, input);
		`,
	},
	{
		name: "a function used once as a constructor",
		source: `
			function Result(value) {
				this.value = value;
			}
			new Result(input);
		`,
	},
	{
		name: "a function used once as a template tag",
		source: `
			function raw(strings) {
				return strings.raw.join("");
			}
			raw\`hello\`;
		`,
	},
	{
		name: "an optional direct call",
		source: `
			function double(value) {
				return value * 2;
			}
			double?.(input);
		`,
	},
];

const unreportedCases = [
	{
		name: "a function referenced more than once",
		source: `
			function double(value) {
				return value * 2;
			}
			double(first);
			double(second);
		`,
	},
	{
		name: "a default predicate name",
		source: `
			function hasValue(value) {
				return value != null;
			}
			hasValue(input);
		`,
	},
	{
		name: "a class method",
		source: `
			class Formatter {
				format(value) {
					return value.trim();
				}
			}
			new Formatter().format(input);
		`,
	},
	{
		name: "an object method",
		source: `
			const formatter = {
				format(value) {
					return value.trim();
				},
			};
			formatter.format(input);
		`,
	},
	{
		name: "a directly named-exported function",
		source: `
			export function double(value) {
				return value * 2;
			}
			double(input);
		`,
	},
	{
		name: "a directly named-exported arrow function",
		source: `
			export const double = (value) => value * 2;
			double(input);
		`,
	},
	{
		name: "a function exported through an export list",
		source: `
			function double(value) {
				return value * 2;
			}
			export { double };
			double(input);
		`,
	},
	{
		name: "a named default-exported function",
		source: `
			export default function double(value) {
				return value * 2;
			}
			double(input);
		`,
	},
	{
		name: "a function default-exported by identifier",
		source: `
			function double(value) {
				return value * 2;
			}
			export default double;
			double(input);
		`,
	},
	{
		name: "a reassigned function binding",
		source: `
			let transform = (value) => value.trim();
			transform = configuredTransform;
			transform(input);
		`,
	},
	{
		name: "a callback whose placement preserves its captured binding",
		source: `
			const limit = 10;
			function allowed(value) {
				return value < limit;
			}
			{
				const limit = 5;
				register(allowed);
			}
		`,
	},
];

describe("no-single-use-local-function", () => {
	for (const testCase of reportedCases) {
		it(`reports ${testCase.name}`, () => {
			assert.equal(lint(testCase.source).length, 1);
		});
	}

	for (const testCase of unreportedCases) {
		it(`allows ${testCase.name}`, () => {
			assert.equal(lint(testCase.source).length, 0);
		});
	}

	it("allows a configured predicate name", () => {
		const source = `
			function keepsValue(value) {
				return value != null;
			}
			keepsValue(input);
		`;
		const settings = {
			inhuman: {
				predicateNamePattern: "^(is|has|keeps)[A-Z_]",
			},
		};

		assert.equal(lint(source, settings).length, 0);
	});
});
