import assert from "node:assert/strict";
import { test } from "node:test";
import { downloadShare, stagesOf } from "./load-stages.mjs";

const states = (model) => stagesOf(model).map((s) => s.state);

test("the stages before the current step are done, the ones after wait", () => {
  assert.deepEqual(states({ step: "mount" }), ["done", "active", "waiting", "waiting", "waiting"]);
});

test("a step fills its stage by the steps passed", () => {
  const [, prepare] = stagesOf({ step: "mount" });
  assert.equal(prepare.fill, 1 / 3);
});

test("the download step fills its stage by the files stored", () => {
  const download = { files: 100, downloadedFiles: 30, reusedFiles: 15 };
  const [fetch] = stagesOf({ step: "download", download });
  assert.equal(fetch.fill, (2 + 0.45) / 3);
});

test("a download without files has made no progress", () => {
  assert.equal(downloadShare(null), 0);
  assert.equal(downloadShare({ files: 0, downloadedFiles: 0, reusedFiles: 0 }), 0);
});

test("an error marks the stage it happened in as failed", () => {
  assert.deepEqual(states({ step: "engine-map", error: { text: "x" } }).slice(2, 4), [
    "done",
    "failed",
  ]);
});

test("playing, or a finished load, completes every stage", () => {
  assert.deepEqual(new Set(states({ step: "simulate" })), new Set(["done"]));
  assert.deepEqual(
    new Set(states({ step: "engine", finished: "done: sync ok" })),
    new Set(["done"]),
  );
});

test("a step no stage knows leaves them all waiting", () => {
  assert.deepEqual(new Set(states({ step: "opening the recording" })), new Set(["waiting"]));
});
