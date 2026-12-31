import assert from "node:assert/strict";
import { test } from "node:test";
import { ENGINE_NEEDS } from "../../ui/engine-support.mjs";
import { PROBLEMS } from "../../ui/problems.mjs";
import { problemFor } from "../ui/page-problem.mjs";
import {
  askedEngineOrProblem,
  deviceProblem,
  engineThere,
  keepsFiles,
  otherVersion,
  requireEngine,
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

// A site whose release now is `release` and whose engine manifest answers with `status`.
const siteNow = (release, status) => async (address, options) =>
  options?.method === "HEAD" ? { status } : { ok: true, json: async () => ({ release }) };
const engineAt = (fetchFn, own = "OLD") =>
  requireEngine("/engine/a/manifest.json", { own, here: "https://site.example/play", fetchFn });

test("a page left open over a release says that the site was updated, not that it has no engine", async () => {
  await assert.rejects(engineAt(siteNow("NEW", 404)), { kind: "updated" });
  await assert.rejects(engineAt(siteNow("OLD", 404)), { kind: "engineOff" });
  await assert.rejects(engineAt(siteNow("NEW", 404), null), { kind: "engineOff" });
  await engineAt(siteNow("NEW", 200));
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

test("where the browser refuses its file storage a computer goes on and a phone is told", async () => {
  const refusing = {
    getDirectory: () =>
      Promise.reject(new DOMException("Security error when calling GetDirectory", "SecurityError")),
  };
  const refused = (problem) => problem.kind === "filesRefused";
  const phone = { ...DESKTOP, coarse: true };
  assert.equal(await keepsFiles(DESKTOP, refusing), false);
  await assert.rejects(keepsFiles(phone, refusing), refused);
  assert.equal(await keepsFiles(phone, { getDirectory: async () => ({}) }), true);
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

test("a run whose files did not fit in the storage says how much it needs", () => {
  const problem = startProblem({ error: "StorageShort: 419430400 bytes needed\n at x" });
  assert.equal(problem.kind, "storageShort");
  assert.equal(problem.detail, "about 400 MB more");
  assert.equal(startProblem({ error: "StorageShort: 0 bytes needed" }).detail, "more space");
});

test("a download that failed is told in plain words", () => {
  const error = "LoadError: pool/96/5f.gz: HTTP 404";
  const problem = startProblem({ error, reason: "missing" });
  assert.equal(problem.kind, "downloadFailed");
  assert.match(problemFor(problem, {}).text, /does not have one of its files/);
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

test("a page that cannot draw says so", () => {
  const result = { error: "viewer: no WebGL2", cannotDraw: "no WebGL2", viewer: null };
  assert.equal(startProblem(result).kind, "cannotDraw");
});
