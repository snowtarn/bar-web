// The pages' read-only views on a frame built from the conformance dump.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { OrbitCamera } from "../camera/orbit-camera.ts";
import { FrameBuilder } from "../frame/frame-builder.ts";
import { InterfaceReader } from "../reader/interface-reader.ts";
import { Seen } from "../units/unit-visibility.ts";
import { drawnBy, FeaturesView, SightView, UnitsView } from "./viewer-state.ts";

const DUMP = new URL("../../../../../tests/fixtures/conformance/cbb8.block.gz", import.meta.url);

function built(): FrameBuilder {
  const bytes = gunzipSync(readFileSync(DUMP));
  const b = new FrameBuilder(new InterfaceReader(bytes.buffer.slice(bytes.byteOffset), 0));
  const camera = new OrbitCamera();
  camera.fit(0, 0, 8000, 8000, 0);
  b.build(1000, camera, { width: 640, height: 360, pixelRatio: 1 });
  return b;
}

test("the units view lists the live units by index and answers by id", () => {
  const b = built();
  const units = new UnitsView(b.mirror, b.clock);
  assert.equal(units.count, 128);
  assert.equal(units.frame, b.mirror.frame);
  const id = units.id(5);
  assert.equal(units.indexOf(id), 5);
  assert.equal(units.ids().length, 128);
  assert.equal(units.def(id), b.mirror.def[id]);
  assert.deepEqual(units.position(id), [...b.mirror.current.subarray(id * 4, id * 4 + 3)]);
  assert.equal(units.indexOf(31999), -1);
});

test("a unit's up is a unit vector", () => {
  const b = built();
  const units = new UnitsView(b.mirror, b.clock);
  const [x, y, z] = units.up(units.id(0));
  assert.ok(Math.abs(Math.hypot(x, y, z) - 1) < 1e-5);
});

test("with the full view every unit is seen and no grid is shown", () => {
  const b = built();
  const sight = new SightView(b.view, b.teamView);
  const units = new UnitsView(b.mirror, b.clock);
  assert.equal(sight.allyTeam, -1);
  assert.equal(sight.gridActive, false);
  assert.equal(sight.seen(units.id(0), units.team(units.id(0))), Seen.Visible);
});

test("the features view lists the live features with their places", () => {
  const b = built();
  const features = new FeaturesView(b.liveFeatures, b.features);
  assert.ok(features.count > 0);
  const [x, , z] = features.position(features.id(0));
  assert.ok(x > 0 && z > 0);
});

test("what was drawn adds up to the units", () => {
  const b = built();
  const drawn = drawnBy(b.units, b.featureBatches, b.frame.terrainLod);
  assert.equal(drawn.models + drawn.others + drawn.culled, 128);
  assert.ok(drawn.terrainCells >= drawn.terrainTiles && drawn.terrainTiles > 0);
});
