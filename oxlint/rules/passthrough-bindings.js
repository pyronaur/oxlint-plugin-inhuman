import { getStaticPropertyName, resolveVariable, unwrapExpression } from "./ast.js";
import { constantValue, staticString } from "./static-string.js";

function isReadOnlyUse(identifier, sourceCode) {
	const { parent } = identifier;
	if (parent.type !== "MemberExpression" || parent.object !== identifier) {
		return false;
	}
	return isReadOperation(parent, sourceCode);
}

function isReadOperation(member, sourceCode) {
	const { parent } = member;
	if (parent.type === "CallExpression" && parent.callee === member) {
		return ["includes", "indexOf", "some"].includes(memberKey(sourceCode, member));
	}
	return ![
		"AssignmentExpression",
		"UpdateExpression",
		"UnaryExpression",
		"ForOfStatement",
		"ForInStatement",
	].includes(parent.type);
}

function knownGetter(sourceCode, node) {
	const object = localInitializer(sourceCode, node.object);
	if (object?.type !== "ObjectExpression") {
		return false;
	}
	return object.properties.some(property =>
		property.kind === "get" && getStaticPropertyName(property.key) === memberKey(sourceCode, node)
	);
}

function matchingMembers(sourceCode, left, right) {
	if (left.type !== "MemberExpression" || knownGetter(sourceCode, left)) {
		return false;
	}
	const key = memberKey(sourceCode, left);
	return key != null && key === memberKey(sourceCode, right)
		&& sameReference(sourceCode, left.object, right.object);
}

export function unwrapValue(node) {
	return unwrapExpression(node, false);
}

export function binding(sourceCode, node) {
	return resolveVariable(sourceCode.getScope(node), node.name);
}

export function isGlobal(sourceCode, node, name) {
	return node?.type === "Identifier" && node.name === name
		&& !binding(sourceCode, node)?.defs.length;
}

export function memberKey(sourceCode, node) {
	return node.computed
		? staticString(node.property, { sourceCode })
		: getStaticPropertyName(node.property);
}

export function localInitializer(sourceCode, node) {
	if (node.type !== "Identifier") {
		return null;
	}
	return unwrapValue(constantValue(node, { sourceCode }));
}

// Only follow local collections that have not escaped or been modified.
export function localCollection(sourceCode, node) {
	const init = localInitializer(sourceCode, node);
	if (init?.type !== "ObjectExpression" && init?.type !== "ArrayExpression") {
		return node;
	}
	const references = binding(sourceCode, node).references;
	return references.every(ref => ref.init || isReadOnlyUse(ref.identifier, sourceCode))
		? init
		: node;
}

export function sameReference(sourceCode, left, right) {
	if (left.type !== right.type) {
		return false;
	}
	if (left.type === "Identifier") {
		return left.name === right.name && binding(sourceCode, left) === binding(sourceCode, right);
	}
	return matchingMembers(sourceCode, left, right);
}

export function stableReference(sourceCode, node) {
	if (node.type !== "Identifier") {
		return false;
	}
	const variable = binding(sourceCode, node);
	return variable?.references.every(ref => !ref.isWrite() || ref.init) ?? false;
}

export function onlyRead(sourceCode, declarator) {
	if (declarator?.type !== "VariableDeclarator" || declarator.id.type !== "Identifier") {
		return null;
	}
	const [variable] = sourceCode.getDeclaredVariables(declarator);
	const reads = variable?.references.filter(ref => !ref.init);
	return reads?.length === 1 && reads[0].isReadOnly() ? reads[0].identifier : null;
}
