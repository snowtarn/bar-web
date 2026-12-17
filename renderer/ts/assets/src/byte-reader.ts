import { AssetError } from "./errors.ts";

/** Little-endian reads from a byte array. Every access is bounds checked. */
export class ByteReader {
  readonly bytes: Uint8Array;
  readonly #view: DataView;
  readonly #what: string;

  constructor(bytes: Uint8Array, what: string) {
    this.bytes = bytes;
    this.#what = what;
    this.#view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  get length(): number {
    return this.bytes.length;
  }

  /** Throws unless `length` bytes starting at `offset` lie inside the data. */
  check(offset: number, length: number, field: string): void {
    const valid =
      Number.isInteger(offset) && Number.isInteger(length) && offset >= 0 && length >= 0;
    if (!valid || offset + length > this.bytes.length) {
      throw new AssetError(
        `${this.#what}: ${field} (${length} bytes at ${offset}) is outside the file (${this.bytes.length} bytes)`,
      );
    }
  }

  u8(offset: number, field: string): number {
    this.check(offset, 1, field);
    return this.#view.getUint8(offset);
  }

  u16(offset: number, field: string): number {
    this.check(offset, 2, field);
    return this.#view.getUint16(offset, true);
  }

  i32(offset: number, field: string): number {
    this.check(offset, 4, field);
    return this.#view.getInt32(offset, true);
  }

  u32(offset: number, field: string): number {
    this.check(offset, 4, field);
    return this.#view.getUint32(offset, true);
  }

  f32(offset: number, field: string): number {
    this.check(offset, 4, field);
    return this.#view.getFloat32(offset, true);
  }

  /** A view (no copy) of `length` bytes at `offset`. */
  slice(offset: number, length: number, field: string): Uint8Array {
    this.check(offset, length, field);
    return this.bytes.subarray(offset, offset + length);
  }

  /** The `length` bytes at `offset` as an owned, aligned copy. */
  copy(offset: number, length: number, field: string): Uint8Array {
    // `new Uint8Array(view)` always copies; `Buffer#slice` would not.
    return new Uint8Array(this.slice(offset, length, field));
  }

  /** A zero-terminated string; the terminator must lie inside the data. */
  cstring(offset: number, field: string): { text: string; end: number } {
    this.check(offset, 0, field);
    const end = this.bytes.indexOf(0, offset);
    if (end < 0) {
      throw new AssetError(`${this.#what}: ${field} at ${offset} is not terminated`);
    }
    const text = new TextDecoder("latin1").decode(this.bytes.subarray(offset, end));
    return { text, end: end + 1 };
  }
}
