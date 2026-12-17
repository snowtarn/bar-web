// The frame builder on a captured frame (the conformance suite's dump of the
// 1v1 at frame 11,650: 128 units, 12 projectiles in flight), with no GPU and no
// browser: what it reads and what it builds.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { OrbitCamera } from "../camera/orbit-camera.ts";
import { PROJECTILE_FLOATS, ProjectileFloat } from "../effects/shot-instances.ts";
import type { ModelMesh } from "../models/model-mesh.ts";
import { InterfaceReader } from "../reader/interface-reader.ts";
import { preset } from "../viewer/quality.ts";
import { FrameBuilder, type ViewSize } from "./frame-builder.ts";

const DUMP = new URL("../../../../../tests/fixtures/conformance/cbb8.block.gz", import.meta.url);
const SIZE: ViewSize = { width: 640, height: 360, pixelRatio: 1 };
const NOW = 1000;

function builder(): FrameBuilder {
  const bytes = gunzipSync(readFileSync(DUMP));
  return new FrameBuilder(new InterfaceReader(bytes.buffer.slice(bytes.byteOffset), 0));
}

// A camera looking at the whole map, as the viewer starts.
function mapCamera(b: FrameBuilder): OrbitCamera {
  const camera = new OrbitCamera();
  const { width, height, squareSize } = b.heightmap;
  camera.fit(0, 0, (width - 1) * squareSize, (height - 1) * squareSize, 0);
  return camera;
}

test("the first build reads the dumped frame's units", () => {
  const b = builder();
  b.build(NOW, mapCamera(b), SIZE);
  assert.equal(b.mirror.count, 128);
  assert.equal(b.simFramesSeen, 1);
  assert.equal(b.playback.frame >= 0, true);
});

test("without models every unit seen is a box or a marker, or culled", () => {
  const b = builder();
  const { units } = b.build(NOW, mapCamera(b), SIZE);
  assert.equal(units.modelCount, 0);
  assert.equal(units.otherCount + units.culled, 128);
  assert.ok(units.otherCount > 0);
});

test("the view-projection matrix is the camera's for the view's aspect", () => {
  const b = builder();
  const camera = mapCamera(b);
  const frame = b.build(NOW, camera, SIZE);
  const expected = new Float32Array(16);
  camera.viewProjection(expected, SIZE.width / SIZE.height);
  assert.deepEqual([...frame.uniforms.viewProjection], [...expected]);
});

test("the projectiles in flight are decoded, each with its kind", () => {
  const b = builder();
  const { projectiles } = b.build(NOW, mapCamera(b), SIZE);
  assert.equal(projectiles.live, 14); // the dump's (frame 11652): 11, and 3 added (cbb8-shots.json)
  let drawn = 0;
  for (let slot = 0; slot < projectiles.slots; slot++) {
    const word = projectiles.words[slot * PROJECTILE_FLOATS + ProjectileFloat.kindWeapon] as number;
    if ((word & 0xffff) !== 0) drawn++;
  }
  assert.equal(drawn, 14);
  assert.equal(b.shotStats.live, 14);
});

test("the tables are read on the first build and not replaced again", () => {
  const b = builder();
  const camera = mapCamera(b);
  const { tables } = b.build(NOW, camera, SIZE);
  const versions = [tables.unitSizes, tables.teamColours, tables.featureSizes, tables.weapons].map(
    (t) => t.version,
  );
  assert.deepEqual(versions, [1, 1, 1, 1]);
  assert.equal(tables.unitSizes.data.length, b.unitDefs.length * 4);
  b.build(NOW + 16, camera, SIZE);
  assert.deepEqual(
    [tables.unitSizes, tables.teamColours, tables.featureSizes, tables.weapons].map(
      (t) => t.version,
    ),
    [1, 1, 1, 1],
  );
});

test("features are rebuilt when the camera moves, not otherwise", () => {
  const b = builder();
  const camera = mapCamera(b);
  const frame = b.build(NOW, camera, SIZE);
  assert.ok(b.liveFeatures.count > 0);
  const built = frame.featureBuilds;
  b.build(NOW + 16, camera, SIZE);
  assert.equal(frame.featureBuilds, built);
  camera.distance *= 0.5;
  b.build(NOW + 32, camera, SIZE);
  assert.equal(frame.featureBuilds, built + 1);
});

test("a selected unit that is alive gets a ring; an unknown id none", () => {
  const b = builder();
  const camera = mapCamera(b);
  b.build(NOW, camera, SIZE);
  const id = b.mirror.ids[0] as number;
  b.selection.set([id, 31999]);
  const { rings } = b.build(NOW + 16, camera, SIZE);
  assert.equal(rings.count, 1);
  assert.equal(rings.data[3], b.mirror.team[id]);
});

test("with shots off the shots' time is never reached", () => {
  const b = builder();
  b.showShots = false;
  const frame = b.build(NOW, mapCamera(b), SIZE);
  assert.equal(frame.uniforms.data[60], Number.NEGATIVE_INFINITY);
});

// A one-piece model of a definition: a sphere of radius 20 around (0, 10, 0).
function oneModel(): ModelMesh {
  return {
    vertices: new Float32Array(0),
    indices: new Uint16Array(0),
    bounds: { min: [-20, -10, -20], max: [20, 30, 20], centre: [0, 10, 0], radius: 20 },
    parents: Int32Array.of(-1),
    offsets: new Float32Array(3),
    drawRadius: 20,
  };
}

// Looking down at unit `id` from close by.
function closeCamera(b: FrameBuilder, id: number): OrbitCamera {
  const camera = new OrbitCamera();
  const at = id * 4;
  const [x, y, z] = [0, 1, 2].map((k) => b.mirror.current[at + k] as number) as [
    number,
    number,
    number,
  ];
  camera.fit(x - 100, z - 100, x + 100, z + 100, y);
  return camera;
}

test("a unit whose definition has a model is drawn as it; a mobile one casts a blob shadow", () => {
  const b = builder();
  b.build(NOW, mapCamera(b), SIZE);
  const id = mobileUnit(b);
  const def = b.mirror.def[id] as number;
  b.addModel(def, oneModel());
  const frame = b.build(NOW + 16, closeCamera(b, id), SIZE);
  assert.ok(frame.units.modelCount > 0);
  assert.ok(frame.blobs.count > 0);
  assert.equal(frame.blobs.count, countCasting(b));
});

test("without blob shadows in the quality settings there are none", () => {
  const b = builder();
  b.build(NOW, mapCamera(b), SIZE);
  const id = mobileUnit(b);
  b.addModel(b.mirror.def[id] as number, oneModel());
  b.setQuality({ ...preset("low") });
  const frame = b.build(NOW + 16, closeCamera(b, id), SIZE);
  assert.ok(frame.units.modelCount > 0);
  assert.equal(frame.blobs.count, 0);
});

// The first unit of a mobile definition (one that casts a blob shadow).
function mobileUnit(b: FrameBuilder): number {
  const casts = b.frame.tables.blobCasts;
  for (let i = 0; i < b.mirror.count; i++) {
    const id = b.mirror.ids[i] as number;
    if (casts[b.mirror.def[id] as number] === 1) return id;
  }
  throw new Error("no mobile unit in the dump");
}

// The model instances of casting definitions in the last build.
function countCasting(b: FrameBuilder): number {
  const { units } = b;
  const casts = b.frame.tables.blobCasts;
  let n = 0;
  for (let r = 0; r < units.rangeCount; r++)
    if (casts[units.ranges[r * 3] as number] === 1) n += units.ranges[r * 3 + 2] as number;
  return n;
}
