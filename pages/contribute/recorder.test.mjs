import assert from "node:assert/strict";
import { test } from "node:test";
import { checkedRecording, recordGame, stageTeller } from "./recorder.mjs";

function told(...messages) {
  const stages = [];
  const tell = stageTeller((stage) => stages.push(stage));
  for (const progress of messages) tell({ progress });
  return stages;
}

const batch = (batch, receivedBytes, plannedBytes) => ({
  phase: "download",
  batch,
  receivedBytes,
  plannedBytes,
});

test("downloads side by side are one, and the first is not taken for all", () => {
  const stages = told(batch(1, 10e6, 10e6), batch(2, 190e6, 390e6));
  assert.deepEqual(stages, [
    { stage: "download", share: 0.05, bytes: 10e6 },
    { stage: "download", share: 0.5, bytes: 200e6 },
  ]);
});

test("the game loads until its first frame, then it is recorded", () => {
  const stages = told(
    { phase: "simulate", frame: 0, lastFrame: 100 },
    { phase: "simulate", frame: 25, lastFrame: 100 },
  );
  assert.deepEqual(stages, [{ stage: "load" }, { stage: "record", share: 0.25 }]);
});

test("a game out of step ends at once", () => {
  const out = { phase: "simulate", frame: 90, lastFrame: 100, desync: 60 };
  assert.throws(() => told(out), { reason: "desync" });
});

const good = { exit: { code: 0 }, sync: { ok: true }, recorded: { bytes: 5 } };

test("only a whole and true recording is taken", () => {
  assert.deepEqual(checkedRecording(good), { bytes: 5 });
  assert.throws(() => checkedRecording({ ...good, sync: { ok: false } }), { reason: "desync" });
  assert.throws(() => checkedRecording({ ...good, exit: { abort: "x" } }), { reason: "engine" });
  assert.throws(() => checkedRecording({ refused: true, error: "other engine" }), {
    reason: "engine",
  });
});

// Workers that answer with `answers`, one each.
function workers(...answers) {
  const made = [];
  const makeWorker = () => {
    const worker = { terminate() {} };
    worker.postMessage = () => worker.onmessage({ data: answers[made.length - 1] });
    made.push(worker);
    return worker;
  };
  return { made, makeWorker };
}

const options = () => ({ signal: new AbortController().signal, onProgress() {} });

test("a download that failed is tried again, a broken engine is not", async () => {
  const lost = { error: "no answer", reason: "network" };
  const again = workers(lost, { done: good });
  assert.deepEqual(await recordGame({}, { ...options(), ...again }), { bytes: 5 });
  const never = workers(lost, lost, lost, { done: good });
  await assert.rejects(recordGame({}, { ...options(), ...never }), { reason: "download" });
  const broken = workers({ error: "unreachable" }, { done: good });
  await assert.rejects(recordGame({}, { ...options(), ...broken }), { reason: "engine" });
  assert.equal(broken.made.length, 1);
});
