import assert from "node:assert/strict";
import { test } from "node:test";
import { EffectFloat, ProjectileFloat } from "../../../scene/dist/index.js";
import { EFFECT_ATTRIBUTES, PROJECTILE_ATTRIBUTES } from "../passes/shots.ts";
import { argsOf, fakeGl } from "../testing/fake-gl.ts";
import { InstanceBuffer, uploads, vec4Attributes } from "./instances.ts";

test("vec4 attributes follow each other, 16 bytes apart", () => {
  assert.deepEqual(vec4Attributes(4, 2), [
    { location: 4, size: 4, offset: 0 },
    { location: 5, size: 4, offset: 16 },
  ]);
});

test("the projectile and effect attributes read the decoded instances' floats", () => {
  const at = (attributes: typeof PROJECTILE_ATTRIBUTES) => attributes.map((a) => a.offset / 4);
  const p = ProjectileFloat;
  assert.deepEqual(at(PROJECTILE_ATTRIBUTES), [
    p.position,
    p.velocity,
    p.acceleration,
    p.kindWeapon,
  ]);
  const e = EffectFloat;
  assert.deepEqual(at(EFFECT_ATTRIBUTES), [e.position, e.end, e.type, e.duration]);
  assert.equal(EFFECT_ATTRIBUTES[2]?.integer, true);
  assert.equal(PROJECTILE_ATTRIBUTES[3]?.integer, true);
});

test("orphaning writes new storage of the frame's size", () => {
  const { gl, calls } = fakeGl();
  const buffer = new InstanceBuffer(gl, 64);
  buffer.write(new Float32Array(32), 20);
  assert.deepEqual(
    argsOf(calls, "bufferData").map((a) => a.slice(2)),
    [["DYNAMIC_DRAW"], ["DYNAMIC_DRAW", 0, 20]],
  );
  assert.equal(buffer.uploaded, 80);
});

test("a range beyond the storage makes room for it and keeps what the buffer held", () => {
  const { gl, calls } = fakeGl();
  const buffer = new InstanceBuffer(gl, 64);
  buffer.writeRange(new Float32Array(100), 0, 40, 0);
  const copies = argsOf(calls, "copyBufferSubData");
  assert.deepEqual(
    copies.map((c) => [c[0], c[1], c[4]]),
    [
      ["COPY_READ_BUFFER", "COPY_WRITE_BUFFER", 64],
      ["COPY_READ_BUFFER", "COPY_WRITE_BUFFER", 64],
    ],
  );
  const sizes = argsOf(calls, "bufferData").map((a) => a[1]);
  assert.deepEqual(sizes.at(-1), 256); // at least the range, geometric from the minimum
});

test("a range within the storage copies nothing", () => {
  const { gl, calls } = fakeGl();
  new InstanceBuffer(gl, 1024).writeRange(new Float32Array(100), 0, 40, 0);
  assert.equal(argsOf(calls, "copyBufferSubData").length, 0);
});

test("sub-data mode writes into the storage the buffer has", () => {
  const { gl, calls } = fakeGl();
  uploads.mode = "sub";
  try {
    new InstanceBuffer(gl, 64).write(new Float32Array(8), 8);
  } finally {
    uploads.mode = "orphan";
  }
  assert.deepEqual(
    argsOf(calls, "bufferSubData")[0]
      ?.slice(1)
      .map((x) => (typeof x === "number" ? x : "data")),
    [0, "data", 0, 8],
  );
});

test("a range goes where it is asked to, from where it is in the data", () => {
  const { gl, calls } = fakeGl();
  new InstanceBuffer(gl, 1024).writeRange(new Float32Array(100), 12, 24, 48);
  const [args] = argsOf(calls, "bufferSubData");
  assert.deepEqual([args?.[1], args?.[3], args?.[4]], [192, 12, 24]);
});

test("nothing is written for no instances", () => {
  const { gl, calls } = fakeGl();
  const buffer = new InstanceBuffer(gl, 64);
  buffer.write(new Float32Array(4), 0);
  buffer.writeRange(new Float32Array(4), 0, 0);
  assert.equal(argsOf(calls, "bufferData").length, 1);
  assert.equal(argsOf(calls, "bufferSubData").length, 0);
});
