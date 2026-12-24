import assert from "node:assert/strict";
import { test } from "node:test";
import { bytesPerCall } from "../testing/alloc-meter.ts";
import { EPOCH, Read, TREE_AT, WEAPONS } from "../testing/felled-tree.ts";
import { alive, nowhere, ofKind, play } from "../testing/fire-particles.ts";
import { FelledTrees } from "./felled-trees.ts";
import { FIRE_CAPACITY, FireKind } from "./fire-particles.ts";
import { Fires } from "./fires.ts";
import { strengthAt, TreeFires, treeFireLook } from "./tree-fires.ts";

const FELLED = 100;
/** Bytes an update may allocate, whatever burns (a few numbers of its own). */
const BUDGET = 200;
const SIZE = { height: 60, radius: 20 };

/** One tree felled at FELLED by an explosion, lying towards +x from frame 130. */
function burning(): { trees: FelledTrees; fires: Fires } {
  const trees = new FelledTrees(() => SIZE.height);
  trees.setWeapons(WEAPONS);
  const felling = new Read().felling(FELLED).explosion(FELLED, 0);
  trees.read(felling.events, EPOCH, felling.features);
  const lying = new Read().tree(2, 130, 6.1);
  trees.read(lying.events, EPOCH, lying.features);
  return { trees, fires: new Fires([new TreeFires(trees, () => SIZE)]) };
}

/** `count` trees felled by explosions over the 40 frames to FELLED. */
function forest(count: number): { fires: Fires } {
  const trees = new FelledTrees(() => SIZE.height);
  trees.setWeapons(WEAPONS);
  for (let i = 0; i < count; i++) {
    const frame = FELLED - (i % 40);
    const read = new Read().felling(frame).explosion(frame, 0);
    trees.read(read.events, EPOCH, read.features);
  }
  return { fires: new Fires([new TreeFires(trees, () => SIZE)]) };
}

test("a large tree gives off the gadget's particles, a small one far fewer and smaller", () => {
  const large = treeFireLook(60, 22);
  assert.deepEqual(
    [large.smoke, large.flames, large.embers].map((r) => r.toFixed(3)),
    ["0.700", "3.410", "0.588"],
  );
  assert.equal(large.scale, 1);
  const small = treeFireLook(15, 6);
  assert.ok(small.flames < 0.1 && small.scale < 0.3);
});

test("a burning tree gives off flames, smoke and embers from its felling on", () => {
  const { fires } = burning();
  play(fires, 90, 99);
  assert.equal(fires.drawn, 0);
  play(fires, 99.5, 160);
  assert.ok(fires.drawn > 0 && fires.drawn < FIRE_CAPACITY, "the rings of flying pieces are empty");
  for (const kind of [FireKind.flame, FireKind.smoke, FireKind.ember])
    assert.ok(ofKind(alive(fires, 160), kind).length > 5, `kind ${kind}`);
});

test("the flames climb the standing tree, then lie along it", () => {
  const { fires } = burning();
  play(fires, 99, 200);
  const flames = (time: number) => ofKind(alive(fires, time), FireKind.flame);
  play(fires, 200, 200);
  const later = flames(200);
  assert.ok(Math.max(...later.map((p) => p.x)) > TREE_AT[0] + 35, "along the lying tree");
  assert.ok(Math.max(...later.map((p) => p.y)) < TREE_AT[1] + 25, "near the ground");
});

test("the flames end with the fire, the smoke 150 frames later, then nothing is drawn", () => {
  const { trees, fires } = burning();
  const { ends } = trees.at(0);
  play(fires, 99, ends + 45);
  assert.deepEqual(new Set(alive(fires, ends + 45).map((p) => p.kind)), new Set([FireKind.smoke]));
  play(fires, ends + 45, ends + 400);
  assert.equal(alive(fires, ends + 400).length, 0);
  assert.equal(fires.drawn, 0);
});

test("the fire dies down: smaller from half its life, sparser once it fades", () => {
  const tree = { ...burning().trees.at(0), burns: 100, fades: 250, ends: 300 };
  const at = (f: number) => {
    const s = { size: 0, fade: 0, smoke: 0, smokeAlpha: 0 };
    strengthAt(tree, f, s);
    return s;
  };
  assert.deepEqual(at(150), { size: 1, fade: 1, smoke: 1, smokeAlpha: 1 });
  assert.equal(at(250).size, 0.5);
  assert.equal(at(300).fade.toFixed(2), "0.67");
  assert.equal(at(375).smokeAlpha, 0.6);
});

test("after a restart the fire is as old as it is: the same particles as played", () => {
  const { fires } = burning();
  play(fires, 99, 200);
  const played = alive(fires, 200);
  fires.restart();
  fires.update(200);
  assert.deepEqual(alive(fires, 200), played);
  assert.deepEqual([...fires.runs.subarray(0, 2)], [0, FIRE_CAPACITY]);
});

test("the fog hides a tree's fire while its place is out of sight, and shows it once in sight", () => {
  const { fires } = burning();
  play(fires, 99, 200);
  assert.ok(alive(fires, 200).length > 0);
  assert.equal(alive(fires, 200, nowhere).length, 0);
});

test("held at one time, nothing is laid or written", () => {
  const { fires } = burning();
  play(fires, 99, 150);
  const { reads } = fires;
  fires.update(150);
  fires.update(150.4);
  assert.equal(fires.reads, reads);
});

test("a whole forest burning keeps within the rings: no live particle is overwritten", () => {
  const { fires } = forest(200);
  play(fires, 60, 250);
  const born = alive(fires, 250).map((p) => p.born);
  assert.ok(born.length > 3000, `${born.length} alive`);
  assert.ok(Math.min(...born) < 160, "the oldest smoke is still there");
});

test("thinned, half the flames are left and no smoke", () => {
  const { fires } = burning();
  const thin = burning().fires;
  thin.full = false;
  play(fires, 99, 200);
  play(thin, 99, 200);
  const flames = (f: Fires) => ofKind(alive(f, 200), FireKind.flame).length;
  assert.equal(ofKind(alive(thin, 200), FireKind.smoke).length, 0);
  assert.ok(flames(thin) > 0 && flames(thin) < flames(fires) * 0.75);
});

test("laying the particles allocates nothing per particle", () => {
  const { fires } = forest(100);
  let time = 99;
  const bytes = bytesPerCall(
    () => {
      time += 0.5;
      if (time > 400) {
        fires.restart();
        time = 100;
      }
      fires.update(time);
    },
    50_000,
    BUDGET,
  );
  assert.ok(bytes < BUDGET, `${bytes} bytes per update`);
});
