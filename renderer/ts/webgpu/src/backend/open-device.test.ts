import assert from "node:assert/strict";
import { test } from "node:test";
import { type GpuEnvironment, openGpu } from "./open-device.ts";
import { startRenderer } from "./renderer-start.ts";

// A fake WebGPU: an adapter with these features, or none, or one that throws.
interface Fake {
  adapter?: "none" | "throws";
  device?: "throws";
  features?: string[];
}

// destroyed: one entry per device destroyed.
function page(
  { adapter, device, features = [] }: Fake = {},
  secure = true,
): GpuEnvironment & { destroyed: boolean[] } {
  const destroyed: boolean[] = [];
  const fakeDevice = { destroy: () => destroyed.push(true) };
  const fakeAdapter = {
    features: new Set(features),
    requestDevice: async (descriptor: GPUDeviceDescriptor) => {
      if (device === "throws") throw new Error("device refused");
      return Object.assign(fakeDevice, { descriptor });
    },
  };
  const gpu = {
    requestAdapter: async () => {
      if (adapter === "throws") throw new Error("adapter refused");
      return adapter === "none" ? null : fakeAdapter;
    },
    getPreferredCanvasFormat: () => "bgra8unorm",
  };
  return { secureContext: secure, gpu: gpu as unknown as GPU, destroyed };
}

const noGpu: GpuEnvironment = { secureContext: true, gpu: undefined };

test("a device with those of the optional features the adapter has", async () => {
  const opened = await openGpu(page({ features: ["timestamp-query", "shader-f16"] }));
  assert.equal(opened.ok, true);
  assert.deepEqual(opened.ok && opened.features, ["timestamp-query"]);
});

test("each way of failing has its own reason", async () => {
  const reasons = await Promise.all([
    openGpu(page({}, false)),
    openGpu(noGpu),
    openGpu(page({ adapter: "none" })),
    openGpu(page({ adapter: "throws" })),
    openGpu(page({ device: "throws" })),
  ]);
  assert.deepEqual(
    reasons.map((r) => (r.ok ? "ok" : r.reason)),
    ["insecure-context", "no-webgpu", "no-adapter", "adapter-failed", "device-failed"],
  );
});

test("WebGPU starts with its device when an adapter is offered", async () => {
  const start = await startRenderer(null, page(), () => true);
  assert.equal(start.choice.renderer, "webgpu");
  assert.ok(start.gpu?.device);
  assert.ok(start.pipelines);
  assert.equal(start.gpuFailure, null);
});

test("a page without HTTPS says so, and draws with WebGL2", async () => {
  const start = await startRenderer(null, page({}, false), () => true);
  assert.equal(start.choice.renderer, "webgl2");
  assert.equal(start.gpuFailure?.reason, "insecure-context");
  assert.match(start.choice.message ?? "", /not opened over HTTPS/);
});

test("a browser without WebGPU is told apart from one offering no adapter", async () => {
  const without = await startRenderer(null, noGpu, () => true);
  const noAdapter = await startRenderer(null, page({ adapter: "none" }), () => true);
  assert.match(without.choice.message ?? "", /does not have WebGPU/);
  assert.match(noAdapter.choice.message ?? "", /no graphics adapter/);
});

test("a device that fails to start falls back to WebGL2 with the browser's detail", async () => {
  const start = await startRenderer(null, page({ device: "throws" }), () => true);
  assert.equal(start.choice.renderer, "webgl2");
  assert.equal(start.gpuFailure?.reason, "device-failed");
  assert.match(start.gpuFailure?.detail ?? "", /device refused/);
});

test("without WebGL2 either, nothing starts and the message says why", async () => {
  const start = await startRenderer(null, noGpu, () => false);
  assert.equal(start.choice.renderer, null);
  assert.match(start.choice.message ?? "", /WebGL2 either/);
});

test("forcing WebGL2 lets the WebGPU device go", async () => {
  const env = page();
  const start = await startRenderer("webgl2", env, () => true);
  assert.equal(start.choice.renderer, "webgl2");
  assert.equal(start.gpu, null);
  assert.deepEqual(env.destroyed, [true]);
});
