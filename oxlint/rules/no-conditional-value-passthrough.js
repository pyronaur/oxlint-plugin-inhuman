import {
	isGlobal,
	memberKey,
	onlyRead,
	sameReference,
	unwrapValue,
} from "./passthrough-bindings.js";
import { findComparison } from "./passthrough-comparisons.js";
import {
	literalValue,
	singleStatement,
	unknownValue,
} from "./passthrough-values.js";

function formatValue(value) {
	if (typeof value === "bigint") {
		return String(value) + "n";
	}
	return JSON.stringify(value) ?? "undefined";
}

function report(context, branch, match) {
	const { sourceCode } = context;
	const result = literalValue(sourceCode, branch, match);
	if (!Object.is(result, match.value)) {
		return;
	}
	reportValue(context, branch, result);
}

function reportValue(context, branch, result) {
	const { sourceCode } = context;
	const label = branch.type === "TemplateLiteral"
		? sourceCode.getText(branch)
		: formatValue(result);
	context.report({
		node: branch,
		messageId: result == null ? "absence" : "specialCase",
		data: { value: label },
	});
}

// A zero branch can define a finite result where the arithmetic would be singular.
function singularAtZero(sourceCode, expression, subject) {
	const node = unwrapValue(expression);
	if (node.type === "CallExpression") {
		return logarithmOf(sourceCode, node, subject);
	}
	if (node.type !== "BinaryExpression" || !["+", "-", "*", "/", "%"].includes(node.operator)) {
		return false;
	}
	if (["/", "%"].includes(node.operator) && sameReference(sourceCode, node.right, subject)) {
		return true;
	}
	return singularAtZero(sourceCode, node.left, subject)
		|| singularAtZero(sourceCode, node.right, subject);
}

function logarithmOf(sourceCode, node, subject) {
	const { callee } = node;
	return callee.type === "MemberExpression" && isGlobal(sourceCode, callee.object, "Math")
		&& ["log", "log2", "log10"].includes(memberKey(sourceCode, callee))
		&& node.arguments.length === 1 && sameReference(sourceCode, node.arguments[0], subject);
}

function arithmeticException(context, match, other) {
	return match.value === 0 && match.subject
		&& singularAtZero(context.sourceCode, other, match.subject);
}

function checkConditional(context, node) {
	const match = findComparison(context.sourceCode, node.test);
	if (!match) {
		return;
	}
	const { consequent, alternate } = node;
	const other = match.equal ? alternate : consequent;
	if (arithmeticException(context, match, other)) {
		return;
	}
	const branch = match.equal ? consequent : alternate;
	const selector = onlyRead(context.sourceCode, node.parent) ?? node;
	report(context, branch, { ...match, selector });
}

function nextStatement(node) {
	const { parent } = node;
	if (parent.type !== "BlockStatement") {
		return null;
	}
	return parent.body[parent.body.indexOf(node) + 1];
}

function branchStatement(node) {
	const statement = singleStatement(node);
	if (statement || node?.type !== "BlockStatement" || node.body.length !== 2) {
		return statement;
	}
	const [first, last] = node.body;
	if (
		first.kind === "const" && first.declarations.length === 1
		&& first.declarations[0].init?.type === "Identifier"
	) {
		return last;
	}
	return null;
}

function assignment(statement) {
	const expression = singleStatement(statement)?.expression;
	return expression?.type === "AssignmentExpression" && expression.operator === "="
			&& expression.left.type === "Identifier"
		? expression
		: null;
}

function checkStatement(context, statement, match) {
	const branch = branchStatement(statement);
	if (branch?.type === "ReturnStatement") {
		if (branch.argument) {
			report(context, branch.argument, match);
			return;
		}
		if (match.value === undefined) {
			reportValue(context, branch, undefined);
		}
		return;
	}
	const write = assignment(branch);
	if (write && match.subject && sameReference(context.sourceCode, write.left, match.subject)) {
		report(context, write.right, match);
	}
}

function returnBranches(node, equal) {
	const { consequent, alternate } = node;
	const fallback = alternate ?? nextStatement(node);
	const other = singleStatement(equal ? fallback : consequent);
	return {
		selected: branchStatement(equal ? consequent : fallback),
		otherValue: other?.type === "ReturnStatement" ? other.argument : null,
	};
}

