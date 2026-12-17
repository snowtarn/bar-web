import assert from "node:assert/strict";
import { test } from "node:test";
import { Cmd, ORDER_COLOURS, OrderKind } from "./command-kinds.ts";
import { OrderLines, type OrderWorld, type QueueSource, SEGMENT_FLOATS } from "./order-lines.ts";
import { OrderQueue } from "./order-queue.ts";

// A queue of commands [id, params...].
function queueOf(...commands: number[][]): OrderQueue {
  const buffer = new ArrayBuffer(commands.length * 32);
  const words = new Uint32Array(buffer);
  const floats = new Float32Array(buffer);
  commands.forEach(([id, ...params], r) => {
    words[r * 8] = (id as number) >>> 0;
    words[r * 8 + 2] = params.length;
    params.forEach((p, k) => {
      floats[r * 8 + 3 + k] = p;
    });
  });
  const q = new OrderQueue();
  q.decode({ words, floats }, 0, commands.length, 32000);
  return q;
}

const units = (queues: Record<number, OrderQueue>): QueueSource => {
  const ids = Object.keys(queues).map(Number);
  return { size: ids.length, idAt: (i) => ids[i] as number, queueOf: (id) => queues[id] ?? null };
};

// Writes `place` into `out` and says it is shown.
function at(out: Float32Array, place: number[]): boolean {
  out.set(place);
  return true;
}

// Units at (100 · id, 0, 0); unit 9 is not shown as a target; owner 2 is not shown.
const world: OrderWorld = {
  ownerAt: (id, out) => id !== 2 && at(out, [100 * id, 0, 0]),
  unitAt: (id, out) => id !== 9 && at(out, [100 * id, 0, 0]),
  featureAt: (id, out) => at(out, [0, 0, 10 * id]),
  footprint: (_def, out) => out.set([16, 8]),
  markRadius: (p, pixels) => {
    p[3] = pixels;
  },
};

function build(queues: Record<number, OrderQueue>): OrderLines {
  const lines = new OrderLines();
  lines.build(units(queues), world);
  return lines;
}

const segment = (lines: OrderLines, i: number) =>
  Array.from(lines.data.subarray(i * SEGMENT_FLOATS, (i + 1) * SEGMENT_FLOATS));

test("from the unit through each place in order, in the colour of the order led to", () => {
  const lines = build({ 1: queueOf([Cmd.Move, 500, 0, 0], [Cmd.Fight, 500, 0, 500]) });
  const first = segment(lines, 0);
  assert.deepEqual(first.slice(0, 3), [100, 0, 0]);
  assert.deepEqual(first.slice(4, 7), [500, 3, 0]);
  assert.equal(first[7], 1, "dashed");
  assert.deepEqual(first.slice(8), [...ORDER_COLOURS.subarray(4, 8)]);
  const ring = 10; // the move's mark
  const second = segment(lines, 1 + ring);
  assert.deepEqual(second.slice(0, 7), [500, 3, 0, 2, 500, 3, 500]);
  assert.deepEqual(second.slice(8), [
    ...ORDER_COLOURS.subarray(OrderKind.Fight * 4, OrderKind.Fight * 4 + 4),
  ]);
});

test("a target unit is followed where it is; one not shown is passed over", () => {
  const lines = build({ 1: queueOf([Cmd.Guard, 9], [Cmd.Attack, 3]) });
  assert.deepEqual(segment(lines, 0).slice(4, 7), [300, 0, 0]);
});

test("a feature target is at the feature", () => {
  const lines = build({ 1: queueOf([Cmd.Reclaim, 32000 + 4]) });
  assert.deepEqual(segment(lines, 0).slice(4, 7), [0, 0, 40]);
});

test("a build is marked by its footprint, turned by its facing", () => {
  const lines = build({ 1: queueOf([-162, 200, 0, 300, 1]) });
  assert.equal(lines.count, 1 + 4);
  const edge = segment(lines, 1);
  assert.deepEqual(edge.slice(0, 3), [200 - 8, 3, 300 - 16]);
  assert.deepEqual(edge.slice(4, 7), [200 + 8, 3, 300 - 16]);
});

test("an area is marked by a circle of its radius", () => {
  const lines = build({ 1: queueOf([Cmd.Reclaim, 0, 0, 0, 50]) });
  assert.equal(lines.count, 1 + 24);
  assert.ok(Math.abs((segment(lines, 1)[0] as number) - 50) < 1e-4);
});

test("units whose orders are not shown draw nothing", () => {
  assert.equal(build({ 2: queueOf([Cmd.Move, 1, 0, 1]) }).count, 0);
});

test("with many units each queue is cut shorter", () => {
  const long = queueOf(...Array.from({ length: 50 }, (_, k) => [Cmd.Move, k, 0, 0]));
  const many: Record<number, OrderQueue> = {};
  for (let id = 10; id < 74; id++) many[id] = long;
  const lines = build(many);
  assert.equal(lines.count, 64 * 4 * (1 + 10));
});
