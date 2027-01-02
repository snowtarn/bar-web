import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { openRecording } from "./recording-run.mjs";

function fakeStorage({ room = Number.POSITIVE_INFINITY } = {}) {
  const file = [9, 9]; // left by an earlier run
  const handle = {
    truncate: (size) => file.splice(size),
    close() {},
    write(bytes, { at }) {
      if (at + bytes.length > room) return 0;
      file.splice(at, bytes.length, ...bytes);
      return bytes.length;
    },
  };
  const entry = { createSyncAccessHandle: async () => handle };
  return { file, getDirectory: async () => ({ getFileHandle: async () => entry }) };
}

async function mounted(storage = fakeStorage()) {
  const node = { stream_ops: { kept: true } };
  const FS = { mkdirTree() {}, writeFile() {}, lookupPath: () => ({ node }) };
  const recording = await openRecording("raw.gz", storage);
  recording.mount({ FS });
  return { ops: node.stream_ops, recording, file: storage.file };
}

test("the engine's writes go to the file, and the end tells their size and hash", async () => {
  const { ops, recording, file } = await mounted();
  const memory = Uint8Array.of(0, 1, 2, 3, 4);
  assert.equal(ops.write(null, memory, 1, 2, 0), 2);
  assert.equal(ops.write(null, memory, 3, 2, 2), 2);
  assert.deepEqual(file, [1, 2, 3, 4]);
  const sha256 = createHash("sha256")
    .update(Uint8Array.of(1, 2, 3, 4))
    .digest("hex");
  assert.deepEqual(recording.close(), { bytes: 4, sha256 });
});

test("a seek to the end knows the bytes written, and the other operations stay", async () => {
  const { ops } = await mounted();
  ops.write(null, Uint8Array.of(7, 8, 9), 0, 3, 0);
  assert.equal(ops.llseek({ position: 1 }, 0, 2), 3);
  assert.equal(ops.llseek({ position: 1 }, 1, 1), 2);
  assert.equal(ops.kept, true);
});

test("a write that does not fit, or is out of order, ends the run", async () => {
  const { ops } = await mounted(fakeStorage({ room: 2 }));
  assert.throws(() => ops.write(null, Uint8Array.of(1, 2, 3), 0, 3, 0), /does not fit/);
  assert.throws(() => ops.write(null, Uint8Array.of(1), 0, 1, 5), /out of order/);
});
