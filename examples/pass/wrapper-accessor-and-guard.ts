type Reader = { read: () => string };
type Row = "a" | "b";

function listRows(): string[] {
	return ["a", "b"];
}

function checkRow(value: string): asserts value is Row {
	if (!listRows().includes(value)) {
		throw new Error(`Unknown row ${value}`);
	}
}

export function isRow(value: string): value is Row {
	return listRows().includes(value);
}

export function assertRow(value: string): asserts value is Row {
	return checkRow(value);
}

export class LiveRow {
	#reader: Reader;

	constructor(reader: Reader) {
		this.#reader = reader;
	}

	public get value(): string {
		return this.#reader.read();
	}

	public set value(next: string) {
		this.#write(next);
	}

	#write(next: string): void {
		void next;
	}
}

export function createLiveRow(reader: Reader): { readonly value: string } {
	return {
		get value(): string {
			return reader.read();
		},
	};
}
