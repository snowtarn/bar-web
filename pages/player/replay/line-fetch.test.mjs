import assert from "node:assert/strict";
import { test } from "node:test";
import {
  answer,
  fakeClock,
  fakeServer,
  LOST,
  SILENT,
} from "../../../tests/fixtures/player/fake-line.mjs";
import { createLine } from "./line.mjs";
import { lineFetch, onLine } from "./line-fetch.mjs";

// The text that comes of the scripted answers within `seconds`, or the error.
async function textOf(answers, seconds = 0) {
  const clock = fakeClock();
  const { asked, fetchFn } = fakeServer(...answers);
  const fetchOnLine = lineFetch({ line: createLine({ timer: clock.timer }), fetchFn });
  const text = fetchOnLine("https://data/info")
    .then((response) => response.text())
    .catch((error) => error.message);
  await clock.pass(seconds * 1000);
  return { text: await text, asked: asked.length };
}

test("an answer comes as it is", async () => {
  assert.deepEqual(await textOf([answer("hello")]), { text: "hello", asked: 1 });
});

test("a request that is never answered is asked again", async () => {
  assert.deepEqual(await textOf([SILENT, answer("hello")], 20), { text: "hello", asked: 2 });
});

test("requests that are never answered end in an error", async () => {
  const silence = [SILENT, SILENT, SILENT];
  assert.deepEqual(await textOf(silence, 60), { text: "no bytes for 20 s", asked: 3 });
});

test("an answer that stops on its way ends in an error", async () => {
  const stopped = answer("hel", { end: "hang" });
  assert.deepEqual(await textOf([stopped], 20), { text: "no bytes for 20 s", asked: 1 });
});

test("a request that is given up is ended before the next", async () => {
  const clock = fakeClock();
  const ended = [];
  const fetchFn = async (_url, { signal }) => {
    ended.push(signal);
    return ended.length === 1 ? new Promise(() => {}) : answer(`${ended[0].aborted}`);
  };
  const asked = lineFetch({ line: createLine({ timer: clock.timer }), fetchFn })(
    "https://data/info",
  );
  await clock.pass(20_000);
  assert.equal(await (await asked).text(), "true");
});

test("a body that is given up is ended", async () => {
  const clock = fakeClock();
  let ended = false;
  const body = new ReadableStream({
    cancel() {
      ended = true;
    },
  });
  const line = createLine({ timer: clock.timer });
  const text = new Response(onLine(body, line)).text().catch((error) => error.message);
  await clock.pass(20_000);
  assert.deepEqual([await text, ended], ["no bytes for 20 s", true]);
});

test("a refused request fails at once", async () => {
  assert.deepEqual(await textOf([LOST]), { text: "Failed to fetch", asked: 1 });
});
