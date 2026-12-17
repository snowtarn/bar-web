import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeHeader, encodeHeader } from "./header.ts";

test("a header comes back as it was written", () => {
  const header = {
    interfaceVersion: 7,
    blockBytes: 4096,
    base: [
      { offset: 0, bytes: Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8) },
      { offset: 1088, bytes: new Uint8Array(Float32Array.of(10, 10.5, 11, -3).buffer) },
    ],
    tableChanges: [{ frame: 30, table: 1, record: 2, bytes: Uint8Array.of(9, 9, 9, 9) }],
    defNames: [{ def: 12, bytes: new TextEncoder().encode("Pawn") }],
  };
  assert.deepEqual(decodeHeader(encodeHeader(header)), header);
});
