import assert from "node:assert/strict";
import { AssetError } from "../errors.ts";

/** Parsing must either succeed or throw `AssetError`; never any other exception. */
export function parsesOrFailsCleanly(parse: (bytes: Uint8Array) => unknown, bytes: Uint8Array) {
  try {
    parse(bytes);
  } catch (error) {
    assert.ok(error instanceof AssetError, `unexpected ${String(error)}`);
  }
}

/** Every strict prefix of a file whose last byte is used must be rejected with `AssetError`. */
export function rejectsEveryPrefix(parse: (bytes: Uint8Array) => unknown, bytes: Uint8Array) {
  for (let length = 0; length < bytes.length; length++) {
    assert.throws(() => parse(bytes.subarray(0, length)), AssetError, `prefix of ${length} bytes`);
  }
}

/** Overwrite each byte of the first `limit` bytes with several values: no crash allowed. */
export function survivesCorruptedBytes(
  parse: (bytes: Uint8Array) => unknown,
  bytes: Uint8Array,
  limit = bytes.length,
) {
  for (let at = 0; at < Math.min(limit, bytes.length); at++) {
    for (const value of [0x00, 0x7f, 0x80, 0xff]) {
      const copy = bytes.slice();
      copy[at] = value;
      parsesOrFailsCleanly(parse, copy);
    }
  }
}
