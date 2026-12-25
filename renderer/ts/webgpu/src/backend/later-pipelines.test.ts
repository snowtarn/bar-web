import assert from "node:assert/strict";
import test from "node:test";
import { LATER_PIPELINES, type LaterSet } from "../passes/pipelines.ts";
import { MODEL_SHADER } from "../shaders/wgsl.ts";
import { LaterPipelines } from "./later-pipelines.ts";
import { PipelineMaker } from "./pipeline-maker.ts";
import { codeOf, fakeDevice } from "./testing-device.ts";

const countOf = (set: LaterSet) => Object.keys(LATER_PIPELINES[set]).length;

function setUp({ broken, first = Promise.resolve() }: { broken?: string; first?: Promise<void> }) {
  const { device, ahead, atOnce } = fakeDevice(broken);
  const target = { format: "bgra8unorm", depthFormat: "depth24plus", samples: 1 } as const;
  const later = new LaterPipelines(new PipelineMaker(device, target), first);
  return { later, ahead, atOnce };
}

const aWhile = () => new Promise(setImmediate);

test("nothing is made until it is wanted, then its set alone", async () => {
  const { later, ahead } = setUp({});
  await aWhile();
  assert.equal(ahead.length, 0);
  const made = later.want("models");
  assert.ok(later.waiting);
  await made;
  assert.equal(ahead.length, countOf("models"));
  assert.ok(later.made.models);
  assert.equal(later.made.wholeTerrain, null);
  assert.ok(!later.waiting);
});

test("a set wanted twice is made once", async () => {
  const { later, ahead } = setUp({});
  await Promise.all([later.want("looks"), later.want("looks")]);
  assert.equal(ahead.length, countOf("looks"));
});

test("they wait for the first pipelines", async () => {
  let made = () => {};
  const first = new Promise<void>((resolve) => {
    made = resolve;
  });
  const { later, ahead } = setUp({ first });
  const models = later.want("models");
  await aWhile();
  assert.equal(ahead.length, 0);
  made();
  await models;
  assert.equal(ahead.length, countOf("models"));
});

test("a picture that must have everything makes what is wanted at once", async () => {
  const { later, ahead, atOnce } = setUp({});
  assert.equal(later.all(), false);
  const models = later.want("models");
  assert.equal(later.all(), true);
  assert.equal(atOnce.length, countOf("models"));
  assert.ok(!later.waiting);
  await models;
  assert.equal(ahead.length, 0);
});

test("one that fails is made again once a renderer took them, for the device to tell of", async () => {
  const { later, atOnce } = setUp({ broken: MODEL_SHADER });
  await assert.rejects(later.want("models"), /models/);
  assert.equal(atOnce.length, 0);
  later.take();
  assert.equal(atOnce.length, countOf("models"));
  assert.ok(atOnce.every((descriptor) => codeOf(descriptor) === MODEL_SHADER));
  assert.equal(later.made.models, null);
  assert.ok(!later.waiting);
});

test("a set is made though one before it failed", async () => {
  const { later } = setUp({ broken: MODEL_SHADER });
  later.want("models").catch(() => {});
  await later.want("looks");
  assert.ok(later.made.tracks);
});

test("a set is made a few pipelines at a time", async () => {
  const { later, ahead } = setUp({});
  const effects = later.want("effects");
  await new Promise((resolve) => setTimeout(resolve, 50)); // one frame of the page has passed
  assert.ok(ahead.length > 0 && ahead.length <= 4);
  await effects;
  assert.equal(ahead.length, countOf("effects"));
});

test("the groups grow while they are slow to make", async (t) => {
  let now = 0;
  t.mock.method(performance, "now", () => (now += 1500)); // each group takes this long
  const { later, ahead } = setUp({});
  const effects = later.want("effects");
  const groups: number[] = [];
  for (let seen = 0; later.waiting; seen = ahead.length) {
    await new Promise((resolve) => setTimeout(resolve, 5));
    if (ahead.length > seen) groups.push(ahead.length - seen);
  }
  await effects;
  assert.deepEqual(groups.slice(0, 3), [2, 4, 8]);
});
