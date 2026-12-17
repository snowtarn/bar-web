import assert from "node:assert/strict";
import { test } from "node:test";
import { placingNow } from "./sensor-coverage.mjs";

// A viewer that sees the ground 10 elmos per CSS pixel from the canvas's corner, so that the
// pointer at the canvas's middle is over (1000, 1000).
function context(state) {
  return {
    mode: { state },
    canvas: { clientWidth: 200, clientHeight: 200 },
    viewer: {
      groundAt: ([x, y]) => [x * 10, 0, y * 10],
      groundHeight: () => 0,
    },
  };
}

test("nothing is placed while no building is chosen", () => {
  assert.equal(placingNow(context({ kind: "idle" }), [100, 100]), null);
});

test("nothing is placed before the pointer has been seen", () => {
  assert.equal(placingNow(context({ kind: "build", def: 5 }), null), null);
});

test("a chosen building is placed at the ground under the pointer", () => {
  const placing = placingNow(context({ kind: "build", def: 5 }), [100, 100]);
  assert.equal(placing?.def, 5);
  assert.ok(Math.abs((placing?.x ?? 0) - 1000) < 5);
});
