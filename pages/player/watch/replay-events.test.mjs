import assert from "node:assert/strict";
import { test } from "node:test";
import { playbackWatch, readReplayEvents, showReplayEvents } from "./replay-events.mjs";

const PATH = "/api/replays/events";

test("playback has begun once frames go by without a pause", () => {
  const state = { frame: 100, paused: true };
  const moved = playbackWatch({ frame: () => state.frame, paused: () => state.paused });
  state.frame = 900; // a seek while paused
  assert.equal(moved(), false);
  state.paused = false;
  assert.equal(moved(), false);
  state.frame = 901;
  assert.equal(moved(), true);
});

test("a replay's events are read at its address", async () => {
  const asked = [];
  const answer = async (url) => {
    asked.push(url);
    return Response.json({ version: 1 });
  };
  assert.deepEqual(await readReplayEvents(PATH, "abc", answer), { version: 1 });
  assert.deepEqual(asked, [`${PATH}/abc`]);
});

test("any other answer is no events", async () => {
  const answers = [
    async () => new Response(null, { status: 204 }),
    async () => new Response("gone", { status: 404 }),
    async () => new Response("<html>"),
    async () => Promise.reject(new TypeError("offline")),
  ];
  for (const answer of answers) assert.equal(await readReplayEvents(PATH, "abc", answer), null);
});

test("a site that names no address is asked nothing", async () => {
  const fetchFn = () => assert.fail("asked");
  await showReplayEvents({}, { path: undefined, id: "abc", fetchFn });
});
