import { getStaticPropertyName, resolveVariable, unwrapExpression } from "./ast.js";

const NO_LOCAL_PROPERTY_ALIAS_MESSAGE =
	"Do not alias a property to a local name unless the name communicates snapshot/boundary intent.";

const DEFAULT_OPTIONS = {
	"allow-name-pattern":
		"(^|_)(original|snapshot|initial|previous|cached|bound)($|[A-Z_])|(Original|Snapshot|Initial|Previous|Cached|Bound)$",
};

function getOptions(context) {
	const raw = context.options?.[0] ?? {};

	return {
		sourceCode: context.sourceCode,
		allowWrapping: raw["allow-expression-wrapping"] ?? false,
		allowNamePattern: raw["allow-name-pattern"] ?? DEFAULT_OPTIONS["allow-name-pattern"],
	};
}

function constantValue(value, options) {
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

function templateString(value, evaluate) {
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

function staticString(node, options) {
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

function propertyName(node, key, options) {
	if (key.type === "PrivateIdentifier") {
		return key.name;
	}
	return node.computed ? staticString(key, options) : getStaticPropertyName(key);
}

function cursorRead(value) {
	const read = unwrapExpression(value);
	if (
		read?.type === "LogicalExpression" && read.operator === "??" && read.right.type === "Literal"
		&& read.right.value === null
	) {
		return unwrapExpression(read.left);
	}
	return read;
}

function isCursorStep(target, value) {
	const read = cursorRead(value);
	if (read?.type !== "MemberExpression") {
		return false;
	}
	const object = unwrapExpression(read.object);
	return object.type === "Identifier" && object.name === target.name;
}

function advancesCursor(options, node) {
	const initial = cursorRead(node.init);
	if (initial?.type !== "MemberExpression") {
		return false;
	}
	const name = propertyName(initial, initial.property, options);
	const [variable] = options.sourceCode.getDeclaredVariables(node);
	return variable?.references.some(reference => {
		if (
			!reference.isWrite() || reference.identifier.parent.operator !== "="
			|| !isCursorStep(node.id, reference.writeExpr)
		) {
			return false;
		}
		const step = cursorRead(reference.writeExpr);
		return name === propertyName(step, step.property, options);
	});
}

function bindingTarget(value) {
	return value.type === "AssignmentPattern" ? value.left : value;
}

function renamed(target, name) {
	return name != null && name !== target.name;
}

function arrayElement(value, index) {
	const array = unwrapExpression(value);
	if (array?.type !== "ArrayExpression" || !Number.isSafeInteger(index) || index < 0) {
		return null;
	}
	const spread = array.elements.findIndex(element => element?.type === "SpreadElement");
	return spread === -1 || index < spread ? array.elements[index] : null;
}

function aliasesMember(target, read, options) {
	if (read.computed && read.property.type === "Literal") {
		const element = arrayElement(read.object, Number(read.property.value));
		if (element) {
			return aliasesRead(target, element, options);
		}
	}
	return renamed(target, propertyName(read, read.property, options));
}

function aliasesRead(target, value, options) {
	const read = unwrapExpression(value);
	if (read?.type === "MemberExpression") {
		return aliasesMember(target, read, options);
	}
	if (read?.type === "AssignmentExpression" && read.operator === "=") {
		return aliasesRead(target, read.right, options);
	}
	if (!read || options.allowWrapping) {
		return false;
	}
	return aliasesWrapped(read, child => aliasesRead(target, child, options));
}

function aliasesWrapped(read, aliases) {
	if (read.type === "LogicalExpression") {
		return aliases(read.right) || (read.operator !== "&&" && aliases(read.left));
	}
	if (read.type === "ConditionalExpression") {
		return aliases(read.consequent) || aliases(read.alternate);
	}
	return read.type === "SequenceExpression" && aliases(read.expressions.at(-1));
}

function allowedByName(name, options) {
	if (options.allowNamePattern === "") {
		return false;
	}

	return new RegExp(options.allowNamePattern, "u").test(name);
}

export const noLocalPropertyAliasRule = {
	meta: {
		type: "suggestion",
		docs: {
			description: "Disallow local aliases for property reads unless the name states intent.",
			recommended: false,
		},
		schema: [
			{
				type: "object",
				properties: {
					"allow-expression-wrapping": { type: "boolean" },
					"allow-name-pattern": { type: "string" },
				},
				additionalProperties: false,
			},
		],
		messages: {
			noLocalPropertyAlias: NO_LOCAL_PROPERTY_ALIAS_MESSAGE,
		},
	},
	create(context) {
		const options = getOptions(context);

		const reported = new Set();
		function report(target) {
			if (reported.has(target) || allowedByName(target.name, options)) {
				return;
			}
			reported.add(target);
			context.report({ node: target, messageId: "noLocalPropertyAlias" });
		}

		function check(pattern, value) {
			const target = bindingTarget(unwrapExpression(pattern));
			if (target.type === "ArrayPattern") {
				for (const [index, element] of target.elements.entries()) {
					if (element) {
						check(element, arrayElement(value, index));
					}
				}
				return;
			}
			if (target.type === "Identifier" && aliasesRead(target, value, options)) {
				report(target);
			}
		}

		return {
			VariableDeclarator(node) {
				if (node.id.type === "Identifier" && advancesCursor(options, node)) {
					return;
				}
				check(node.id, node.init);
			},
			AssignmentPattern(node) {
				check(node.left, node.right);
			},
			AssignmentExpression(node) {
				if (
					!["=", "??=", "||=", "&&="].includes(node.operator) || isCursorStep(node.left, node.right)
				) {
					return;
				}
				check(node.left, node.right);
			},
			Property(node) {
				if (node.parent.type !== "ObjectPattern") {
					return;
				}
				const target = bindingTarget(node.value);
				const name = propertyName(node, node.key, options);
				if (target.type === "Identifier" && renamed(target, name)) {
					report(target);
				}
			},
		};
	},
};
