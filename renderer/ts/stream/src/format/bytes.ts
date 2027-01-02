// A file's bytes written one after the other and read again: numbers as varints (seven bits a
// byte), and runs of bytes after their length.

export class ByteSink {
  private data = new Uint8Array(1 << 16);
  length = 0;

  private reserve(n: number): void {
    if (this.length + n <= this.data.length) return;
    let size = this.data.length * 2;
    while (size < this.length + n) size *= 2;
    const grown = new Uint8Array(size);
    grown.set(this.data.subarray(0, this.length));
    this.data = grown;
  }

  varint(value: number): void {
    this.reserve(5);
    let v = value >>> 0;
    while (v >= 0x80) {
      this.data[this.length++] = (v & 0x7f) | 0x80;
      v >>>= 7;
    }
    this.data[this.length++] = v;
  }

  // Bytes as they are, after their length as a varint.
  raw(bytes: Uint8Array): void {
    this.varint(bytes.length);
    this.reserve(bytes.length);
    this.data.set(bytes, this.length);
    this.length += bytes.length;
  }

  bytes(): Uint8Array {
    return this.data.slice(0, this.length);
  }
}

export class ByteSource {
  private at = 0;
  private readonly data: Uint8Array;

  constructor(data: Uint8Array) {
    this.data = data;
  }

  get done(): boolean {
    return this.at >= this.data.length;
  }

  get left(): number {
    return this.data.length - this.at;
  }

  varint(): number {
    let value = 0;
    let shift = 0;
    for (;;) {
      if (this.at >= this.data.length) throw new Error("the file ends inside a number");
      const b = this.data[this.at++] as number;
      value += (b & 0x7f) * 2 ** shift;
      if (b < 0x80) return value;
      shift += 7;
    }
  }

  raw(): Uint8Array {
    const n = this.varint();
    if (this.at + n > this.data.length) throw new Error("the file ends inside a column");
    const out = this.data.subarray(this.at, this.at + n);
    this.at += n;
    return out;
  }
}
