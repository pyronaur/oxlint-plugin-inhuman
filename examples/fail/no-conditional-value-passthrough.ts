export function portraitFile(
	entry: { portrait?: string },
	portraits: Record<string, { portrait_file: string }>,
) {
	return entry.portrait === undefined ? undefined : portraits[entry.portrait]?.portrait_file;
}

export function fruitLabel(fruit: string) {
	return "banana" !== fruit ? fruit.toUpperCase() : "banana";
}

export function cents(dollars?: number) {
	if (dollars === undefined) {
		return;
	}
	return dollars * 100;
}
