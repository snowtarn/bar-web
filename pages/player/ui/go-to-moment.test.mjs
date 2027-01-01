import assert from "node:assert/strict";
import { test } from "node:test";
import { goToMoment } from "./go-to-moment.mjs";
import { Toggle, UndoStack } from "./toggle.mjs";

const WHOLE_MAP = 9000;

// A page at frame 5000 that sees the whole map.
function page() {
  const transport = { first: 0, perSecond: 30, at: 5000, frame: () => transport.at };
  const camera = { target: [4000, 0, 4000], distance: WHOLE_MAP, yaw: 0, pitch: 1 };
  return {
    transport,
    viewer: { camera, cameraMoved() {} },
    bar: {
      seek(frame) {
        transport.at = frame;
      },
      poke() {},
      queue: { idle: async () => {} },
    },
    seekToggle: new Toggle(),
    undo: new UndoStack(),
    followCamera() {},
  };
}

const sees = ({ transport, viewer: { camera } }) => [
  transport.at,
  camera.target[0],
  camera.target[2],
  camera.distance,
];
const START = [5000, 4000, 4000, WHOLE_MAP];
const event = { key: "a", frame: 1000, place: { x: 10, z: 20 } };

test("goes to five seconds before, near the place", async () => {
  const ctx = page();
  await goToMoment(ctx, event);
  assert.deepEqual(sees(ctx), [850, 10, 20, 3000]);
});

test("the same again goes back, with the camera", async () => {
  const ctx = page();
  await goToMoment(ctx, event);
  await goToMoment(ctx, event);
  assert.deepEqual(sees(ctx), START);
});

test("Escape goes back too", async () => {
  const ctx = page();
  await goToMoment(ctx, event);
  ctx.undo.undoLatest();
  assert.deepEqual(sees(ctx), START);
});

test("an event without a place leaves the camera", async () => {
  const ctx = page();
  await goToMoment(ctx, { ...event, place: null });
  assert.deepEqual(sees(ctx), [850, 4000, 4000, WHOLE_MAP]);
});
