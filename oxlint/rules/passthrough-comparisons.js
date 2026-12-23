import {
	binding,
	isGlobal,
	localCollection,
	localInitializer,
	memberKey,
	sameReference,
	stableReference,
	unwrapValue,
} from "./passthrough-bindings.js";
import { functionResult, literalValue, unknownValue } from "./passthrough-values.js";

function invert(match) {
	return match && { ...match, equal: !match.equal };
}

function comparison(sourceCode, left, right) {
	const value = literalValue(sourceCode, right);
	if (value === unknownValue) {
		return null;
	}
	const subject = unwrapValue(left);
	if (
		value === "undefined" && subject.type === "UnaryExpression" && subject.operator === "typeof"
	) {
		return { subject: subject.argument, value: undefined, equal: true };
	}
	return { subject, value, equal: true };
}

function equality(sourceCode, node, find) {
	const match = pair(sourceCode, node.left, node.right);
	if (typeof match?.value !== "boolean") {
		return match;
	}
	const nested = find(match.subject);
	if (!nested) {
		return match;
	}
	return match.value ? nested : invert(nested);
}

function logicalMatch(sourceCode, node, find) {
	const left = find(node.left);
	if (node.operator === "??") {
		return left;
	}
	const equal = node.operator === "&&";
	const right = find(node.right);
	if (right?.equal === equal) {
		return right;
	}
	const value = literalValue(sourceCode, node.right);
	if (value === unknownValue || Boolean(value) !== equal) {
		return null;
	}
	return left;
}

function singleton(collection) {
	if (collection?.type === "ArrayExpression" && collection.elements.length === 1) {
		return collection.elements[0];
	}
	return null;
}

function pair(sourceCode, left, right) {
	return comparison(sourceCode, left, right) ?? comparison(sourceCode, right, left);
}

function predicateMatch(fn, argument, find) {
	const result = functionResult(fn);
	if (!result || fn.params.length !== 1 || fn.params[0].type !== "Identifier") {
		return null;
	}
	const match = find(result);
	if (match?.subject?.type !== "Identifier") {
		return null;
	}
	if (match.subject.name === fn.params[0].name) {
		return { ...match, subject: argument };
	}
	return null;
}

function someMatch(sourceCode, fn, item) {
	const result = functionResult(fn);
	if (result?.type !== "BinaryExpression" || result.operator !== "===" || fn.params.length !== 1) {
		return null;
	}
	if (sameReference(sourceCode, result.left, fn.params[0])) {
		return comparison(sourceCode, result.right, item);
	}
	return sameReference(sourceCode, result.right, fn.params[0])
		? comparison(sourceCode, result.left, item)
		: null;
}

function methodMatch(sourceCode, callee, args) {
	const { object } = callee;
	const name = memberKey(sourceCode, callee);
	if (name === "is" && args.length === 2 && isGlobal(sourceCode, object, "Object")) {
		return pair(sourceCode, args[0], args[1]);
	}
	if (args.length !== 1) {
		return null;
	}
	const item = collectionItem(sourceCode, object, name);
	if (!item) {
		return null;
	}
	return name === "some" ? someMatch(sourceCode, args[0], item) : pair(sourceCode, args[0], item);
}

function collectionItem(sourceCode, object, name) {
	if (["includes", "some"].includes(name)) {
		return singleton(localCollection(sourceCode, object));
	}
	if (
		name === "has" && object.type === "NewExpression" && isGlobal(sourceCode, object.callee, "Set")
	) {
		return singleton(object.arguments[0]);
	}
	return null;
}

function destructuredIs(sourceCode, definition) {
	const node = definition?.node;
	if (node?.id?.type !== "ObjectPattern" || node.parent.kind !== "const") {
		return false;
	}
	const { parent } = definition.name;
	return parent?.type === "Property" && !parent.computed && parent.key.name === "is"
		&& isGlobal(sourceCode, node.init, "Object");
}

function callMatch(sourceCode, node, find) {
	const { callee } = node;
	if (callee.type === "MemberExpression") {
		return methodMatch(sourceCode, callee, node.arguments);
	}
	if (callee.type !== "Identifier") {
		return null;
	}
	const definition = binding(sourceCode, callee)?.defs[0];
	if (node.arguments.length === 2 && destructuredIs(sourceCode, definition)) {
		return pair(sourceCode, node.arguments[0], node.arguments[1]);
	}
	if (node.arguments.length !== 1) {
		return null;
	}
	if (isGlobal(sourceCode, callee, "Boolean")) {
		return find(node.arguments[0]);
	}
	return predicateMatch(localInitializer(sourceCode, callee) ?? definition?.node, node.arguments[0],
		find);
}

function indexMatch(sourceCode, call, other) {
	if (
		call.type !== "CallExpression" || call.arguments.length !== 1
		|| call.callee.type !== "MemberExpression"
	) {
		return null;
	}
	const { callee } = call;
	if (memberKey(sourceCode, callee) !== "indexOf" || literalValue(sourceCode, other) !== -1) {
		return null;
	}
	const item = singleton(localCollection(sourceCode, callee.object));
	return item && invert(pair(sourceCode, item, call.arguments[0]));
}

function binaryMatch(sourceCode, node, find) {
	if (!["===", "!=="].includes(node.operator)) {
		return null;
	}
	const match = indexMatch(sourceCode, node.left, node.right)
		?? indexMatch(sourceCode, node.right, node.left) ?? equality(sourceCode, node, find);
	return node.operator === "===" ? match : invert(match);
}

const comparisons = {
	BinaryExpression: binaryMatch,
	CallExpression: callMatch,
	LogicalExpression: logicalMatch,
	UnaryExpression(sourceCode, node, find) {
		return node.operator === "!" ? invert(find(node.argument)) : null;
	},
	SequenceExpression(sourceCode, node, find) {
		return find(node.expressions.at(-1));
	},
	Identifier(sourceCode, node, find) {
		const match = find(localInitializer(sourceCode, node));
		// The subject may have changed since this boolean was stored.
		if (match?.subject?.type === "Identifier" && stableReference(sourceCode, match.subject)) {
			return match;
		}
		return match && { ...match, subject: null };
	},
};

export function findComparison(sourceCode, expression) {
	let remaining = 64;
	function find(input) {
		const node = unwrapValue(input);
		if (!node || --remaining < 0) {
			return null;
		}
		return comparisons[node.type]?.(sourceCode, node, find) ?? null;
	}
	return find(expression);
}
