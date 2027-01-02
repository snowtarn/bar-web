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
import { type PresetName, preset, type ShadowKind } from "../viewer/quality.ts";
import { FrameBuilder, type ViewSize } from "./frame-builder.ts";
import { U } from "./frame-uniforms.ts";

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

test("a unit's place is known while it is there", () => {
  const b = builder();
  b.build(NOW, mapCamera(b), SIZE);
  const ids = Array.from({ length: 32_000 }, (_, id) => id).filter((id) => b.unitPlace(id));
  assert.equal(ids.length, 128);
  const [x, , z] = b.unitPlace(ids[0] as number) as [number, number, number];
  const { width, height, squareSize } = b.heightmap;
  assert.ok(x > 0 && x < width * squareSize && z > 0 && z < height * squareSize);
  for (const id of [-1, 1e9, 0.5]) assert.equal(b.unitPlace(id), null);
});

test("without models every unit seen is a box or a marker, or culled", () => {
  const b = builder();
  const { units } = b.build(NOW, mapCamera(b), SIZE);
  assert.equal(units.modelCount, 0);
  assert.equal(units.otherCount + units.culled, 128);
  assert.ok(units.otherCount > 0);
});

test("with icons off a unit without its model is a box at its size, not a square marker", () => {
  const b = builder();
  b.iconRule.scale = 0;
  assert.equal(b.build(NOW, mapCamera(b), SIZE).uniforms.markers, false);
  b.iconRule.scale = 1;
  assert.equal(b.build(NOW, mapCamera(b), SIZE).uniforms.markers, true);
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
    pieceNames: ["thrust"],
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

// A frame with a unit's model in view, drawn with these shadows.
function frameWith(shadows: ShadowKind, quality: PresetName = "medium") {
  const b = builder();
  b.setQuality({ ...preset(quality), shadows });
  b.build(NOW, mapCamera(b), SIZE);
  const id = b.mirror.ids[0] as number;
  b.addModel(b.mirror.def[id] as number, oneModel());
  const frame = b.build(NOW + 16, closeCamera(b, id), SIZE);
  assert.ok(frame.units.modelCount > 0);
  return frame;
}

test("with a shadow map no shadow shapes are written", () => {
  const frame = frameWith("map");
  assert.equal(frame.shadowMapSize, preset("medium").shadowMapSize);
  assert.equal(frame.shadowShapes.count, 0);
});

test("shadows are soft with distance only in the look that has it", () => {
  assert.equal(frameWith("map").softShadows, false);
  assert.equal(frameWith("map", "ultra").softShadows, true);
  assert.equal(frameWith("none", "ultra").softShadows, false);
});

test("with shadow shapes each unit drawn as its model has a shadow shape", () => {
  const frame = frameWith("shapes");
  assert.equal(frame.shadowMapSize, 0);
  assert.equal(frame.shadowShapes.count, frame.units.modelCount);
});

test("hills throw shadows only where there is a shadow map", () => {
  assert.equal(frameWith("map").groundShaded, true);
  assert.equal(frameWith("shapes").groundShaded, false);
});

test("without shadows there is neither", () => {
  const frame = frameWith("none");
  assert.equal(frame.shadowMapSize, 0);
  assert.equal(frame.shadowShapes.count, 0);
});

// How many jet flames are drawn at a unit looked at from close by, whose model has one, after `change`.
function flamesAfter(change: (b: FrameBuilder, id: number) => void): number {
  const b = builder();
  b.build(NOW, mapCamera(b), SIZE);
  const id = b.mirror.ids[0] as number;
  const def = b.mirror.def[id] as number;
  const name = b.unitDefs[def]?.name as string;
  b.setJets({ [name]: [["thrust", 7, 50, 0.7, 0.4, 0.1]] });
  b.addModel(def, oneModel());
  change(b, id);
  const { jets } = b.build(NOW + 16, closeCamera(b, id), SIZE);
  return jets.count;
}

test("a unit drawn as its model has its jet flame", () => {
  assert.ok(flamesAfter(() => {}) > 0);
});

test("a cloaked unit has no jet flame", () => {
  const cloakAll = (b: FrameBuilder) =>
    b.unitStates.set([...b.mirror.ids].map((id) => ({ id, paralysis: 0, cloaked: true })));
  assert.equal(flamesAfter(cloakAll), 0);
});

test("in a team's view units it does not see have no jet flame", () => {
  const asNobody = (b: FrameBuilder) => {
    b.view.allyTeam = b.view.flagsAllyTeam = 9; // of no team, and no flag says it sees a unit
  };
  assert.equal(flamesAfter(asNobody), 0);
});

// The dump's shots, drawn with a light map this large.
function litFrame(lightMapSize: number, showShots = true) {
  const b = builder();
  b.setQuality({ ...preset("medium"), lightMapSize });
  b.showShots = showShots;
  return b.build(NOW, mapCamera(b), SIZE);
}

const LIGHTS = U.lights + 2; // one over half the light map's side along x

test("shots in view have a light map, and the shaders are told where it is", () => {
  const frame = litFrame(512);
  assert.ok(frame.lights.count > 0);
  assert.equal(frame.lightMapSize, 512);
  assert.ok((frame.uniforms.data[LIGHTS] as number) > 0);
});

test("with nothing shooting, or lights off, there is no light map to draw or read", () => {
  for (const frame of [litFrame(512, false), litFrame(0)]) {
    assert.equal(frame.lightMapSize, 0);
    assert.equal(frame.uniforms.data[LIGHTS], 0);
  }
});
