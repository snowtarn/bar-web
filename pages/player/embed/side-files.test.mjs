import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { chance } from "../../../renderer/ts/stream/src/testing/damage.ts";
import { fightAhead } from "../ui/graph/fights.mjs";
import { availableMetrics, valuesAt } from "../ui/graph/metrics.mjs";
import { eventText, markers } from "../ui/graph/model.mjs";
import { soundSideFile } from "./side-files.mjs";

const STATS = {
  frames: { first: 0, last: 90, perSecond: 30 },
  binFrames: 30,
  teams: [
    { team: 0, allyTeam: 0, name: "A" },
    { team: 1, allyTeam: 1, name: "B" },
  ],
  unitsAlive: [
    [1, 2, 3],
    [1, 1, 1],
  ],
  damageTaken: [
    [0, 5, 9],
    [0, 0, 1],
  ],
  series: { metalProduced: [[1, 2, 3]] },
  events: [{ frame: 30, kind: "tier2", allyTeam: 0, team: 0 }],
  chat: [{ frame: 10, from: "A", to: "all", text: "hello" }],
};
const CAMERAS = {
  players: [{ player: 3, name: "A", team: 0 }],
  samples: { 3: [[0, 1, 2, 3, 4, 5]] },
};

const encoded = (value) => new TextEncoder().encode(JSON.stringify(value));
const isSound = (name, value) => soundSideFile(name, encoded(value)) !== null;

beforeEach(() => mock.method(console, "warn", () => {}));

test("files as our tools write them are taken", () => {
  assert.ok(isSound("stats.json", STATS));
  assert.ok(isSound("cameras.json", CAMERAS));
  assert.ok(
    isSound("cursors/index.json", {
      perSecond: 30,
      partFrames: 9,
      lastFrame: 9,
      players: [1],
      parts: [],
    }),
  );
  assert.ok(isSound("assets.json", { files: [{ path: "a", url: "b", group: "c", bytes: 1 }] }));
});

test("statistics the graph would never come to an end with are not", () => {
  assert.ok(!isSound("stats.json", { ...STATS, binFrames: 0 }));
  assert.ok(!isSound("stats.json", { ...STATS, frames: { ...STATS.frames, last: 1e15 } }));
  assert.ok(!isSound("stats.json", { ...STATS, teams: undefined }));
});

test("what is no JSON is not", () => {
  assert.equal(soundSideFile("stats.json", Uint8Array.of(1, 2)), null);
});

test("other files pass as they are", () => {
  const bytes = Uint8Array.of(1, 2);
  assert.equal(soundSideFile("manifest.json", bytes), bytes);
});

const STRANGE = [null, -1, 1e300, "", "x".repeat(3000), [], {}, [null], true, 0.5];

/** A copy with one value somewhere in it, at any depth, made strange. */
function damaged(value, c) {
  if (typeof value !== "object" || value === null || c(4) === 0) return STRANGE[c(STRANGE.length)];
  const copy = structuredClone(value);
  const keys = Object.keys(copy);
  if (keys.length === 0) return STRANGE[c(STRANGE.length)];
  const key = keys[c(keys.length)];
  copy[key] = damaged(copy[key], c);
  return copy;
}

test("the interface can work with whatever passes", () => {
  const c = chance(11);
  let passed = 0;
  for (let k = 0; k < 3000; k++) {
    const stats = damaged(STATS, c);
    if (!isSound("stats.json", stats)) continue;
    passed++;
    for (const mark of markers(stats))
      eventText(mark, { teamName: String, allyName: String, clock: String });
    for (const { id } of availableMetrics(stats)) valuesAt(stats, id, 40);
    fightAhead(stats, 0);
  }
  assert.ok(passed > 50, `${passed} passed`);
});
