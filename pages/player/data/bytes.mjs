// Varints (7 bits a byte, low first) and zigzag signed values: the cursor track's bytes.

// Bytes as lower-case hex, two digits each.
export function hex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export class ByteWriter {
  constructor() {
    this.bytes = [];
  }

  u8(v) {
    this.bytes.push(v & 0xff);
  }

  varint(v) {
    if (!Number.isInteger(v) || v < 0) throw new Error(`not a varint: ${v}`);
    while (v >= 0x80) {
      this.bytes.push((v & 0x7f) | 0x80);
      v = Math.floor(v / 0x80);
    }
    this.bytes.push(v);
  }

  signed(v) {
    this.varint(v < 0 ? -2 * v - 1 : 2 * v);
  }

  finish() {
    return Uint8Array.from(this.bytes);
  }
}

export class ByteReader {
  constructor(bytes) {
    this.bytes = bytes;
    this.at = 0;
  }

  u8() {
    if (this.at >= this.bytes.length) throw new Error("the cursor track ends early");
    return this.bytes[this.at++];
  }

  varint() {
    let v = 0;
    let scale = 1;
    for (;;) {
      const b = this.u8();
      v += (b & 0x7f) * scale;
      if (b < 0x80) return v;
      scale *= 0x80;
      if (scale > 2 ** 49) throw new Error("a varint in the cursor track is too long");
    }
  }

  signed() {
    const v = this.varint();
    return v % 2 === 0 ? v / 2 : -(v + 1) / 2;
  }

  get done() {
    return this.at === this.bytes.length;
  }
}
