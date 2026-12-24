import { sameKey, unwrapExpression } from "./ast.js";
import {
	binding,
	isGlobal,
	localInitializer,
	memberKey,
	onlyRead,
	sameReference,
	unwrapValue,
} from "./passthrough-bindings.js";
import { findComparison } from "./passthrough-comparisons.js";
import { literalValue } from "./passthrough-values.js";

// An alias with another use may have been populated or passed to a mutator.
function resolve(sourceCode, expression) {
	let node = unwrapValue(expression);
	const seen = new Set();
	while (node && !seen.has(node)) {
		seen.add(node);
		if (node.type === "SequenceExpression") {
			node = unwrapValue(node.expressions.at(-1));
			continue;
		}
		if (node.type !== "Identifier") {
			break;
		}
		const definition = binding(sourceCode, node)?.defs[0];
		if (onlyRead(sourceCode, definition?.node) !== node) {
			break;
		}
		node = unwrapValue(definition.node.init);
	}
	return node;
}

function absenceTest(sourceCode, test) {
	if (test.type !== "BinaryExpression" || !["==", "!="].includes(test.operator)) {
		return findComparison(sourceCode, test);
	}
	const { left, right, operator } = test;
	if (literalValue(sourceCode, right) == null) {
		return { subject: unwrapValue(left), equal: operator === "==" };
	}
	if (literalValue(sourceCode, left) == null) {
		return { subject: unwrapValue(right), equal: operator === "==" };
	}
	return null;
}

function sameSource(sourceCode, left, right) {
	if (sameReference(sourceCode, left, right)) {
		return true;
	}
	if (
		left.type !== "MemberExpression" || right.type !== "MemberExpression"
		|| !left.computed || !right.computed || !sameReference(sourceCode, left.object, right.object)
	) {
		return false;
	}
	return sameKey(unwrapValue(left.property), unwrapValue(right.property));
}

function conditionalFallback(sourceCode, node) {
	const { consequent, alternate } = node;
	const test = unwrapValue(node.test);
	const yes = unwrapValue(consequent);
	const no = unwrapValue(alternate);
	if (sameSource(sourceCode, test, yes)) {
		return alternate;
	}
	if (
		test.type === "UnaryExpression" && test.operator === "!"
		&& sameSource(sourceCode, unwrapValue(test.argument), no)
	) {
		return consequent;
	}
	const match = absenceTest(sourceCode, test);
	if (!match?.subject || match.value != null) {
		return null;
	}
	if (!sameSource(sourceCode, match.subject, match.equal ? no : yes)) {
		return null;
	}
	return match.equal ? consequent : alternate;
}

function fallbackOf(sourceCode, node) {
	if (node?.type === "LogicalExpression" && ["??", "||"].includes(node.operator)) {
		return { source: node.left, fallback: node.right };
	}
	if (node?.type !== "ConditionalExpression") {
		return null;
	}
	const fallback = conditionalFallback(sourceCode, node);
	if (!fallback) {
		return null;
	}
	return { source: fallback === node.consequent ? node.alternate : node.consequent, fallback };
}

function isLookup(sourceCode, input) {
	const value = unwrapExpression(resolve(sourceCode, input));
	// A conditional reads its subject twice. Only inspect the origin of the lookup,
	// never assume an aliased fallback object stayed empty.
	const node = value?.type === "Identifier"
		? unwrapExpression(localInitializer(sourceCode, value))
		: value;
	return node?.type === "CallExpression" || (node?.type === "MemberExpression" && node.computed);
}

function fallbackMessage(sourceCode, expression) {
	const node = resolve(sourceCode, expression);
	if (node?.type === "ObjectExpression") {
		return emptyRecord(sourceCode, node);
	}
	if (node?.type !== "CallExpression" || node.callee.type !== "MemberExpression") {
		return null;
	}
	if (!isGlobal(sourceCode, node.callee.object, "Object") || node.arguments.length !== 1) {
		return null;
	}
	const method = memberKey(sourceCode, node.callee);
	if (method === "freeze") {
		const frozen = resolve(sourceCode, node.arguments[0]);
		return emptyRecord(sourceCode, frozen);
	}
	return method === "create" && literalValue(sourceCode, node.arguments[0]) === null
		? "emptyFallback"
		: null;
}

function needsRecord(sourceCode, target) {
	if (target.type !== "AssignmentPattern") {
		return true;
	}
	if (literalValue(sourceCode, target.right) === undefined) {
		return true;
	}
	return target.left.type === "ObjectPattern" && fallbackMessage(sourceCode, target.right)
		&& hasMissingField(sourceCode, target.left);
}

function hasMissingField(sourceCode, pattern) {
	return pattern.properties.some(field =>
		field.type === "Property"
		&& needsRecord(sourceCode, field.value)
	);
}

function emptyRecord(sourceCode, node) {
	if (node?.type !== "ObjectExpression") {
		return null;
	}
	if (!node.properties.length) {
		return "emptyFallback";
	}
	return node.properties.every(field =>
			field.type === "Property" && field.kind === "init"
			&& literalValue(sourceCode, field.value) === undefined
		)
		? "undefinedFields"
		: null;
}

export const noEmptyFallbackRule = {
	meta: {
		type: "suggestion",
		docs: {
			description: "Preserve missing records when destructuring their fields.",
			recommended: false,
		},
		schema: [{
			type: "object",
			properties: { sources: { enum: ["all", "lookups"] } },
			additionalProperties: false,
		}],
		messages: {
			emptyFallback:
				"An empty fallback turns a missing record into missing fields. If the record is required, guarantee it at the source. If absence is valid, handle it on the whole record before destructuring.",
			undefinedFields:
				"A record filled with undefined hides the missing result. Keep the result intact and narrow it where absence changes the outcome, or make the producer guarantee a complete record.",
		},
	},
	create(context) {
		const { sourceCode } = context;
		function check(pattern, input) {
			if (pattern.type !== "ObjectPattern" || !hasMissingField(sourceCode, pattern)) {
				return;
			}
			const result = fallbackOf(sourceCode, resolve(sourceCode, input));
			if (!result) {
				return;
			}
			const { source, fallback } = result;
			if (context.options[0]?.sources === "lookups" && !isLookup(sourceCode, source)) {
				return;
			}
			const messageId = fallbackMessage(sourceCode, fallback);
			if (messageId) {
				context.report({ node: fallback, messageId });
			}
		}
		return {
			VariableDeclarator(node) {
				check(node.id, node.init);
			},
			AssignmentExpression(node) {
				check(node.left, node.right);
			},
		};
	},
};
