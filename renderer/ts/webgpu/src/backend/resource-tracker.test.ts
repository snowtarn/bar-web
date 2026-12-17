import assert from "node:assert/strict";
import { test } from "node:test";
import { trackResources } from "./resource-tracker.ts";

// A device that makes resources which know whether they were destroyed.
function fakeDevice() {
  const made: { destroyed: boolean; destroy(): void }[] = [];
  const make = () => {
    const resource = {
      destroyed: false,
      destroy() {
        resource.destroyed = true;
      },
    };
    made.push(resource);
    return resource;
  };
  const device = {
    queue: { name: "queue" },
    createBuffer: make,
    createTexture: make,
    createSampler: () => ({}),
    label: "device",
    // a method that needs the real device as `this`, as the browser's do
    whoAmI(this: unknown) {
      return this === device;
    },
  };
  return { device: device as unknown as GPUDevice, made };
}

test("destroying all frees the buffers and textures made through the tracked device", () => {
  const { device, made } = fakeDevice();
  const tracker = trackResources(device);
  tracker.device.createBuffer({ size: 4, usage: 0 });
  tracker.device.createTexture({ size: [1, 1], format: "rgba8unorm", usage: 0 });
  assert.equal(tracker.alive, 2);
  tracker.destroyAll();
  assert.deepEqual(
    made.map((r) => r.destroyed),
    [true, true],
  );
  assert.equal(tracker.alive, 0);
});

test("what is not a buffer or a texture is not kept", () => {
  const { device } = fakeDevice();
  const tracker = trackResources(device);
  tracker.device.createSampler({});
  assert.equal(tracker.alive, 0);
});

test("the tracked device is the real one in every other way", () => {
  const { device } = fakeDevice();
  const tracked = trackResources(device).device;
  assert.equal(tracked.queue, device.queue);
  assert.equal(tracked.label, "device");
  assert.equal((tracked as unknown as { whoAmI(): boolean }).whoAmI(), true);
});
