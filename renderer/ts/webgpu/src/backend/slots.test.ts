import assert from "node:assert/strict";
import { test } from "node:test";
import { SlotBuffer } from "./slots.ts";

test("only the floats from the first changed one on are written, where they are", (t) => {
  Object.assign(globalThis, { GPUBufferUsage: { COPY_DST: 8, COPY_SRC: 4 } });
  t.after(() => Reflect.deleteProperty(globalThis, "GPUBufferUsage"));
  const written: unknown[][] = [];
  const queue = { writeBuffer: (_: unknown, ...rest: unknown[]) => written.push(rest) };
  const device = { queue, createBuffer: () => ({}) } as unknown as GPUDevice;
  const data = new Float32Array(32);
  new SlotBuffer(device, 0, 16).write(data, 24, 20);
  assert.deepEqual(written, [[80, data, 20, 4]]);
});
