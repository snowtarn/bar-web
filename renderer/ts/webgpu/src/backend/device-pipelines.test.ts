import assert from "node:assert/strict";
import test from "node:test";
import type { PipelineSpec } from "../passes/pipeline.ts";
import { FIRST_PIPELINES, LATER_PIPELINES } from "../passes/pipelines.ts";
import { SKY_SHADER } from "../shaders/wgsl.ts";
import { DevicePipelines } from "./device-pipelines.ts";
import { codeOf, fakeDevice } from "./testing-device.ts";

const FIRST_COUNT = Object.keys(FIRST_PIPELINES).length;
// Drawn into textures of their own (the light map), one sample a pixel whatever the frame has.
const MAP_COUNT = Object.values<PipelineSpec>(FIRST_PIPELINES).filter(
  (spec) => spec.depthOnly || spec.colours,
).length;

test("the first picture's pipelines are made ahead, none at once and no other", async () => {
  const { device, ahead, atOnce } = fakeDevice();
  const { render, target } = await new DevicePipelines(device, "bgra8unorm").take(4);
  assert.equal(ahead.length, FIRST_COUNT);
  assert.equal(atOnce.length, 0);
  assert.deepEqual(Object.keys(render), Object.keys(FIRST_PIPELINES));
  assert.equal(target.samples, 4);
});

test("pipelines started early are the ones taken, by every renderer", async () => {
  const { device, ahead } = fakeDevice();
  const pipelines = new DevicePipelines(device, "bgra8unorm");
  pipelines.start(4);
  assert.equal(ahead.length, FIRST_COUNT);
  await pipelines.take(4);
  await pipelines.take(4);
  assert.equal(ahead.length, FIRST_COUNT);
});

test("another number of samples than started with is made when taken", async () => {
  const { device, ahead } = fakeDevice();
  const pipelines = new DevicePipelines(device, "bgra8unorm");
  pipelines.start(1);
  await pipelines.take(4);
  const samples = ahead.map((descriptor) => descriptor.multisample?.count);
  assert.equal(samples.filter((count) => count === 4).length, FIRST_COUNT - MAP_COUNT);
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

test("the sets a page names are made after the first ones", async () => {
  const { device, ahead } = fakeDevice();
  const pipelines = new DevicePipelines(device, "bgra8unorm");
  pipelines.start(1, ["models"]);
  assert.equal(ahead.length, FIRST_COUNT);
  const { later } = await pipelines.take();
  await later.want("models");
  assert.equal(ahead.length, FIRST_COUNT + Object.keys(LATER_PIPELINES.models).length);
});
