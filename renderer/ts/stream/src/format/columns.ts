// Growable columns of numbers, written one after the other into a chunk: small
// counts as varints, 32-bit words as four byte planes (all low bytes, then the
// next ones...), so that a compressor sees runs of zeros where values are small
// or unchanged.

export class WordColumn {
  private data = new Uint32Array(1024);
  length = 0;

  push(value: number): void {
    if (this.length === this.data.length) {
      const grown = new Uint32Array(this.data.length * 2);
      grown.set(this.data);
      this.data = grown;
    }
    this.data[this.length++] = value >>> 0;
  }

  values(): Uint32Array {
    return this.data.subarray(0, this.length);
  }
}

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

  // A column: its length as a varint, then its four byte planes.
  words(values: Uint32Array): void {
    const n = values.length;
    this.varint(n);
    this.reserve(4 * n);
    for (let plane = 0; plane < 4; plane++) {
      const shift = plane * 8;
      const base = this.length + plane * n;
      for (let i = 0; i < n; i++) this.data[base + i] = (values[i] as number) >>> shift;
    }
    this.length += 4 * n;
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

  varint(): number {
    let value = 0;
    let shift = 0;
    for (;;) {
      if (this.at >= this.data.length) throw new Error("chunk ends inside a number");
      const b = this.data[this.at++] as number;
      value += (b & 0x7f) * 2 ** shift;
      if (b < 0x80) return value;
      shift += 7;
    }
  }

  raw(): Uint8Array {
    const n = this.varint();
    if (this.at + n > this.data.length) throw new Error("chunk ends inside a byte column");
    const out = this.data.subarray(this.at, this.at + n);
    this.at += n;
    return out;
  }

  // A column read in place: its values are taken from the byte planes as they
  // are asked for (no copy of the column).
  planes(): PlaneCursor {
    const n = this.varint();
    if (this.at + 4 * n > this.data.length) throw new Error("chunk ends inside a column");
    const cursor = new PlaneCursor(this.data.subarray(this.at, this.at + 4 * n), n);
    this.at += 4 * n;
    return cursor;
  }

  words(): Uint32Array {
    const n = this.varint();
    if (this.at + 4 * n > this.data.length) throw new Error("chunk ends inside a column");
    const out = new Uint32Array(n);
    for (let plane = 0; plane < 4; plane++) {
      const base = this.at + plane * n;
      const shift = plane * 8;
      for (let i = 0; i < n; i++)
        out[i] = ((out[i] as number) | ((this.data[base + i] as number) << shift)) >>> 0;
    }
    this.at += 4 * n;
    return out;
  }
}

// Reads a column's values in order, from its four byte planes.
export class PlaneCursor {
  private at = 0;
  private readonly planes: Uint8Array;
  private readonly n: number;

  constructor(planes: Uint8Array, n: number) {
    this.planes = planes;
    this.n = n;
  }

  next(): number {
    return this.get(this.at++);
  }

  // The value at place i (read out of order).
  get(i: number): number {
    if (i >= this.n) throw new Error("column read past its end");
    const p = this.planes;
    const n = this.n;
    return (
      ((p[i] as number) |
        ((p[i + n] as number) << 8) |
        ((p[i + 2 * n] as number) << 16) |
        ((p[i + 3 * n] as number) << 24)) >>>
      0
    );
  }
}

export const zigzag = (v: number) => ((v << 1) ^ (v >> 31)) >>> 0;
export const unzigzag = (u: number) => (u >>> 1) ^ -(u & 1);
