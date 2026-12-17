import assert from "node:assert/strict";
import { test } from "node:test";
import { Cmd, kindOf, ORDER_COLOURS, OrderKind } from "./command-kinds.ts";
import { OrderQueue, Target } from "./order-queue.ts";

const MAX_UNITS = 32000;

// Command records as a details answer holds them: [id, params...] each.
function records(...commands: number[][]) {
  const buffer = new ArrayBuffer(commands.length * 32);
  const words = new Uint32Array(buffer);
  const floats = new Float32Array(buffer);
  commands.forEach(([id, ...params], r) => {
    words[r * 8] = (id as number) >>> 0;
    words[r * 8 + 2] = params.length;
    params.slice(0, 5).forEach((p, k) => {
      floats[r * 8 + 3 + k] = p;
    });
  });
  return { words, floats };
}

function decode(...commands: number[][]): OrderQueue {
  const queue = new OrderQueue();
  queue.decode(records(...commands), 0, commands.length, MAX_UNITS);
  return queue;
}

test("a move is a point, in the move colour", () => {
  const q = decode([Cmd.Move, 100, 20, 300]);
  assert.equal(q.count, 1);
  assert.equal(q.kind[0], OrderKind.Move);
  assert.equal(q.target[0], Target.Point);
  assert.deepEqual([...q.place.subarray(0, 3)], [100, 20, 300]);
  assert.deepEqual([...ORDER_COLOURS.subarray(4, 8)], [0.5, 1, 0.5, 0.5]);
});

test("a fight with six parameters is its first point", () => {
  const q = decode([Cmd.Fight, 1, 2, 3, 4, 5, 6]);
  assert.equal(q.target[0], Target.Point);
  assert.deepEqual([...q.place.subarray(0, 3)], [1, 2, 3]);
});

test("a builder's build is placed with its definition and facing; a factory's is not drawn", () => {
  const q = decode([-162, 6688, 255, 3632, 3], [-186, 0], [-53]);
  assert.equal(q.count, 1);
  assert.equal(q.target[0], Target.Build);
  assert.equal(q.ref[0], 162);
  assert.equal(q.facing[0], 3);
});

test("repair: a unit with 1 or 5 parameters, an area with 4", () => {
  const q = decode(
    [Cmd.Repair, 4286],
    [Cmd.Repair, 6474, 10, 20, 30, 400],
    [Cmd.Repair, 5, 6, 7, 130],
  );
  assert.deepEqual([...q.target.subarray(0, 3)], [Target.Unit, Target.Unit, Target.Area]);
  assert.deepEqual([q.ref[0], q.ref[1]], [4286, 6474]);
  assert.equal(q.place[2 * 4 + 3], 130);
});

test("reclaim of an id beyond the units is a feature", () => {
  const q = decode([Cmd.Reclaim, MAX_UNITS + 17], [Cmd.Reclaim, 17]);
  assert.deepEqual([...q.target.subarray(0, 2)], [Target.Feature, Target.Unit]);
  assert.deepEqual([q.ref[0], q.ref[1]], [17, 17]);
});

test("attack: a unit with one parameter, the ground with three", () => {
  const q = decode([Cmd.Attack, 99], [Cmd.Attack, 1, 2, 3]);
  assert.deepEqual([...q.target.subarray(0, 2)], [Target.Unit, Target.Point]);
});

test("stop, wait and unknown commands are not drawn", () => {
  assert.equal(decode([Cmd.Stop], [Cmd.Wait, 1], [31210, 1, 2, 3]).count, 0);
  assert.equal(kindOf(31210), OrderKind.None);
});

test("decoding again replaces the queue", () => {
  const q = decode([Cmd.Move, 1, 2, 3], [Cmd.Move, 4, 5, 6]);
  q.decode(records([Cmd.Guard, 7]), 0, 1, MAX_UNITS);
  assert.equal(q.count, 1);
  assert.equal(q.target[0], Target.Unit);
});
