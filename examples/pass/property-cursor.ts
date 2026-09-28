export function countAncestors(element: Element): number {
	let count = 0;
	for (let area = element.parentElement; area; area = area.parentElement) {
		count += 1;
	}
	return count;
}
