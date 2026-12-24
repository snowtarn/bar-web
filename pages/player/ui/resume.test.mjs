import assert from "node:assert/strict";
import { test } from "node:test";
import {
  keepPlace,
  navigationType,
  RESUME_DISTANCE,
  replayKey,
  startFrom,
  startPoint,
} from "./resume.mjs";

const camera = { x: 1, z: 2, distance: 900 };
const left = { frame: 9000, camera, view: { fog: 0 } };
const link = (frame = null) => ({ frame, camera: frame === null ? null : camera });

test("a shared link's own time wins over the remembered place", () => {
  assert.deepEqual(startPoint(link(1800), left, "navigate"), {
    frame: 1800,
    camera,
    view: null,
    paused: false,
    via: "link",
  });
});

test("without a time in the link the remembered place is resumed, paused", () => {
  assert.deepEqual(startPoint(link(), left, "navigate"), {
    frame: 9000,
    camera,
    view: { fog: 0 },
    paused: true,
    via: "resume",
  });
});

test("a remembered camera comes back no closer than a group of units; a link's as it is", () => {
  const close = { x: 1, z: 2, distance: 50, yaw: 0.5 };
  const resumed = startPoint(link(), { ...left, camera: close }, "navigate").camera;
  assert.deepEqual(resumed, { ...close, distance: RESUME_DISTANCE });
  const shared = { frame: 1800, camera: close };
  assert.equal(startPoint(shared, left, "navigate").camera.distance, 50);
});

test("a reload or the back button resumes the remembered place over the address's time", () => {
  assert.equal(startPoint(link(1800), left, "reload").frame, 9000);
  assert.equal(startPoint(link(1800), left, "back_forward").frame, 9000);
});

test("a page that reloaded by itself starts at its moment, whatever the address or memory say", () => {
  const moment = { frame: 1234, camera: { ...camera, distance: 50 }, view: null, paused: false };
  const store = { load: () => left };
  assert.deepEqual(startFrom(new URLSearchParams("t=1:00"), { store, moment }), {
    ...moment,
    via: "auto",
  });
});

test("nothing remembered: the link decides, or the start", () => {
  assert.equal(startPoint(link(1800), null, "reload").frame, 1800);
  assert.equal(startPoint(link(), null, "navigate").frame, null);
  assert.equal(startPoint(link(), null, "navigate").via, null);
});

const ID = "cbb8086b6cc2a20ac6cf46905768f95d";

test("the replay is named by the end of the path or by its replay parameter", () => {
  assert.equal(replayKey(new URLSearchParams("t=1:00"), `/replays/watch/${ID}`), `replay:${ID}`);
  assert.equal(replayKey(new URLSearchParams("replay=abc"), "/pages/watch.html"), "replay:abc");
  assert.equal(replayKey(new URLSearchParams("t=1:00"), "/replays/watch"), null);
});

test("a skirmish is no replay to resume", () => {
  assert.equal(replayKey(new URLSearchParams("replay=abc&skirmish=1"), "/pages/engine.html"), null);
});

test("the navigation type comes from the browser's timing, navigate by default", () => {
  const perf = (type) => ({ getEntriesByType: () => [{ type }] });
  assert.equal(navigationType(perf("reload")), "reload");
  assert.equal(navigationType({ getEntriesByType: () => [] }), "navigate");
  assert.equal(navigationType(undefined), "navigate");
});

test("a replay left at its end is forgotten, so it starts anew", () => {
  const kept = new Map([["replay:a", {}]]);
  const store = { save: (key, entry) => kept.set(key, entry), forget: (key) => kept.delete(key) };
  keepPlace(store, "replay:a", null, null);
  assert.equal(kept.size, 0);
  keepPlace(store, "replay:a", { frame: 30, camera: null }, { fog: 0 });
  assert.deepEqual(kept.get("replay:a"), { frame: 30, camera: null, view: { fog: 0 } });
});
