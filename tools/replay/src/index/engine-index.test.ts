import assert from "node:assert/strict";
import { test } from "node:test";
import { buildEngineIndex, type MirroredReplay } from "./engine-index.ts";

function mirrored(id: string, date: string): MirroredReplay {
  return {
    id,
    date,
    map: "Isidis crack 1.1",
    mapFile: "isidis_crack_1.1",
    durationS: 600,
    teams: [["alice"], ["bob"]],
    game: "Beyond All Reason test-32128-210c5cc",
    engine: "2026.09.03",
    demo: `demos/${id}.sdfz`,
    bytes: 1000,
    uploaded: "2026-12-01T12:00:00Z",
  };
}

test("engine entries are newest first, without a recording, with a short game name", () => {
  const index = buildEngineIndex(
    [mirrored("a", "2026-12-01T10:00:00Z"), mirrored("b", "2026-12-02T10:00:00Z")],
    () => ({ playable: true }),
  );
  assert.deepEqual(
    index.replays.map((e) => e.id),
    ["b", "a"],
  );
  assert.equal(index.generated, "2026-12-02T10:00:00Z");
  assert.equal(index.replays[0].enhanced, false);
  assert.equal(index.replays[0].game, "test-32128-210c5cc");
  assert.equal(index.replays[0].demo, "demos/b.sdfz");
});

test("an entry is playable only when its game and map are mirrored", () => {
  const index = buildEngineIndex(
    [mirrored("a", "2026-12-01T10:00:00Z"), mirrored("b", "2026-12-02T10:00:00Z")],
    (r) => ({ playable: r.id === "a" }),
  );
  assert.deepEqual(
    index.replays.map((e) => [e.id, e.playable]),
    [
      ["b", false],
      ["a", true],
    ],
  );
});

test("an empty index has no generated date", () => {
  assert.equal(buildEngineIndex([], () => ({ playable: true })).generated, "");
});

test("an entry names what the engine page needs instead of BAR's replay API", () => {
  const [entry] = buildEngineIndex([mirrored("a", "2026-12-01T10:00:00Z")], () => ({
    playable: true,
  })).replays;
  assert.equal(entry?.gameVersion, "Beyond All Reason test-32128-210c5cc");
  assert.equal(entry?.mapFile, "isidis_crack_1.1");
});

test("an entry names no game size, whatever the manifest holds", () => {
  const record = mirrored("a", "2026-12-01T10:00:00Z");
  const [entry] = buildEngineIndex([record], () => ({ playable: true })).replays;
  assert.equal("gameBytes" in (entry ?? {}), false);
});
