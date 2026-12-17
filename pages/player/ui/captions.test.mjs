import assert from "node:assert/strict";
import { test } from "node:test";
import { captionChanges, fadeMs } from "./captions.mjs";

test("captions that come and go are told apart by their line", () => {
  assert.deepEqual(captionChanges([3, 4], [4, 5]), { enter: [5], leave: [3] });
  assert.deepEqual(captionChanges([], [1]), { enter: [1], leave: [] });
});

test("a caption fades out over its last game second, at the playback speed, in wall time", () => {
  const line = { frame: 0 };
  assert.equal(fadeMs(line, 150, { speed: 1 }), 1000);
  assert.equal(fadeMs(line, 150, { speed: 4 }), 250);
  assert.equal(fadeMs(line, 175, { speed: 16 }), 100);
});
