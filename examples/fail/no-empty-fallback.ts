export function lookupSubject(form: Map<string, { subjectId: number }>, name: string) {
	const { subjectId } = form.get(name) ?? {};
	return subjectId;
}

export function readStamp(row?: { stamp: number }) {
	const missing = { stamp: undefined } as const;
	const result = row ?? missing;
	const { stamp } = result;
	return stamp;
}
