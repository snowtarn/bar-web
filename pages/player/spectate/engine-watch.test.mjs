import assert from "node:assert/strict";
import { test } from "node:test";
import { createEngineWatch, STALL_MS, statusLine } from "./engine-watch.mjs";

function watched() {
  const clock = { t: 0 };
  return { clock, watch: createEngineWatch(() => clock.t) };
}

test("an engine whose pictures keep coming has not stopped", () => {
  const { clock, watch } = watched();
  for (let i = 1; i < 30; i++) {
    clock.t += 1000;
    watch.seen(i);
  }
  assert.equal(watch.stopped(), undefined);
});

test("no picture yet is not a stop (the load screen says it)", () => {
  const { clock, watch } = watched();
  clock.t += 10 * STALL_MS;
  assert.equal(watch.stopped(), undefined);
});

test("pictures standing still for the limit say the engine stopped", () => {
  const { clock, watch } = watched();
  watch.seen(5);
  clock.t += STALL_MS - 1;
  assert.equal(watch.stopped(), undefined);
  clock.t += 1;
  assert.match(watch.stopped(), /^engine stopped: no new picture for 8 s/);
  watch.seen(6);
  assert.equal(watch.stopped(), undefined);
});

test("a paused game is no stop, and the limit counts from its end", () => {
  const { clock, watch } = watched();
  watch.seen(5);
  for (let i = 0; i < 30; i++) {
    clock.t += 1000;
    watch.seen(5, true);
  }
  assert.equal(watch.stopped(), undefined);
  clock.t += STALL_MS;
  watch.seen(5);
  assert.match(watch.stopped() ?? "", /no new picture for 8 s/);
});

test("a game file the engine waits for is named", () => {
  const { clock, watch } = watched();
  watch.seen(5);
  clock.t += 2000;
  watch.waitingFor("pool/ab/cdef.gz");
  clock.t += STALL_MS;
  assert.match(watch.stopped(), /waiting 8 s for the game file pool\/ab\/cdef\.gz$/);
  watch.waitingFor(null);
  assert.equal(watch.stopped(), "engine stopped: no new picture for 10 s");
});

test("a battle that ended is said in place of the engine having stopped", () => {
  const stopped = "engine stopped: no new picture for 9 s";
  assert.equal(statusLine({ ended: "the battle has ended", stopped }), "the battle has ended");
  assert.equal(statusLine({ stopped, playback: "live" }), stopped);
  assert.equal(statusLine({ notice: "WebGL2", playback: "live" }), "WebGL2\nlive");
});
