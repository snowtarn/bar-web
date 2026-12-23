import assert from "node:assert/strict";
import { test } from "node:test";
import { benchmarkOnce } from "./session.mjs";

// A viewer that answers a playback request at once and records what happened in order.
function fakeViewer(events, { fails = false } = {}) {
  const viewer = {
    playback: { wantedSpeed: 1, paused: false, requestSequence: 0 },
    playbackWritten: 0,
    setPlayback({ speed, paused }) {
      viewer.playbackWritten += 1;
      viewer.playback = {
        wantedSpeed: speed === 0 ? viewer.playback.wantedSpeed : speed,
        paused,
        requestSequence: viewer.playbackWritten,
      };
      events.push(paused ? "pause" : `play x${speed}`);
    },
    async benchmark(frames, beforeFrame) {
      for (let i = 0; i < frames; i++) beforeFrame();
      events.push(`benchmark ${frames}`);
      if (fails) throw new Error("no gpu");
      return { frames };
    },
  };
  return viewer;
}

test("with benchpause the game is paused during the benchmark and plays on at its speed after", async () => {
  const events = [];
  const result = await benchmarkOnce(fakeViewer(events), { benchFrames: 5, benchPause: true });
  assert.deepEqual(result, { frames: 5 });
  assert.deepEqual(events, ["pause", "benchmark 5", "play x1"]);
});

test("the game plays on after a benchmark that failed", async () => {
  const events = [];
  const viewer = fakeViewer(events, { fails: true });
  await assert.rejects(benchmarkOnce(viewer, { benchFrames: 5, benchPause: true }), /no gpu/);
  assert.deepEqual(events, ["pause", "benchmark 5", "play x1"]);
});

test("without benchpause the game is left playing; without frames nothing runs", async () => {
  const events = [];
  await benchmarkOnce(fakeViewer(events), { benchFrames: 5, benchPause: false });
  assert.equal(await benchmarkOnce(fakeViewer(events), { benchFrames: 0, benchPause: true }), null);
  assert.deepEqual(events, ["benchmark 5"]);
});

test("a long benchmark says how far it is", async (t) => {
  const said = t.mock.method(console, "info", () => {});
  await benchmarkOnce(fakeViewer([]), { benchFrames: 25, benchPause: false });
  assert.deepEqual(
    said.mock.calls.map((call) => call.arguments[0]),
    [1, 11, 21].map((frame) => `[viewer] benchmark: frame ${frame}`),
  );
});