function checkReturn(context, node, match) {
	const { selected, otherValue } = returnBranches(node, match.equal);
	if (otherValue && arithmeticException(context, match, otherValue)) {
		return;
	}
	if (selected?.type === "ReturnStatement" && (selected.argument || otherValue)) {
		checkStatement(context, selected, match);
		return;
	}
	if (
		!match.equal && otherValue && match.value === undefined && isFinalGuard(node)
	) {
		reportValue(context, node, undefined);
	}
}

function isFinalGuard(node) {
	const { parent } = node;
	return !node.alternate && parent.type === "BlockStatement" && parent.parent.body === parent
		&& !nextStatement(node)
		&& ["FunctionExpression", "ArrowFunctionExpression", "FunctionDeclaration"].includes(
			parent.parent.type,
		);
}

function returnedAssignment(sourceCode, node) {
	const next = nextStatement(node);
	if (next?.type !== "ReturnStatement" || next.argument?.type !== "Identifier") {
		return null;
	}
	const write = assignment(node.consequent);
	return write && sameReference(sourceCode, write.left, next.argument) ? write : null;
}

function checkAssignedResult(context, node, match) {
	const write = returnedAssignment(context.sourceCode, node);
	if (!write) {
		return;
	}
	if (!node.alternate && !match.equal) {
		checkStatement(context, nextStatement(node), match);
		return;
	}
	if (match.subject && sameReference(context.sourceCode, write.left, match.subject)) {
		return;
	}
	const alternate = assignment(node.alternate);
	if (alternate && sameReference(context.sourceCode, write.left, alternate.left)) {
		report(context, match.equal ? write.right : alternate.right, match);
	}
}

function checkIf(context, node) {
	const match = findComparison(context.sourceCode, node.test);
	if (!match) {
		return;
	}
	const { consequent, alternate } = node;
	const selected = match.equal ? consequent : alternate;
	if (
		branchStatement(consequent)?.type === "ReturnStatement"
		&& (!alternate || branchStatement(alternate)?.type === "ReturnStatement")
	) {
		checkReturn(context, node, match);
		return;
	}
	if (assignment(consequent)) {
		checkAssignedResult(context, node, match);
	}
	checkStatement(context, selected, match);
}

function checkCase(context, node) {
	if (!node.test || node.consequent.length !== 1) {
		return;
	}
	const { cases } = node.parent;
	const previous = cases[cases.indexOf(node) - 1];
	if (
		previous
		&& !["ReturnStatement", "ThrowStatement", "BreakStatement"].includes(
			previous.consequent.at(-1)?.type,
		)
	) {
		return;
	}
	const value = literalValue(context.sourceCode, node.test);
	if (value !== unknownValue) {
		checkStatement(context, node.consequent[0], { subject: node.parent.discriminant, value });
	}
}

function checkLogicalChoice(context, node) {
	const left = unwrapValue(node.left);
	if (node.operator !== "||" || left.type !== "LogicalExpression" || left.operator !== "&&") {
		return;
	}

	const match = findComparison(context.sourceCode, left.left);
	if (!match) {
		return;
	}
	if (match.equal) {
		if (match.value) {
			report(context, left.right, match);
		}
		return;
	}
	if (
		node.parent.type === "CallExpression" && node.parent.callee === node
	) {
		report(context, node.right, { ...match, selector: node });
	}
}

export const noConditionalValuePassthroughRule = {
	meta: {
		type: "suggestion",
		docs: {
			description: "Flag branches that pass through the value established by a condition.",
			recommended: false,
		},
		schema: [],
		messages: {
			absence:
				"This branch passes through {{value}}. Check whether absence is valid here. Model it explicitly or reject missing data at the boundary. Avoid guards added solely to satisfy TypeScript.",
			specialCase:
				"This branch passes through {{value}}. Why does this value need special treatment? Model the distinction in the type system or handle it at the boundary.",
		},
	},
	create(context) {
		return {
			IfStatement(node) {
				checkIf(context, node);
			},
			SwitchCase(node) {
				checkCase(context, node);
			},
			LogicalExpression(node) {
				checkLogicalChoice(context, node);
			},
			ConditionalExpression(node) {
				checkConditional(context, node);
			},
		};
	},
};
