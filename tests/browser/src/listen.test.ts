import assert from "node:assert/strict";
import { test } from "node:test";
import { type Listened, listenProblem } from "./listen.ts";

const heard = (changes: Partial<Listened>): Listened => ({
  starts: 3,
  waitedS: 4,
  framesDrawn: 200,
  sound: null,
  problem: null,
  renderer: null,
  ...changes,
});

test("a source started: the page makes sound", () => {
  assert.equal(listenProblem(heard({})), null);
});

test("silence says how long, how many frames were drawn and the page's own reason", () => {
  const problem = listenProblem(
    heard({ starts: 0, waitedS: 60, framesDrawn: 3, problem: "no-events" }),
  );
  assert.equal(
    problem,
    "no sound started within 60 s of a tap, 3 frames drawn, the page says: no-events",
  );
});

test("silence names the renderer the page chose", () => {
  const problem = listenProblem(
    heard({ starts: 0, waitedS: 60, framesDrawn: 2, renderer: "webgl2 · SwiftShader" }),
  );
  assert.equal(
    problem,
    "no sound started within 60 s of a tap, 2 frames drawn (webgl2 · SwiftShader)",
  );
});
