export function indexTags(tags: string[]) {
	const groups = new Map<string, string[]>();
	for (const tag of tags) {
		const key = tag.toLowerCase();
		groups.set(key, [...(groups.get(key) ?? []), tag]);
	}
	return groups;
}
