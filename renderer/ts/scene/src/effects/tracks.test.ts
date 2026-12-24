import assert from "node:assert/strict";
import { test } from "node:test";
import { PLATE_FLOATS } from "../overlays/ground-plates.ts";
import type { UnitDefInfo } from "../reader/records.ts";
import { frameOf } from "../testing/frames.ts";
import { DefShapes } from "../units/unit-batches.ts";
import { UnitMirror } from "../units/unit-mirror.ts";
import { FULL_SIGHT } from "./sight-watch.ts";
import { TRACK_SPAN, Tracks } from "./tracks.ts";

const LAND = { heights: new Float32Array(4), width: 2, height: 2, squareSize: 8 };
const VIEW = {
  viewProjection: Float32Array.from({ length: 16 }, (_, i) => (i === 15 ? 1e6 : 0)),
  pixelsPerUnit: 1e9,
};
const TANK = { name: "tank", building: false, canFly: false } as UnitDefInfo;
const NEVER = () => false;
const SHAPE = 8; // of a plate's floats

function newTracks(def: Partial<UnitDefInfo> = {}, pieces = ["base", "turret"]): Tracks {
  const shapes = new DefShapes(1);
  shapes.setBox(0, [-10, 0, -10], [10, 10, 10]);
  const tracks = new Tracks(shapes, LAND, true);
  tracks.on = true;
  tracks.setDefs([{ ...TANK, ...def }]);
  tracks.setAfloat({ ship: [] });
  tracks.modelLoaded(0, pieces);
  return tracks;
}

/** A unit drives along x at 2 elmos a frame for `frames`. */
function driven(tracks: Tracks, frames = 60): Tracks {
  const mirror = new UnitMirror();
  for (let f = 0; f <= frames; f++) {
    mirror.apply(frameOf(f, [{ id: 1, def: 0, x: 2 * f }]));
    tracks.advance(mirror, NEVER);
  }
  return tracks;
}

function marks(
  tracks: Tracks,
  time = 60,
  sight: Parameters<Tracks["build"]>[1] = FULL_SIGHT,
): number[][] {
  tracks.build(time, sight, VIEW);
  return Array.from({ length: tracks.count }, (_, i) => [
    ...tracks.data.subarray(i * PLATE_FLOATS, (i + 1) * PLATE_FLOATS),
  ]);
}

test("the marks cover the way a unit went, one behind the other", () => {
  const spans = marks(driven(newTracks())).map((m) => [
    (m[0] as number) - (m[7] as number),
    (m[0] as number) + (m[7] as number),
  ]);
  spans.reverse();
  assert.equal(spans[0]?.[0], 0);
  for (let i = 1; i < spans.length; i++) assert.equal(spans[i]?.[0], spans[i - 1]?.[1]);
});

test("they fade with their age and go", () => {
  const tracks = driven(newTracks());
  const [young = 0, old = 0] = [60, 600].map((time) => marks(tracks, time)[0]?.[3]);
  assert.ok(young > old);
  assert.deepEqual(marks(tracks, 60 + TRACK_SPAN), []);
});

test("a bot leaves footprints, a vehicle bands", () => {
  const kind = (tracks: Tracks) => marks(driven(tracks))[0]?.[SHAPE + 3];
  assert.notEqual(kind(newTracks({}, ["torso", "lthigh"])), kind(newTracks()));
});

test("a unit that stands, flies or floats leaves none", () => {
  assert.deepEqual(marks(driven(newTracks(), 0)), []);
  assert.deepEqual(marks(driven(newTracks({ canFly: true }))), []);
  assert.deepEqual(marks(driven(newTracks({ name: "ship" }))), []);
});

test("another team's marks show only where the shown one sees", () => {
  const blind = { sees: NEVER, owns: NEVER };
  assert.deepEqual(marks(driven(newTracks()), 60, blind), []);
});

test("after a jump they start afresh", () => {
  const tracks = driven(newTracks());
  tracks.restart();
  assert.deepEqual(marks(tracks), []);
});
