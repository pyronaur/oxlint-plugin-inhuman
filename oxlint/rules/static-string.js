import { getStaticPropertyName, resolveVariable, unwrapExpression } from "./ast.js";

function stringValue(value, evaluate, options) {
	if (value.type === "Identifier") {
		return evaluate(constantValue(value, options));
	}
	if (value.type === "Literal") {
		return getStaticPropertyName(value);
	}
	if (value.type === "TemplateLiteral") {
		return templateString(value, evaluate);
	}
	if (value.type !== "BinaryExpression" || value.operator !== "+") {
		return null;
	}
	const left = evaluate(value.left);
	const right = evaluate(value.right);
	return left == null || right == null ? null : left + right;
}

export function templateString(value, evaluate) {
	let cooked = value.quasis[0].value.cooked;
	for (const [index, expression] of value.expressions.entries()) {
		const part = evaluate(expression);
		if (part == null) {
			return null;
		}
		cooked += part + value.quasis[index + 1].value.cooked;
	}
	return cooked;
}

export function constantValue(value, options) {
	const scope = options.sourceCode.getScope(value);
	const variable = resolveVariable(scope, value.name);
	const node = variable?.defs[0]?.node;
	if (
		node?.type !== "VariableDeclarator" || node.id.type !== "Identifier"
		|| node.parent.kind !== "const"
	) {
		return null;
	}
	return node.init;
}

export function staticString(node, options) {
	// Limit recursive constant expansion, including cyclic definitions.
	let remaining = 100;
	function evaluate(expression) {
		const value = unwrapExpression(expression);
		if (!value || --remaining < 0) {
			return null;
		}
		return stringValue(value, evaluate, options);
	}
	return evaluate(node);
}
