export function byCategory(products: { category: string; sku: string }[]) {
	const skus = new Map<string, string[]>();
	for (const { category, sku } of products) {
		skus.getOrInsertComputed(category, () => []).push(sku);
	}
	return skus;
}
