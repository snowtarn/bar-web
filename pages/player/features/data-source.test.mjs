import assert from "node:assert/strict";
import { test } from "node:test";
import { AnswerStatus } from "../../../renderer/ts/scene/dist/index.js";
import { createDataSource } from "./data-source.mjs";

// A command channel that keeps the requests, an answer ring that gives what the test puts in
// it, and timers that run when the test says.
function setup({ room = true } = {}) {
  const sent = [];
  const queued = [];
  const ticks = [];
  const source = createDataSource({
    channel: {
      luaRequest(id, text, options) {
        if (room) sent.push(options ? { id, text, options } : { id, text });
        return room;
      },
    },
    answers: { take: () => queued.splice(0) },
    timers: {
      setInterval: (fn) => ticks.push(fn),
      clearInterval: () => {},
    },
  });
  const answer = (id, text, status = AnswerStatus.Ok) =>
    queued.push({ requestId: id, status, text });
  return { source, sent, answer, tick: () => ticks.at(-1)() };
}

test("a request goes out with a number and is answered with the text of its answer", async () => {
  const { source, sent, answer, tick } = setup();
  const pending = source.request("units");
  assert.deepEqual(sent, [{ id: 1, text: "units" }]);
  answer(1, "the units");
  tick();
  assert.equal(await pending, "the units");
});

test("a request carries the modifier keys it is asked with", () => {
  const { source, sent } = setup();
  source.request("build 7 0 0 40 0", 32);
  assert.deepEqual(sent, [{ id: 1, text: "build 7 0 0 40 0", options: 32 }]);
});

test("answers settle the requests they belong to, in whatever order they come", async () => {
  const { source, answer, tick } = setup();
  const [first, second] = [source.request("units"), source.request("spots")];
  answer(2, "two");
  answer(1, "one");
  tick();
  assert.deepEqual(await Promise.all([first, second]), ["one", "two"]);
});

test("a request with no data source, or a failed one, is refused with its name", async () => {
  const { source, answer, tick } = setup();
  const [none, failed] = [source.request("units"), source.request("spots")];
  answer(1, "", AnswerStatus.NoSource);
  answer(2, "", AnswerStatus.Failed);
  tick();
  await assert.rejects(none, /units: LuaUI has no data source/);
  await assert.rejects(failed, /spots: the data source failed/);
});

test("a request is refused when the command ring has no room", async () => {
  const { source } = setup({ room: false });
  await assert.rejects(source.request("units"), /units: the ring is full/);
});

test("stopping refuses the requests still waiting", async () => {
  const { source } = setup();
  const pending = source.request("units");
  source.stop();
  await assert.rejects(pending, /stopped/);
});
