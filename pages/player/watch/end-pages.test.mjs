import assert from "node:assert/strict";
import { test } from "node:test";
import { endPages, playThisMap } from "./end-pages.mjs";

const PLAY = "https://bar.example/play";

test("Play this map leads to Play with the replay's map, when Play has it", () => {
  assert.equal(playThisMap(PLAY, "Hooked_1.1.1"), `${PLAY}?map=hooked`);
  assert.equal(playThisMap(PLAY, "some_map_play_has_not"), null);
  assert.equal(playThisMap(null, "hooked_1.1.1"), null);
});

test("only the pages that the site has are led to", async () => {
  const site = (config) => async () => new Response(JSON.stringify({ version: 2, ...config }));
  const labels = async (config) =>
    (await endPages("hooked_1.1.1", "https://bar.example/w/a", site(config))).map((p) => p.label);
  assert.deepEqual(await labels({ home: "/replays" }), ["All replays", "Play this map"]);
  assert.deepEqual(await labels({}), ["Play this map"]);
});
