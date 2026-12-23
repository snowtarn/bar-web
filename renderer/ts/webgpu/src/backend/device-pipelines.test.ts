import assert from "node:assert/strict";
import test from "node:test";
import type { PipelineSpec } from "../passes/pipeline.ts";
import { RENDER_PIPELINES } from "../passes/pipelines.ts";
import { SKY_SHADER } from "../shaders/wgsl.ts";
import { DevicePipelines } from "./device-pipelines.ts";

const RENDER_COUNT = Object.keys(RENDER_PIPELINES).length;
// Drawn into textures of their own (the shadow map, the light map), one sample a pixel whatever the frame has.
const MAP_COUNT = Object.values<PipelineSpec>(RENDER_PIPELINES).filter(
  (spec) => spec.depthOnly || spec.colours,
).length;

Object.assign(globalThis, { GPUShaderStage: { VERTEX: 1, FRAGMENT: 2 } });

type Descriptor = GPURenderPipelineDescriptor;

/** A device that counts what it makes; pipelines of the shader `broken` fail when made ahead. */
function fakeDevice(broken?: string) {
  const ahead: Descriptor[] = [];
  const atOnce: Descriptor[] = [];
  const device = {
    pushErrorScope: () => {},
    popErrorScope: async () => null,
    createShaderModule: ({ code }: { code: string }) => ({ code }),
    createBindGroupLayout: () => ({}),
    createPipelineLayout: () => ({}),
    createComputePipelineAsync: async () => ({ made: "ahead" }),
    createRenderPipelineAsync: async (descriptor: Descriptor) => {
      ahead.push(descriptor);
      if (codeOf(descriptor) === broken) throw new Error("GPUPipelineError");
      return { made: "ahead" };
    },
    createRenderPipeline: (descriptor: Descriptor) => {
      atOnce.push(descriptor);
      return { made: "at once" };
    },
  } as unknown as GPUDevice;
  return { device, ahead, atOnce };
}

const codeOf = ({ vertex }: Descriptor) => (vertex.module as unknown as { code: string }).code;

test("every pipeline is made ahead, none at once", async () => {
  const { device, ahead, atOnce } = fakeDevice();
  const { render, target } = await new DevicePipelines(device, "bgra8unorm").take(4);
  assert.equal(ahead.length, RENDER_COUNT);
  assert.equal(atOnce.length, 0);
  assert.deepEqual(Object.keys(render), Object.keys(RENDER_PIPELINES));
  assert.equal(target.samples, 4);
});

test("pipelines started early are the ones taken, by every renderer", async () => {
  const { device, ahead } = fakeDevice();
  const pipelines = new DevicePipelines(device, "bgra8unorm");
  pipelines.start(4);
  assert.equal(ahead.length, RENDER_COUNT);
  await pipelines.take(4);
  await pipelines.take(4);
  assert.equal(ahead.length, RENDER_COUNT);
});

test("another number of samples than started with is made when taken", async () => {
  const { device, ahead } = fakeDevice();
  const pipelines = new DevicePipelines(device, "bgra8unorm");
  pipelines.start(1);
  await pipelines.take(4);
  const samples = ahead.map((descriptor) => descriptor.multisample?.count);
  assert.equal(samples.filter((count) => count === 4).length, RENDER_COUNT - MAP_COUNT);
});

test("one that fails is made again at once when taken, for the device to tell of", async () => {
  const { device, atOnce } = fakeDevice(SKY_SHADER);
  const pipelines = new DevicePipelines(device, "bgra8unorm");
  pipelines.start();
  await new Promise(setImmediate);
  assert.equal(atOnce.length, 0);
  const { render } = await pipelines.take();
  assert.deepEqual(atOnce.map(codeOf), [SKY_SHADER]);
  assert.deepEqual(render.sky, { made: "at once" });
  assert.deepEqual(render.terrain, { made: "ahead" });
});
