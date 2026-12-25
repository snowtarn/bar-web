import assert from "node:assert/strict";
import { test } from "node:test";
import { loadTimeline, markOnce, pageMs } from "./load-timeline.mjs";

const phases = (entries) => entries.map(([phase, atMs]) => ({ phase, atMs }));

const FULL = phases([
  ["resolve", 100],
  ["download", 200],
  ["load-engine", 5100],
  ["engine-js", 5200],
  ["prepared", 6100],
  ["engine-archive", 7100],
  ["engine-map", 7600],
  ["engine-game", 9600],
  ["start", 20600],
  ["shown", 21000],
  ["first-picture", 31000],
]);

test("each stretch runs from one milestone to the next, from the first phase on", () => {
  assert.deepEqual(loadTimeline(FULL), {
    files_ms: 5000,
    program_ms: 1000,
    boot_ms: 1000,
    archive_ms: 500,
    map_ms: 2000,
    game_ms: 11000,
    shown_ms: 400,
    ready_ms: 10000,
  });
});

test("a milestone that never came leaves its stretch out and its time goes to the next", () => {
  const noMap = FULL.filter((p) => p.phase !== "engine-game");
  const spans = loadTimeline(noMap);
  assert.equal(spans.map_ms, undefined);
  assert.equal(spans.game_ms, 13000);
});

test("a load that has not got far has only its first stretches", () => {
  assert.deepEqual(loadTimeline(FULL.slice(0, 4)), { files_ms: 5000 });
  assert.deepEqual(loadTimeline([]), {});
});

test("a worker's wall-clock time goes on the page's clock", () => {
  assert.equal(pageMs(1_000_250.4, 1_000_000), 250);
});

test("a phase is marked once, at its first time", () => {
  const marked = [];
  assert.equal(markOnce(marked, "shown", 100.4), true);
  assert.equal(markOnce(marked, "shown", 200), false);
  assert.deepEqual(marked, [{ phase: "shown", atMs: 100 }]);
});
