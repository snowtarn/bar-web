// What the page's sound path allocates per frame read (the per-frame
// allocation budget holds with sound on). A frame without Sound events,
// the common case, must allocate nothing.
import assert from "node:assert/strict";
import { test } from "node:test";
import { RenderInterface as RI } from "../../../renderer/ts/scene/dist/index.js";
import { bytesPerCall, NO_ALLOCATION } from "../../../renderer/ts/scene/src/testing/alloc-meter.ts";
import { SoundEngine } from "./sound-engine.mjs";
import { freshPlays, soundEvents } from "./sound-events.mjs";
import { eventCopy, fakeContext, item } from "./tests/testing.mjs";

function engine() {
  const e = new SoundEngine({ context: fakeContext(), bank: { get: () => null } });
  e.setItems([null, item()]);
  return e;
}

test("a frame read without Sound events allocates nothing in the sound path", () => {
  const e = engine();
  const copy = eventCopy([{ type: RI.EventType.Explosion }, { type: RI.EventType.WeaponFired }]);
  const bytes = bytesPerCall(() => e.play(freshPlays(soundEvents(copy, 1))));
  assert.ok(bytes < NO_ALLOCATION, `${bytes} bytes per frame read`);
});
