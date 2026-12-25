import assert from "node:assert/strict";
import test from "node:test";
import type { Fires } from "../../../scene/dist/index.js";
import { FireGpu } from "./fires.ts";

Object.assign(globalThis, {
  GPUBuffer: class {},
  GPUBufferUsage: { STORAGE: 128, COPY_DST: 8, COPY_SRC: 4 },
});

test("fires laid before the pipeline is made are drawn once it is", () => {
  let pipeline: GPURenderPipeline | null = null;
  let writes = 0;
  const device = {
    createBuffer: () => ({}),
    createBindGroup: () => ({}),
    queue: { writeBuffer: () => writes++ },
  } as unknown as GPUDevice;
  const drawn: number[][] = [];
  const pass = {
    setPipeline: () => {},
    setBindGroup: () => {},
    draw: (...counts: number[]) => drawn.push(counts),
  } as unknown as GPURenderPassEncoder;
  const buffer = {} as GPUBuffer;
  const fires = new FireGpu(device, () => pipeline, buffer, buffer);

  const laid = { drawn: 5, reads: 1, runCount: 1, runs: [0, 5], data: new Float32Array(1) };
  fires.upload(laid as unknown as Fires);
  fires.draw(pass);
  assert.equal(writes, 1);
  assert.deepEqual(drawn, []);

  pipeline = { getBindGroupLayout: () => ({}) } as unknown as GPURenderPipeline;
  fires.draw(pass);
  assert.deepEqual(drawn, [[6, 5]]);
});
