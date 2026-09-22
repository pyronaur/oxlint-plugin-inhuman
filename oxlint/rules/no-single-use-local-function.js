import { isFunctionExpression } from "./ast.js";

const NO_SINGLE_USE_LOCAL_FUNCTION_MESSAGE =
	"This local function is referenced once. Inline it at its use site or remove the unnecessary definition.";

const DEFAULT_SINGLE_USE_LOCAL_FUNCTION_OPTIONS = {
	predicateNamePattern: "^(is|has|can|should|must|needs|will)[A-Z_]",
};

function collectExportReferences(node, references) {
	for (const specifier of node.specifiers ?? []) {
		if (specifier.local?.type === "Identifier") {
			references.add(specifier.local);
		}
	}
}

function collectDefaultExportReference(node, references) {
	if (node.declaration?.type !== "Identifier") {
		return;
	}

	references.add(node.declaration);
}

function wasPreviouslySupportedDirectCall(reference) {
	const identifier = reference.identifier;
	const parent = identifier.parent;

	return (
		parent?.type === "CallExpression"
		&& parent.callee === identifier
		&& parent.arguments.length > 0
	);
}

function singleReadReference(variable) {
	const readReferences = variable.references.filter((reference) => reference.isRead());
	return readReferences.length === 1 ? readReferences[0] : null;
}

function shouldIgnoreFunctionName(name, predicateNamePattern) {
	return predicateNamePattern !== "" && new RegExp(predicateNamePattern, "u").test(name);
}

function getSingleUseLocalFunctionOptions(context) {
	const raw = context.options?.[0] ?? {};
	const settings = context.settings?.inhuman ?? {};

	return {
		predicateNamePattern: raw.predicateNamePattern
			?? settings.predicateNamePattern
			?? DEFAULT_SINGLE_USE_LOCAL_FUNCTION_OPTIONS.predicateNamePattern,
	};
}

function maybeCandidate(input) {
	if (shouldIgnoreFunctionName(input.name, input.options.predicateNamePattern)) {
		return null;
	}

	return {
		bindingNode: input.bindingNode,
		functionNode: input.functionNode,
		id: input.id,
		name: input.name,
	};
}

function variableCandidate(options, node) {
	if (node.id?.type !== "Identifier" || !isFunctionExpression(node.init)) {
		return null;
	}

	return maybeCandidate({
		bindingNode: node,
		functionNode: node.init,
		id: node.id,
		name: node.id.name,
		options,
	});
}

function declaredVariable(context, candidate) {
	return context.sourceCode
		.getDeclaredVariables(candidate.bindingNode)
		.find((declared) => declared.name === candidate.name);
}

function directlyExported(candidate) {
	const declaration = candidate.bindingNode.type === "VariableDeclarator"
		? candidate.bindingNode.parent
		: candidate.bindingNode;
	const parent = declaration?.parent;
	return parent?.type === "ExportNamedDeclaration"
		|| parent?.type === "ExportDefaultDeclaration";
}

function exportedByReference(variable, exportReferences) {
	return variable.references.some((reference) => exportReferences.has(reference.identifier));
}

function isExported(candidate, variable, exportReferences) {
	return directlyExported(candidate) || exportedByReference(variable, exportReferences);
}

function isDeclarationWrite(candidate, reference) {
	return candidate.bindingNode.type === "VariableDeclarator"
		&& reference.identifier === candidate.id;
}

function isReassigned(candidate, variable) {
	return variable.references.some((reference) =>
		reference.isWrite() && !isDeclarationWrite(candidate, reference)
	);
}

function resolveVariable(scope, name) {
	let current = scope;
	while (current != null) {
		const variable = current.set?.get(name);
		if (variable != null) {
			return variable;
		}
		current = current.upper;
	}
	return null;
}

function preservesCapturedBindings(context, candidate, useReference) {
	const functionScope = context.sourceCode.getScope(candidate.functionNode);
	return functionScope.through.every((reference) =>
		resolveVariable(useReference.from, reference.identifier.name) === reference.resolved
	);
}

function canMoveToUse(context, candidate, reference) {
	return wasPreviouslySupportedDirectCall(reference)
		|| preservesCapturedBindings(context, candidate, reference);
}

function reportCandidate(context, candidate, exportReferences) {
	const variable = declaredVariable(context, candidate);
	if (variable == null || isExported(candidate, variable, exportReferences)) {
		return;
	}
	const reference = singleReadReference(variable);
	if (
		reference == null
		|| isReassigned(candidate, variable)
		|| !canMoveToUse(context, candidate, reference)
	) {
		return;
	}
	context.report({
		node: candidate.id,
		messageId: "noSingleUseLocalFunction",
	});
}

export const noSingleUseLocalFunctionRule = {
	meta: {
		type: "suggestion",
		docs: {
			description: "Disallow local functions that are referenced once.",
			recommended: false,
		},
		schema: [
			{
				type: "object",
				properties: {
					predicateNamePattern: { type: "string" },
				},
				additionalProperties: false,
			},
		],
		messages: {
			noSingleUseLocalFunction: NO_SINGLE_USE_LOCAL_FUNCTION_MESSAGE,
		},
	},
	create(context) {
		const options = getSingleUseLocalFunctionOptions(context);
		const candidates = [];
		const exportReferences = new Set();

		return {
			FunctionDeclaration(node) {
				if (node.id == null) {
					return;
				}

				const candidate = maybeCandidate({
					bindingNode: node,
					functionNode: node,
					id: node.id,
					name: node.id.name,
					options,
				});
				if (candidate != null) {
					candidates.push(candidate);
				}
			},

			VariableDeclarator(node) {
				const candidate = variableCandidate(options, node);
				if (candidate != null) {
					candidates.push(candidate);
				}
			},

			ExportNamedDeclaration(node) {
				collectExportReferences(node, exportReferences);
			},

			ExportDefaultDeclaration(node) {
				collectDefaultExportReference(node, exportReferences);
			},

			"Program:exit"() {
				for (const candidate of candidates) {
					reportCandidate(context, candidate, exportReferences);
				}
			},
		};
	},
};
