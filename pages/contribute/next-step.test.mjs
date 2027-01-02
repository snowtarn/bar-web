import assert from "node:assert/strict";
import { test } from "node:test";
import { Refused } from "./api.mjs";
import { GameFailed } from "./game-failed.mjs";
import { nextStep } from "./next-step.mjs";

const refused = (status, error) => new Refused(status, { error });

for (const [name, error, failures, step] of [
  ["a game taken back", refused(409, "gone"), 1, { wait: 0 }],
  ["games taken back in a row", refused(409, "gone"), 3, { wait: 120 }],
  ["an unknown token", refused(401, "unknown"), 1, { join: true }],
  ["another version", refused(409, "version"), 1, { reload: true }],
  ["a blocked browser", refused(403, "blocked"), 1, { stop: "blocked" }],
  ["a site without it", refused(404), 1, { stop: "broken" }],
  ["a busy site", refused(503, "unavailable"), 2, { wait: 60 }],
  ["a lost connection", new TypeError("Failed to fetch"), 1, { wait: 30 }],
  ["a long lost connection", new TypeError("Failed to fetch"), 50, { wait: 900 }],
  ["a game out of step", new GameFailed("desync"), 1, { wait: 0 }],
  ["three failed games", new GameFailed("engine"), 3, { stop: "failing" }],
  ["too little memory", new GameFailed("memory"), 1, { stop: "memory" }],
])
  test(`after ${name}: ${JSON.stringify(step)}`, () =>
    assert.deepEqual(nextStep(error, failures), step));
