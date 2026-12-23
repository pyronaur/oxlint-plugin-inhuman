import { getStaticPropertyName, isFunctionExpression } from "./ast.js";
import {
	isGlobal,
	localCollection,
	localInitializer,
	sameReference,
	stableReference,
	unwrapValue,
} from "./passthrough-bindings.js";
import { templateString } from "./static-string.js";

function readUnary(node, evaluate) {
	const argument = evaluate(node.argument);
	if (argument === unknownValue) {
		return unknownValue;
	}
	if (node.operator === "void") {
		return undefined;
	}
	if (node.operator === "-" && (typeof argument === "number" || typeof argument === "bigint")) {
		return -argument;
	}
	return unknownValue;
}

function readLogical(node, evaluate) {
	const left = evaluate(node.left);
	if (left === unknownValue) {
		return unknownValue;
	}
	if (node.operator === "??") {
		return left ?? evaluate(node.right);
	}
	if (node.operator === "&&") {
		return left && evaluate(node.right);
	}
	return left || evaluate(node.right);
}

function fieldName(key) {
	if (key.type === "Literal") {
		return String(key.value);
	}
	return getStaticPropertyName(key);
}

function literalField(object, key, evaluate) {
	let result = key in Object.prototype ? unknownValue : undefined;
	for (const field of object.properties) {
		if (field.type !== "Property" || field.computed || field.kind !== "init") {
			return unknownValue;
		}
		const name = fieldName(field.key);
		const value = evaluate(field.value);
		if (name === "__proto__" || value === unknownValue) {
			return unknownValue;
		}
		if (name === key) {
			result = value;
		}
	}
	return result;
}

function arrayValue(object, index, evaluate) {
	if (object.type !== "ArrayExpression" || !Number.isSafeInteger(index) || index < 0) {
		return unknownValue;
	}
	const values = object.elements.map(element => element ? evaluate(element) : undefined);
	return values.includes(unknownValue) ? unknownValue : values[index];
}

function readMember(node, evaluate, state) {
	const { sourceCode, selected } = state;
	const object = localCollection(sourceCode, selected(node.object));
	if (node.optional && evaluate(object) == null) {
		return undefined;
	}
	const key = node.computed ? evaluate(node.property) : getStaticPropertyName(node.property);
	if (object.type === "ArrayExpression") {
		return arrayValue(object, key, evaluate);
	}
	if (key === "undefined" && isGlobal(sourceCode, object, "globalThis")) {
		return undefined;
	}
	if (object.type === "ObjectExpression" && key !== unknownValue) {
		return literalField(object, String(key), evaluate);
	}
	return unknownValue;
}

function stringMethod(fn, args, evaluate) {
	const name = getStaticPropertyName(fn.property);
	if (name === "toString" && !args.length) {
		const value = evaluate(fn.object);
		return typeof value === "string" ? value : unknownValue;
	}
	if (name !== "join" || fn.object.type !== "ArrayExpression" || args.length !== 1) {
		return unknownValue;
	}
	const parts = fn.object.elements.map(evaluate);
	if (evaluate(args[0]) !== "" || parts.some(part => typeof part !== "string")) {
		return unknownValue;
	}
	return parts.join("");
}

function readCall(node, evaluate, state) {
	const { sourceCode, selected } = state;
	const fn = selected(node.callee);
	if (node.optional && evaluate(fn) == null) {
		return undefined;
	}
	if (isGlobal(sourceCode, fn, "String") && node.arguments.length === 1) {
		const value = evaluate(node.arguments[0]);
		return typeof value === "string" ? value : unknownValue;
	}
	if (fn.type === "MemberExpression" && !fn.computed) {
		return stringMethod(fn, node.arguments, evaluate);
	}
	return invokedValue(fn, node.arguments, evaluate);
}

function invokedValue(fn, args, evaluate) {
	if (!isFunctionExpression(fn) || fn.async || fn.generator) {
		return unknownValue;
	}
	const values = args.map(evaluate);
	if (values.includes(unknownValue)) {
		return unknownValue;
	}
	if (fn.params.length) {
		return identityResult(fn, values);
	}
	if (fn.body.type === "BlockStatement" && fn.body.body.length === 0) {
		return undefined;
	}
	return evaluate(functionResult(fn));
}

function identityResult(fn, values) {
	const result = functionResult(fn);
	const [param] = fn.params;
	if (
		fn.params.length === 1 && param.type === "Identifier" && result?.type === "Identifier"
		&& param.name === result.name
	) {
		return values[0];
	}
	return unknownValue;
}

function readString(node, evaluate) {
	if (node.type === "TemplateLiteral") {
		return templateString(node, part => {
			const value = evaluate(part);
			return typeof value === "string" ? value : null;
		}) ?? unknownValue;
	}
	if (node.operator !== "+") {
		return unknownValue;
	}
	const left = evaluate(node.left);
	const right = evaluate(node.right);
	return typeof left === "string" && typeof right === "string" ? left + right : unknownValue;
}

function primitive(node, evaluate, { sourceCode }) {
	if (node.type === "Identifier") {
		if (isGlobal(sourceCode, node, "undefined")) {
			return undefined;
		}
		return evaluate(localInitializer(sourceCode, node));
	}
	if (node.type === "Literal" && !node.regex) {
		return node.value;
	}
	if (node.type === "TemplateLiteral" || node.type === "BinaryExpression") {
		return readString(node, evaluate);
	}
	return unknownValue;
}

const readers = {
	UnaryExpression: readUnary,
	LogicalExpression: readLogical,
	MemberExpression: readMember,
	CallExpression: readCall,
	SequenceExpression(node, evaluate) {
		let value = unknownValue;
		for (const part of node.expressions) {
			value = evaluate(part);
			if (value === unknownValue) {
				break;
			}
		}
		return value;
	},
};

// A conditional can select a function or object immediately used by its parent.
function resultExpression(selector, branch) {
	const parent = selector?.parent;
	if (parent?.type === "MemberExpression" && parent.object === selector) {
		return parent;
	}
	if (parent?.type === "CallExpression" && parent.callee === selector) {
		return parent;
	}
	return branch;
}

export const unknownValue = Symbol("unknown");

export function singleStatement(node) {
	if (node?.type !== "BlockStatement") {
		return node;
	}
	return node.body.length === 1 ? node.body[0] : null;
}

export function functionResult(fn) {
	if (
		!fn || (!isFunctionExpression(fn) && fn.type !== "FunctionDeclaration") || fn.async
		|| fn.generator
	) {
		return null;
	}
	if (fn.body.type !== "BlockStatement") {
		return fn.body;
	}
	const statement = singleStatement(fn.body);
	return statement?.type === "ReturnStatement" ? statement.argument : null;
}

// Only substitute the tested reference in the matching branch, never in a prior initializer.
export function literalValue(sourceCode, expression, match) {
	let remaining = 64;
	const selector = match?.selector;
	const state = {
		sourceCode,
		selected(node) {
			return unwrapValue(node === selector ? expression : node);
		},
	};
	function evaluate(input) {
		const node = unwrapValue(input);
		if (!node || --remaining < 0) {
			return unknownValue;
		}
		if (
			match?.subject && sameReference(sourceCode, node, match.subject)
			&& (node.range[0] >= expression.range[0] || stableReference(sourceCode, node))
		) {
			return match.value;
		}
		const read = readers[node.type] ?? primitive;
		return read(node, evaluate, state);
	}
	return evaluate(resultExpression(selector, expression));
}
