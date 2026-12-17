import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { INSTANCE_FLOATS, UNCUT } from "../units/unit-batches.ts";
import { type Ghost, Ghosts } from "./ghosts.ts";
import { OrderQueue, Target } from "./order-queue.ts";

// Definitions 3 and 5 have models (rest poses at 100 and 200); 9 has none.
const poses = { restBaseOf: (def: number) => ({ 3: 100, 5: 200 })[def] ?? -1 };
const ghost = (def: number, extra: Partial<Ghost> = {}): Ghost => ({
  def,
  x: 10,
  y: 2,
  z: 30,
  facing: 0,
  blocked: false,
  team: 1,
  ...extra,
});
const built = (asked: Ghost[]) => {
  const ghosts = new Ghosts();
  ghosts.set(asked);
  ghosts.build(poses);
  return ghosts;
};
const instance = (ghosts: Ghosts, i: number) =>
  Array.from(ghosts.models.subarray(i * INSTANCE_FLOATS, (i + 1) * INSTANCE_FLOATS));

describe("Ghosts", () => {
  it("writes an instance in the units' layout, whole, in the rest pose", () => {
    const ghosts = built([ghost(3)]);
    assert.deepEqual(instance(ghosts, 0), [10, 2, 30, 1, 0, 0, 0, 1, 1, UNCUT, 100, 0]);
  });

  it("marks a blocked place and turns the model by its facing", () => {
    const [x, y, z, , qx, qy, qz, qw, , , , blocked] = instance(
      built([ghost(3, { facing: 1, blocked: true })]),
      0,
    );
    assert.deepEqual([x, y, z, blocked], [10, 2, 30, 1]);
    const quarter = Math.SQRT1_2;
    for (const [got, want] of [
      [qx, 0],
      [qy, quarter],
      [qz, 0],
      [qw, quarter],
    ] as const)
      assert.ok(Math.abs((got as number) - want) < 1e-6);
  });

  it("groups the instances by definition and leaves out a model that is not loaded", () => {
    const ghosts = built([ghost(5), ghost(9), ghost(3), ghost(5, { x: 50 })]);
    assert.equal(ghosts.modelCount, 3);
    assert.deepEqual(Array.from(ghosts.ranges.subarray(0, 6)), [3, 0, 1, 5, 1, 2]);
    assert.equal(ghosts.rangeCount, 2);
  });

  it("asks for each definition once", () => {
    const ghosts = new Ghosts();
    ghosts.set([ghost(5), ghost(3), ghost(5)]);
    assert.deepEqual(ghosts.defs.sort(), [3, 5]);
  });

  it("draws nothing once the ghosts are gone", () => {
    const ghosts = built([ghost(3)]);
    ghosts.set([]);
    ghosts.build(poses);
    assert.equal(ghosts.modelCount, 0);
    assert.equal(ghosts.rangeCount, 0);
  });

  describe("queued buildings", () => {
    // A queue of build orders: [def, x, z, facing] each.
    const queueOf = (...builds: number[][]): OrderQueue => {
      const queue = new OrderQueue();
      builds.forEach(([def, x, z, facing], i) => {
        queue.target[i] = Target.Build;
        queue.ref[i] = def as number;
        queue.place.set([x as number, 4, z as number], i * 4);
        queue.facing[i] = facing as number;
      });
      queue.count = builds.length;
      return queue;
    };
    // Unit 7 (team 2) and unit 8 (team 3) are selected with these queues.
    const following = (queues: Record<number, OrderQueue>): Ghosts => {
      const ghosts = new Ghosts();
      const ids = Object.keys(queues).map(Number);
      ghosts.follow({
        size: ids.length,
        idAt: (i) => ids[i] as number,
        queueOf: (id) => queues[id] ?? null,
        teamOf: (id) => id - 5,
      });
      return ghosts;
    };

    it("draws a queued building faintly, in its builder's colour and facing", () => {
      const ghosts = following({ 7: queueOf([3, 10, 30, 1]) });
      ghosts.build(poses);
      const [x, y, z, team, , , , , , , base, mark] = instance(ghosts, 0);
      assert.deepEqual([x, y, z, team, base, mark], [10, 4, 30, 2, 100, 2]);
    });

    it("draws a place two selected units queued once", () => {
      const ghosts = following({
        7: queueOf([3, 10, 30, 0]),
        8: queueOf([3, 10, 30, 0], [5, 60, 30, 0]),
      });
      ghosts.build(poses);
      assert.equal(ghosts.modelCount, 2);
      assert.equal(ghosts.queuedCount, 2);
    });

    it("keeps the queued buildings beside the ones being placed", () => {
      const ghosts = following({ 7: queueOf([3, 10, 30, 0]) });
      ghosts.set([ghost(5)]);
      ghosts.build(poses);
      assert.equal(ghosts.modelCount, 2);
    });

    it("rewrites the instances only when the queue or the models changed", () => {
      const queue = queueOf([3, 10, 30, 0]);
      const ghosts = following({ 7: queue });
      ghosts.build(poses);
      const builds = ghosts.builds;
      ghosts.build(poses);
      assert.equal(ghosts.builds, builds);
      queue.place[0] = 99;
      ghosts.build(poses);
      assert.equal(ghosts.builds, builds + 1);
    });

    it("draws nothing once the queue is empty", () => {
      const queue = queueOf([3, 10, 30, 0]);
      const ghosts = following({ 7: queue });
      ghosts.build(poses);
      queue.count = 0;
      ghosts.build(poses);
      assert.equal(ghosts.modelCount, 0);
    });
  });
});
