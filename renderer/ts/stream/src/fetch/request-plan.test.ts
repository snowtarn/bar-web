import assert from "node:assert/strict";
import { test } from "node:test";
import { bufferManifest, details, main, sound, view } from "../testing/buffer-manifest.ts";
import { type PlanInput, plan } from "./request-plan.ts";

// A plan over three 8 s chunks, from before the first frame, with nothing held.
function planned(over: Partial<PlanInput> = {}) {
  return plan({
    manifest: bufferManifest([1000, 1000, 1000]),
    frame: -1,
    speed: 1,
    tracks: [],
    awaited: [],
    taken: () => false,
    heldBytes: 0,
    budgetBytes: 1e9,
    urgentUntil: 239,
    aheadUntil: 1e9,
    readAhead: true,
    spareTracks: false,
    ...over,
  });
}

test("what the decoder waits for comes first", () => {
  assert.deepEqual(planned({ awaited: ["header.bin.br"] })[0], {
    name: "header.bin.br",
    priority: "high",
  });
});

test("tracks are asked for only while in use", () => {
  assert.deepEqual(
    planned({ tracks: ["view"], urgentUntil: 0 }).map((w) => w.name),
    [main(0), view(0), main(1), view(1), main(2), view(2)],
  );
});

test("details come after the further chunks", () => {
  assert.deepEqual(
    planned({ tracks: ["details"], urgentUntil: 0 }).map((w) => w.name),
    [main(0), details(0), main(1), main(2), details(1), details(2)],
  );
});

test("the sound track comes just below the view track, the details track after it", () => {
  assert.deepEqual(
    planned({ tracks: ["details", "sound", "view"], urgentUntil: 239 }).map((w) => w.name),
    [
      main(0),
      view(0),
      sound(0),
      details(0),
      main(1),
      view(1),
      main(2),
      view(2),
      sound(1),
      sound(2),
      details(1),
      details(2),
    ],
  );
});

test("further sound tracks come before further details tracks, at low priority", () => {
  const wants = planned({ tracks: ["sound", "details"], urgentUntil: 0 });
  assert.deepEqual(
    wants.map((w) => [w.name, w.priority]),
    [
      [main(0), "high"],
      [sound(0), "high"],
      [details(0), "high"],
      [main(1), "low"],
      [main(2), "low"],
      [sound(1), "low"],
      [sound(2), "low"],
      [details(1), "low"],
      [details(2), "low"],
    ],
  );
});

test("files held or under way are not asked for", () => {
  assert.deepEqual(
    planned({ taken: (n) => n === main(0) }).map((w) => w.name),
    [main(1), main(2)],
  );
});

test("without reading ahead only the awaited files are asked for", () => {
  assert.deepEqual(planned({ readAhead: false, awaited: [main(2)] }), [
    { name: main(2), priority: "high" },
  ]);
});

test("the budget counts what is held already", () => {
  assert.deepEqual(
    planned({ urgentUntil: -1, heldBytes: 1500, budgetBytes: 3000 }).map((w) => w.name),
    [main(0)],
  );
});

test("on a link with room, the tracks not in use come after the next seconds, for two chunks", () => {
  assert.deepEqual(
    planned({ tracks: ["view"], urgentUntil: 0, spareTracks: true }).map((w) => w.name),
    [
      main(0),
      view(0),
      sound(0),
      details(0),
      sound(1),
      details(1),
      main(1),
      view(1),
      main(2),
      view(2),
    ],
  );
});

test("a world file that chunks share comes once, before the first of them", () => {
  const manifest = bufferManifest([1000, 1000]);
  const world = { file: "worlds/0000.bin.br", bytes: 10, sha256: "0" };
  const chunks = manifest.chunks.map(({ tracks, ...c }) => ({ ...c, world }));
  assert.deepEqual(
    planned({ manifest: { ...manifest, chunks }, tracks: ["view", "sound"] }).map((w) => w.name),
    [world.file, main(0), main(1)],
  );
});
