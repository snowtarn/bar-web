import assert from "node:assert/strict";
import { test } from "node:test";
import { PlaybackMonitor } from "./monitor.mjs";

// A monitor over a fake player and viewer, its clock in the test's hands.
function setup({ paused = false, hidden = false } = {}) {
  const entries = [];
  const player = { paused, status: (now) => ({ at: now, waitingFor: "frames" }) };
  const viewer = { framesDrawn: 0 };
  const env = { document: { hidden }, performance: {} };
  const monitor = new PlaybackMonitor((e) => entries.push(e), env);
  monitor.attach({ player, viewer });
  return { monitor, entries, player, viewer, env };
}

const kinds = (entries) => entries.map((e) => e.kind);

test("a second without a frame drawn while playing is a stall, with what the player waits for", () => {
  const { monitor, entries } = setup();
  monitor.detector.reset(0);
  monitor.tick(500);
  monitor.tick(1200);
  const stall = entries.find((e) => e.kind === "no-frame");
  assert.equal(stall.sinceMs, 1200);
  assert.deepEqual(stall.player, { at: 1200, waitingFor: "frames" });
});

test("a frame drawn after a long gap is logged as a slow frame", () => {
  const { monitor, entries, viewer } = setup();
  monitor.detector.reset(0);
  viewer.framesDrawn = 1;
  monitor.frame(300);
  assert.equal(entries[0].kind, "slow-frame");
  assert.equal(entries[0].gapMs, 300);
});

test("an animation frame that drew nothing does not count as a frame", () => {
  const { monitor, entries } = setup();
  monitor.frame(0);
  monitor.frame(5000);
  assert.deepEqual(entries, []);
});

test("a paused or hidden page is never stalled", () => {
  for (const options of [{ paused: true }, { hidden: true }]) {
    const { monitor, entries } = setup(options);
    monitor.detector.reset(0);
    monitor.tick(10_000);
    assert.equal(kinds(entries).includes("no-frame"), false);
  }
});

test("the state is logged at the first check and then every five seconds", () => {
  const { monitor, entries } = setup();
  for (const now of [0, 1000, 4000, 5100, 9000, 10_200]) monitor.tick(now);
  assert.equal(entries.filter((e) => e.kind === "state").length, 3);
});
