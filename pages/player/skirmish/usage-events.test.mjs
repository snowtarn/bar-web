import assert from "node:assert/strict";
import { test } from "node:test";
import { checkedEvent } from "../../usage/catalogue.mjs";
import { listenTo } from "../../usage/track.mjs";
import {
  aiOf,
  buildOf,
  endFields,
  kindOf,
  loadedFields,
  progressFields,
  startFields,
  trackKind,
} from "./usage-events.mjs";

const MANIFEST = "https://site.example/engine/2026.09.03-i12-6e10ba20e646/manifest.json";
const setup = (ais, extra = {}) => ({
  map: { name: "Hooked 1.1.1" },
  faction: "Armada",
  ais,
  ...extra,
});
const simple = { ai: "SimpleAI", faction: "Cortex", allyTeam: 1 };
const hard = { ai: "BARb", profile: "hard", faction: "Cortex", allyTeam: 1 };

test("a local game's start names the choices as words from the page's own lists", () => {
  const fields = startFields({ setup: setup([hard]), arch: "wasm64" }, MANIFEST);
  assert.deepEqual(fields, {
    mode: "local",
    map: "hooked",
    side: "armada",
    ai: "barb-hard",
    shape: "1v1",
    arch: "wasm64",
    build: "2026.09.03-i12-6e10ba20e646",
  });
  assert.ok(checkedEvent("skirmish_start", fields));
});

test("a map outside the list is 'other', several kinds of AI are 'mixed'", () => {
  const custom = setup([simple, hard], { map: { name: "Some Player's Map" } });
  const fields = startFields({ setup: custom, arch: "wasm32" }, "/manifest.json");
  assert.equal(fields.map, "other");
  assert.equal(fields.ai, "mixed");
  assert.equal(fields.shape, "1v2");
  assert.equal(aiOf([simple, simple]), "simpleai");
  assert.ok(checkedEvent("skirmish_start", fields)); // no build in a manifest without one
});

test("a scenario's id is told", () => {
  const scenario = setup([simple], { scenario: { id: "002" } });
  assert.equal(startFields({ setup: scenario, arch: "wasm64" }, MANIFEST).scenario, "002");
});

test("a game on BAR's server tells only the AI", () => {
  const fields = startFields({ net: { ai: "BARb" }, arch: "wasm64" }, MANIFEST);
  assert.equal(fields.mode, "online");
  assert.equal(fields.ai, "barb");
  assert.equal(fields.map, undefined);
  assert.ok(checkedEvent("skirmish_start", { ...fields, side: undefined }));
});

test("a room's game on BAR's server (no AI asked for) tells the AI as none", () => {
  const fields = startFields({ net: { ai: null }, arch: "wasm64" }, MANIFEST);
  assert.deepEqual([fields.mode, fields.ai], ["online", "none"]);
  assert.ok(checkedEvent("skirmish_start", { ...fields, side: undefined }));
});

test("the build is read from the manifest's address, if it has one", () => {
  assert.equal(buildOf(MANIFEST), "2026.09.03-i12-6e10ba20e646");
  assert.equal(buildOf("/manifest.json"), undefined);
});

test("game time is whole seconds at 30 frames a second", () => {
  assert.deepEqual(endFields("won", 3750), { result: "won", seconds: 125 });
  assert.deepEqual(progressFields(61, true), { seconds: 2, desync: true });
  assert.ok(checkedEvent("skirmish_end", endFields("lost", 0)));
  assert.ok(checkedEvent("skirmish_end", endFields("host-ended", 0)));
  assert.ok(checkedEvent("skirmish_progress", progressFields(900, false)));
});

test("progress carries the engine's memory in MiB, rounded down to 64", () => {
  const fields = progressFields(900, false, 3.3 * 2 ** 30);
  assert.equal(fields.memory_mb, 3328);
  assert.ok(checkedEvent("skirmish_progress", fields));
});

test("the skirmish page's kind: local, a room by link's game hosted or joined, BAR's server's", () => {
  assert.deepEqual(kindOf({ net: null, hosted: null }), { kind: "skirmish", roomId: null });
  assert.deepEqual(kindOf({ hosted: { roomId: "r1" } }), { kind: "room_game", roomId: "r1" });
  assert.deepEqual(kindOf({ net: { byLink: true, room: "r1" } }), {
    kind: "room_game",
    roomId: "r1",
  });
  assert.deepEqual(kindOf({ net: { byLink: false, room: null } }), {
    kind: "online_game",
    roomId: null,
  });
});

test("page_kind carries a room's tag, never its id, and fits the catalogue", async () => {
  const sent = [];
  listenTo((name, fields) => sent.push([name, fields]));
  await trackKind({ kind: "room_game", roomId: "r1" }, async (id) => `tag${id}`);
  await trackKind({ kind: "skirmish", roomId: null });
  listenTo(null);
  assert.deepEqual(sent, [
    ["page_kind", { kind: "room_game", room: "tagr1" }],
    ["page_kind", { kind: "skirmish" }],
  ]);
  for (const [name, fields] of sent) assert.ok(checkedEvent(name, fields));
});

test("a load's fields: its time, its parts and its megabytes, all the catalogue's", () => {
  const fields = loadedFields(
    21000,
    { files_ms: 5000, game_ms: 11000 },
    {
      received: 212_400_000,
      reused: 0,
    },
  );
  assert.deepEqual(fields, { ms: 21000, files_ms: 5000, game_ms: 11000, mb: 212, stored_mb: 0 });
  assert.ok(checkedEvent("skirmish_loaded", fields));
});

test("a load without its parts or bytes still has its time", () => {
  assert.deepEqual(loadedFields(21000, {}), { ms: 21000 });
  assert.ok(checkedEvent("skirmish_loaded", { ms: 21000 }));
});
