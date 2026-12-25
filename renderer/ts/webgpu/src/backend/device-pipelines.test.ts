import assert from "node:assert/strict";
import test from "node:test";
import { FIRST_PIPELINES, LATER_PIPELINES, type LaterSet } from "../passes/pipelines.ts";
import { SKY_SHADER } from "../shaders/wgsl.ts";
import { DevicePipelines } from "./device-pipelines.ts";
import { FRAME_MS } from "./later-pipelines.ts";
import { codeOf, fakeDevice } from "./testing-device.ts";

const countOf = (set: LaterSet) => Object.keys(LATER_PIPELINES[set]).length;

const FIRST_COUNT = Object.keys(FIRST_PIPELINES).length;
const EFFECT_COUNT = countOf("effects");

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
  assert.equal(samples.filter((count) => count === 4).length, FIRST_COUNT);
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
  assert.equal(ahead.length, FIRST_COUNT + EFFECT_COUNT + countOf("models"));
});

test("the effects' are made before any other set, though no page names them", async () => {
  const { device, ahead } = fakeDevice();
  const { later } = await new DevicePipelines(device, "bgra8unorm").take();
  const models = later.want("models");
  await later.want("effects");
  assert.equal(ahead.length, FIRST_COUNT + EFFECT_COUNT);
  await models;
});

test("no later one is made before the first picture a page tells of", async () => {
  const { device, ahead } = fakeDevice();
  const pipelines = new DevicePipelines(device, "bgra8unorm");
  let drawn = () => {};
  const firstPicture = new Promise<void>((resolve) => {
    drawn = resolve;
  });
  pipelines.start(1, [], firstPicture);
  const { later } = await pipelines.take();
  await new Promise((resolve) => setTimeout(resolve, 2 * FRAME_MS));
  assert.equal(ahead.length, FIRST_COUNT);
  drawn();
  await later.want("effects");
  assert.equal(ahead.length, FIRST_COUNT + EFFECT_COUNT);
});
