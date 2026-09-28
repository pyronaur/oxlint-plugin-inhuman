type Reader = { read: () => string };

export class Row {
	public reader: Reader;

	constructor(reader: Reader) {
		this.reader = reader;
	}

	public read(): string {
		return this.reader.read();
	}
}
