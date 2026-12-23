import { getStaticPropertyName, unwrapExpression } from "./ast.js";

const NO_LOCAL_PROPERTY_ALIAS_MESSAGE =
	"Do not alias a property to a local name unless the name communicates snapshot/boundary intent.";

const DEFAULT_OPTIONS = {
	"allow-name-pattern":
		"(^|_)(original|snapshot|initial|previous|cached|bound)($|[A-Z_])|(Original|Snapshot|Initial|Previous|Cached|Bound)$",
};

function getOptions(context) {
	const raw = context.options?.[0] ?? {};

	return {
		allowWrapping: raw["allow-expression-wrapping"] ?? false,
		allowNamePattern: raw["allow-name-pattern"] ?? DEFAULT_OPTIONS["allow-name-pattern"],
	};
}

function staticString(node) {
	const value = unwrapExpression(node);
	if (value.type === "Literal") {
		return getStaticPropertyName(value);
	}
	if (value.type === "TemplateLiteral" && value.expressions.length === 0) {
		return value.quasis[0].value.cooked;
	}
	if (value.type !== "BinaryExpression" || value.operator !== "+") {
		return null;
	}
	const left = staticString(value.left);
	const right = staticString(value.right);
	return left == null || right == null ? null : left + right;
}

function propertyName(node, key) {
	return node.computed ? staticString(key) : getStaticPropertyName(key);
}

function isCursorStep(target, value) {
	const read = unwrapExpression(value);
	if (read?.type !== "MemberExpression") {
		return false;
	}
	const object = unwrapExpression(read.object);
	return object.type === "Identifier" && object.name === target.name;
}

function advancesCursor(context, node) {
	const [variable] = context.sourceCode.getDeclaredVariables(node);
	return variable?.references.some(reference =>
		reference.isWrite() && isCursorStep(node.id, reference.writeExpr)
	);
}

function bindingTarget(value) {
	return value.type === "AssignmentPattern" ? value.left : value;
}

function renamed(target, name) {
	return name != null && name !== target.name;
}

function aliasesRead(target, value, options) {
	const read = unwrapExpression(value);
	if (read?.type === "MemberExpression") {
		return renamed(target, propertyName(read, read.property));
	}
	if (!read || options.allowWrapping) {
		return false;
	}
	const aliases = child => aliasesRead(target, child, options);
	if (read.type === "LogicalExpression") {
		return aliases(read.right) || aliases(read.left);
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

		function report(target) {
			if (allowedByName(target.name, options)) {
				return;
			}
			context.report({ node: target, messageId: "noLocalPropertyAlias" });
		}

		return {
			VariableDeclarator(node) {
				if (
					node.id.type !== "Identifier" || !aliasesRead(node.id, node.init, options)
					|| advancesCursor(context, node)
				) {
					return;
				}
				report(node.id);
			},
			AssignmentExpression(node) {
				const target = unwrapExpression(node.left);
				if (target.type !== "Identifier" || !["=", "??=", "||=", "&&="].includes(node.operator)) {
					return;
				}
				if (!isCursorStep(target, node.right) && aliasesRead(target, node.right, options)) {
					report(target);
				}
			},
			Property(node) {
				if (node.parent.type !== "ObjectPattern") {
					return;
				}
				const target = bindingTarget(node.value);
				const name = propertyName(node, node.key);
				if (target.type === "Identifier" && renamed(target, name)) {
					report(target);
				}
			},
		};
	},
};
