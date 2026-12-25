import assert from "node:assert/strict";
import test from "node:test";
import { LaterGroup } from "./later-group.ts";

Object.assign(globalThis, { GPUBuffer: class {} });

function setUp() {
  const made: { pipeline: GPURenderPipeline | null; groups: number } = {
    pipeline: null,
    groups: 0,
  };
  const device = { createBindGroup: () => ++made.groups } as unknown as GPUDevice;
  const calls: string[] = [];
  const pass = {
    setPipeline: () => calls.push("pipeline"),
    setBindGroup: (_: number, group: number) => calls.push(`group ${group}`),
  } as unknown as GPURenderPassEncoder;
  const group = new LaterGroup(
    device,
    () => made.pipeline,
    () => [],
  );
  const arrive = () => {
    made.pipeline = { getBindGroupLayout: () => ({}) } as unknown as GPURenderPipeline;
  };
  return { group, pass, calls, arrive };
}

test("nothing is set until the pipeline is made", () => {
  const { group, pass, calls, arrive } = setUp();
  assert.equal(group.set(pass), false);
  assert.deepEqual(calls, []);
  arrive();
  assert.equal(group.set(pass), true);
  assert.deepEqual(calls, ["pipeline", "group 1"]);
});

test("the group is made again only when it is outdated", () => {
  const { group, pass, calls, arrive } = setUp();
  arrive();
  group.set(pass);
  group.set(pass);
  group.outdate();
  group.set(pass);
  assert.deepEqual(
    calls.filter((call) => call !== "pipeline"),
    ["group 1", "group 1", "group 2"],
  );
});
