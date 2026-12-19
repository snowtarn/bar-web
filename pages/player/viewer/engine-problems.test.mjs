import assert from "node:assert/strict";
import { test } from "node:test";
import { ENGINE_NEEDS } from "../../ui/engine-support.mjs";
import { PROBLEMS } from "../../ui/problems.mjs";
import {
  askedEngineOrProblem,
  deviceProblem,
  engineThere,
  otherVersion,
  startProblem,
} from "./engine-problems.mjs";

const DESKTOP = { coarse: false, memory64: true, isolated: true };
const answering = (status) => async () => ({ status });

test("a browser without 64-bit memory, or a page that is not isolated, is told before the engine starts", () => {
  assert.equal(deviceProblem(DESKTOP), null);
  assert.equal(deviceProblem({ ...DESKTOP, coarse: true }), null); // a phone is judged as a computer is
  assert.equal(deviceProblem({ ...DESKTOP, memory64: false }).detail, ENGINE_NEEDS.memory64);
  assert.equal(deviceProblem({ ...DESKTOP, isolated: false }).kind, "engineMissing");
});

test("a visitor who chose to try anyway is not refused", () => {
  const small = { ...DESKTOP, deviceMemory: 2 };
  assert.equal(
    deviceProblem(small, "engineMissing", undefined, new URLSearchParams("anyway=1")),
    null,
  );
  assert.notEqual(deviceProblem(small, "engineMissing", undefined, new URLSearchParams()), null);
});

test("a device problem's message names the missing need, for reports", () => {
  assert.equal(deviceProblem({ ...DESKTOP, deviceMemory: 2 }).message, "engineMissing: memory");
});

test("the skirmish page says what a skirmish needs, not what a replay needs", () => {
  const problem = deviceProblem({ ...DESKTOP, memory64: false }, "skirmishMissing");
  assert.equal(problem.kind, "skirmishMissing");
  assert.match(PROBLEMS.skirmishMissing(problem.detail).title, /^A skirmish needs a browser/);
});

test("a site whose engine manifest is not there has no engine", async () => {
  assert.equal(await engineThere("/m.json", answering(404)), false);
  assert.equal(await engineThere("/m.json", answering(200)), true);
  assert.equal(await engineThere("/m.json", answering(503)), true);
});

test("a run that ended before drawing names the step it stopped in", () => {
  const result = {
    error: "Error: content: HTTP 503\n  at x",
    viewer: null,
    phases: [{ phase: "download" }],
  };
  const problem = startProblem(result);
  assert.equal(problem.kind, "engineFailed");
  assert.equal(problem.detail, "downloading");
  assert.equal(problem.cause.message, "content: HTTP 503");
  assert.equal(startProblem({ error: "checks failed", viewer: {} }), null);
  assert.equal(startProblem({ viewer: null }), null);
});

const SITE = {
  engine: {
    index: "https://d/i",
    versions: [{ version: "2026.11.10" }, { version: "2026.09.03" }],
  },
};
const refused = (engineVersion) => ({ refused: true, error: "x", replayInfo: { engineVersion } });

test("an asked engine the site lacks is the engine version problem", () => {
  assert.throws(
    () => askedEngineOrProblem(SITE, "2025.01.01", null),
    (problem) => problem.kind === "engineVersion" && problem.detail === "2025.01.01",
  );
  assert.deepEqual(askedEngineOrProblem(SITE, null, { version: "2026.11.10" }), {
    version: "2026.11.10",
  });
  assert.equal(askedEngineOrProblem({}, null, null), null); // no engines named: the development server's
});

test("a replay of another supported version loads the page again with it", () => {
  assert.deepEqual(otherVersion(refused("2026.09.03"), SITE, "2026.11.10"), {
    version: "2026.09.03",
  });
});

test("a replay of an unsupported version is the engine version problem", () => {
  const problem = otherVersion(refused("2025.01.01"), SITE, "2026.11.10");
  assert.equal(problem.kind, "engineVersion");
  assert.equal(problem.detail, "2025.01.01");
});

test("no version move for a run that was not refused, or for the loaded version", () => {
  assert.equal(otherVersion({ error: "x" }, SITE, "2026.11.10"), null);
  assert.equal(otherVersion(refused("2026.11.10"), SITE, "2026.11.10"), null);
});
