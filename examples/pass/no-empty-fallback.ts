export function addToGroup(groups: Map<string, string[]>, key: string, item: string) {
	const group = groups.get(key) ?? [];
	group.push(item);
	groups.set(key, group);
}

export function normalizeItems(input: { items?: string[] }) {
	return input.items ?? [];
}

export function lookupSubject(form: Map<string, { subjectId: number }>, name: string) {
	const match = form.get(name);
	if (!match) {
		return { kind: "unmatched", name } as const;
	}
	return { kind: "matched", subjectId: match.subjectId } as const;
}

export function enabled(options?: { active?: boolean }) {
	const { active = false } = options ?? {};
	return active;
}
