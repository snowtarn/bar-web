import assert from "node:assert/strict";
import { test } from "node:test";
import {
  answer,
  fakeClock,
  fakeServer,
  SILENT,
} from "../../../tests/fixtures/player/fake-line.mjs";
import { createLine } from "./line.mjs";
import { programAnswer } from "./program-answer.mjs";

const CHECKED = { integrity: "sha256-abc=" };

// The program's text by a request that the test settles itself, and by the scripted answers after it.
function asking(answers, { request = CHECKED, check } = {}) {
  const clock = fakeClock();
  const line = createLine({ timer: clock.timer });
  const first = Promise.withResolvers();
  const server = fakeServer(...answers);
  const signals = [];
  const fetchFn = (url, init) => {
    signals.push(init.signal);
    return signals.length === 1 ? first.promise : server.fetchFn(url, init);
  };
  const text = programAnswer("https://data/program", { line, fetchFn, request, check })
    .then((response) => response.text())
    .catch((error) => error.message);
  return { clock, first, text, signals };
}

test("a program that comes at once is asked for once", async () => {
  const { first, text, signals } = asking([]);
  first.resolve(answer("program"));
  assert.deepEqual([await text, signals.length], ["program", 1]);
});

test("a program that does not come is asked for again, and the first request ended", async () => {
  const { clock, text, signals } = asking([answer("program")]);
  await clock.pass(20_000);
  assert.equal(await text, "program");
  assert.equal(signals[0].aborted, true);
});

test("a slow program is never given up", async () => {
  const { clock, first, text, signals } = asking([SILENT]);
  await clock.pass(30_000);
  assert.equal(signals[0].aborted, false);
  first.resolve(answer("slow program"));
  assert.equal(await text, "slow program");
  assert.equal(signals[1].aborted, true);
});

test("a second answer that is not the program is refused", async () => {
  const check = async () => {
    throw new Error("wrong hash");
  };
  const { clock, text } = asking([answer("another")], { check });
  await clock.pass(20_000);
  assert.equal(await text, "wrong hash");
});

test("a program without a known hash that stops on its way ends in an error", async () => {
  const { clock, first, text } = asking([], { request: {} });
  first.resolve(answer("prog", { end: "hang" }));
  await clock.pass(20_000);
  assert.equal(await text, "no bytes for 20 s");
});
