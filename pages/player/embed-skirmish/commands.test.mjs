import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { Refused } from "../embed/command-queue.mjs";
import { commandsOn } from "./commands.mjs";
import { fakeRun } from "./fake-run.mjs";

beforeEach(() => {
  const attributes = new Map();
  globalThis.document = {
    documentElement: {
      hasAttribute: (name) => attributes.has(name),
      getAttribute: (name) => attributes.get(name) ?? null,
      setAttribute: (name, value) => attributes.set(name, value),
      removeAttribute: (name) => attributes.delete(name),
    },
  };
});

function commands() {
  const { run, asked } = fakeRun();
  return { asked, run, ...commandsOn(run, {}, () => 0) };
}

test("a pause keeps the speed, and a speed right after it the pause", () => {
  const { asked, pause, speed } = commands();
  pause({});
  speed({ speed: 100 });
  assert.deepEqual(asked.playback, [
    { speed: 1, paused: true },
    { speed: 5, paused: true },
  ]);
});

test("the camera stays on the map", () => {
  const { run, camera } = commands();
  camera({ x: 9999, z: -5, distance: 500, yaw: null, pitch: null });
  assert.deepEqual(run.viewer.camera.target, [4096, 0, 0]);
  assert.equal(run.viewer.camera.distance, 500);
});

test("the quality is the game's own setting, and an unknown one is refused", () => {
  const { asked, quality } = commands();
  quality({ quality: "low" });
  assert.deepEqual(asked.lines, ["option preset low"]);
  assert.throws(() => quality({ quality: "low\nquit" }), Refused);
});

test("the minimap is switched off in the picture too", () => {
  const { asked, off } = commands();
  off({ parts: ["minimap", "link"] });
  assert.equal(asked.minimap, false);
  assert.equal(document.documentElement.getAttribute("data-off"), "minimap");
  off({ parts: [] });
  assert.equal(asked.minimap, true);
});
