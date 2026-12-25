import assert from "node:assert/strict";
import { test } from "node:test";
import { buildTrack, encodePart } from "../data/track.mjs";
import { RecordedCursors, ReplayFileCursors } from "./source.mjs";

// Decoded messages: one player's cursor every 5 frames for `frames` frames.
function messages(frames) {
  const cursors = [];
  for (let f = 0; f < frames; f += 5) cursors.push(f, 0, f, 2 * f);
  return { chat: [], cameras: [], cursors, commands: [], marks: [], lastFrame: frames - 1 };
}

// A server holding a track's files: answers fetches by path, and lists what was asked.
function server(frames) {
  const { index, parts } = buildTrack(messages(frames), frames - 1);
  const files = new Map([["/rec/cursors/index.json", JSON.stringify(index)]]);
  parts.forEach((p, k) => {
    index.parts[k].sha256 = `hash${k}`;
    files.set(`/rec/${index.parts[k].file}`, encodePart(p));
  });
  files.set("/rec/cursors/index.json", JSON.stringify(index));
  const asked = [];
  const fetchFn = async (url) => {
    asked.push(`${url.pathname}${url.search}`);
    const body = files.get(url.pathname);
    return body === undefined ? new Response(null, { status: 404 }) : new Response(body);
  };
  return { fetchFn, asked };
}

const settle = () => new Promise((r) => setTimeout(r, 10));

test("nothing is fetched until the timeline is asked for", async () => {
  const { fetchFn, asked } = server(4000);
  new RecordedCursors(new URL("http://x/rec/"), fetchFn);
  await settle();
  assert.deepEqual(asked, []);
});

test("the parts the play head needs are fetched once, by their hash", async () => {
  const { fetchFn, asked } = server(4000);
  const source = new RecordedCursors(new URL("http://x/rec/"), fetchFn);
  const timeline = await source.timeline();
  source.want(100);
  source.want(100); // under way: not asked again
  await settle();
  assert.deepEqual(asked, [
    "/rec/cursors/index.json",
    "/rec/cursors/0000.bin.br?sha256=hash0",
    "/rec/cursors/0001.bin.br?sha256=hash1",
  ]);
  const shown = new Uint8Array(256).fill(1);
  assert.equal(timeline.at(100, shown).xs[0], 100);
});

test("a recording without the track has no cursors", async () => {
  const fetchFn = async () => new Response(null, { status: 404 });
  assert.equal(await new RecordedCursors(new URL("http://x/rec/"), fetchFn).timeline(), null);
});

test("the engine viewer's cursors come from the replay file's messages", async () => {
  const source = new ReplayFileCursors(messages(4000));
  const timeline = await source.timeline();
  source.want(2000);
  await settle();
  const shown = new Uint8Array(256).fill(1);
  assert.deepEqual([timeline.at(2000, shown).xs[0], timeline.at(2000, shown).zs[0]], [2000, 4000]);
  assert.equal(await new ReplayFileCursors(messages(0)).timeline(), null);
});

test("a part that failed is asked for again after a pause, not at every want", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { fetchFn, asked } = server(1000);
  const offline = async (url) => {
    const response = await fetchFn(url);
    if (url.pathname.endsWith(".bin.br")) throw new TypeError("offline");
    return response;
  };
  const source = new RecordedCursors(new URL("http://x/rec/"), offline);
  const wantTwice = async () => {
    for (let i = 0; i < 2; i++) {
      source.want(100);
      await new Promise(setImmediate);
    }
  };
  await wantTwice();
  assert.equal(asked.length, 2); // the index and the part
  t.mock.timers.tick(5000);
  await wantTwice();
  assert.equal(asked.length, 3);
});
