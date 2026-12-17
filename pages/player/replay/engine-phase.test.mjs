import assert from "node:assert/strict";
import { test } from "node:test";
import { enginePhaseOf } from "./engine-phase.mjs";

const load = (text) => `[t=00:00:25.665500][f=-000001] [LoadScreen::SetLoadMessage] text="${text}"`;

test("the engine's load messages say whether it loads the map or the game", () => {
  assert.equal(enginePhaseOf(load("Parsing Map Information")), "engine-map");
  assert.equal(enginePhaseOf(load("Loading Map (82 MB)")), "engine-map");
  assert.equal(enginePhaseOf(load("Loading Unit Definitions")), "engine-game");
  assert.equal(enginePhaseOf(load("Loading Map Tiles")), "engine-game");
});

test("the archive check starts when the engine adds the map's archives", () => {
  const line =
    "[t=00:00:00.501915][f=-000001] [PreGame::AddMapArchivesToVFS][server=0x9ea0d00] using map";
  assert.equal(enginePhaseOf(line), "engine-archive");
});

test("the first line with a game frame means the game starts, other lines say nothing", () => {
  assert.equal(enginePhaseOf("[t=00:00:51.487764][f=0000000] [RenderInterface] v4 block"), "start");
  assert.equal(enginePhaseOf("[f=-000001] [Initial Spawn] manual spawning"), null);
  assert.equal(enginePhaseOf("[f=-000001] Loading tweakdefs1 modoption"), null);
});
