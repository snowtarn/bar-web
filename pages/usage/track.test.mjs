import assert from "node:assert/strict";
import { test } from "node:test";
import {
  listenTo,
  listenToErrors,
  track,
  trackError,
  trackedSeek,
  trackUiReady,
} from "./track.mjs";

test("events tracked before anyone listens are given to the first listener", () => {
  listenTo(null);
  track("play");
  const heard = [];
  listenTo((name) => heard.push(name));
  track("pause");
  listenTo(null);
  assert.deepEqual(heard, ["play", "pause"]);
});

test("the page taking input is told once, in whole milliseconds", () => {
  const heard = [];
  listenTo((name, fields) => heard.push([name, fields]));
  trackUiReady(1234.6);
  trackUiReady(5000);
  listenTo(null);
  assert.deepEqual(heard, [["ui_ready", { ms: 1235 }]]);
});

test("a tracked seek is told once it is done, with the time it took", async () => {
  const heard = [];
  listenTo((name, fields) => heard.push([name, fields]));
  const clock = { now: 100 };
  const seek = () => {
    clock.now = 350;
    return Promise.resolve();
  };
  await trackedSeek(seek, { from: 10.4, to: 70.6, via: "link" }, () => clock.now);
  await Promise.resolve();
  listenTo(null);
  assert.deepEqual(heard, [["seek", { from: 10, to: 71, ms: 250, via: "link" }]]);
});

test("a seek to the second it is at already is not told", async () => {
  const heard = [];
  listenTo((name) => heard.push(name));
  await trackedSeek(() => Promise.resolve(), { from: 120.2, to: 119.9 });
  await Promise.resolve();
  listenTo(null);
  assert.deepEqual(heard, []);
});

test("errors the page caught go to the error listener, and nowhere without one", () => {
  const heard = [];
  listenToErrors((kind, thrown, extra) => heard.push([kind, thrown.message, extra]));
  trackError("worker", new Error("x"), { worker: "sim" });
  listenToErrors(null);
  trackError("worker", new Error("lost"));
  assert.deepEqual(heard, [["worker", "x", { worker: "sim" }]]);
});
