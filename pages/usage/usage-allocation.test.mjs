import assert from "node:assert/strict";
import { test } from "node:test";
import { bytesPerCall, NO_ALLOCATION } from "../../renderer/ts/scene/src/testing/alloc-meter.ts";
import { PlaybackWatch } from "./playback-watch.mjs";

// The playback buffer's status changes many times a second while playing (its
// look-ahead and throughput); following it must make no garbage.
test("following the buffer's status while playing allocates nothing", () => {
  const watch = new PlaybackWatch(
    () => {},
    () => 0,
  );
  watch.picture(0);
  const status = { state: "playing", holding: false, visible: true, paused: false, speed: 1 };
  let now = 0;
  const bytes = bytesPerCall(() => {
    now += 16;
    watch.update(status, now);
  });
  assert.ok(bytes < NO_ALLOCATION, `${bytes} bytes per status`);
});
