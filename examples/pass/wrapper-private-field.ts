type Reader = { read: () => string; close: () => void };

export class Row {
	#reader: Reader;

	constructor(reader: Reader) {
		this.#reader = reader;
	}

	public read(): string {
		return this.#reader.read();
	}

	public close(): void {
		this.#reader.close();
	}
}
