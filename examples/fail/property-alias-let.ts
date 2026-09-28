export function getParentTag(element: Element): string | undefined {
	let parent = element.parentElement;
	return parent?.tagName;
}
