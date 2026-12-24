import { isFunctionExpression, sameKey } from "./ast.js";
import {
	binding,
	isGlobal,
	localInitializer,
	memberKey,
	unwrapValue,
} from "./passthrough-bindings.js";

const loops = new Set([
	"ForStatement",
	"ForInStatement",
	"ForOfStatement",
	"WhileStatement",
	"DoWhileStatement",
]);

function enclosingFunction(node) {
	for (let current = node.parent; current; current = current.parent) {
		if (current.type === "FunctionDeclaration" || isFunctionExpression(current)) {
			return current;
		}
	}
	return null;
}

function methodReceiver(sourceCode, call, method) {
	if (call?.type !== "CallExpression" || call.callee.type !== "MemberExpression") {
		return null;
	}
	const { object } = call.callee;
	return object.type === "Identifier" && memberKey(sourceCode, call.callee) === method
		? object
		: null;
}

function copiedGroup(array) {
	if (array?.type !== "ArrayExpression" || array.elements.length < 2) {
		return null;
	}
	const [first, ...items] = array.elements;
	if (first?.type !== "SpreadElement" || items.includes(null)) {
		return null;
	}
	const fallback = unwrapValue(first.argument);
	if (fallback.type !== "LogicalExpression" || !["??", "||"].includes(fallback.operator)) {
		return null;
	}
	const empty = unwrapValue(fallback.right);
	return empty.type === "ArrayExpression" && !empty.elements.length
		? unwrapValue(fallback.left)
		: null;
}

function outerLoop(call, block) {
	for (let node = call.parent; node; node = node.parent) {
		if (node.parent === block && loops.has(node.type)) {
			return node;
		}
	}
	return null;
}

function ownsGroups(sourceCode, write, read) {
	const init = localInitializer(sourceCode, write);
	if (
		init?.type !== "NewExpression" || init.arguments.length
		|| !isGlobal(sourceCode, init.callee, "Map")
	) {
		return false;
	}
	const variable = binding(sourceCode, write);
	const { node } = variable.defs[0];
	const owner = enclosingFunction(node);
	if (!owner || owner !== enclosingFunction(write)) {
		return false;
	}
	const loop = outerLoop(write, node.parent.parent);
	if (!loop || node.range[0] > loop.range[0]) {
		return false;
	}
	// A later function declaration can be called during the loop and retain a snapshot.
	return variable.references.every(({ identifier }) =>
		identifier === node.id || identifier === write || identifier === read
		|| (identifier.range[0] >= loop.range[1] && enclosingFunction(identifier) === owner)
	);
}

function checkAppend(context, call) {
	const write = methodReceiver(context.sourceCode, call, "set");
	if (!write || call.arguments.length !== 2) {
		return;
	}
	const get = copiedGroup(unwrapValue(call.arguments[1]));
	const read = methodReceiver(context.sourceCode, get, "get");
	if (!read || read.name !== write.name || get.arguments.length !== 1) {
		return;
	}
	if (
		sameKey(unwrapValue(call.arguments[0]), unwrapValue(get.arguments[0]))
		&& ownsGroups(context.sourceCode, write, read)
	) {
		context.report({ node: call, messageId: "appendCopy" });
	}
}

export const noMapAppendCopyRule = {
	meta: {
		type: "suggestion",
		docs: { description: "Avoid copying a local map bucket on every append.", recommended: false },
		schema: [],
		messages: {
			appendCopy:
				"Repeated keys copy the entire group on each append. Initialize one array per key and append in place. If keys are unique, store the new array directly.",
		},
	},
	create(context) {
		return {
			ExpressionStatement(statement) {
				checkAppend(context, unwrapValue(statement.expression));
			},
		};
	},
};
