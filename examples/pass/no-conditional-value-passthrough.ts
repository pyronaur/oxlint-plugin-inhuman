export function displayName(name: string | null) {
	return name === null ? "Anonymous" : name.trim();
}

export function entropyTerm(probability: number) {
	return probability === 0 ? 0 : probability * Math.log(probability);
}

export function serializeWidth(width: number | "auto") {
	return typeof width === "number" ? `${width}px` : width;
}
