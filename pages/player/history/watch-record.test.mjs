import assert from "node:assert/strict";
import { test } from "node:test";
import { watchFacts } from "./watch-record.mjs";

test("a watched battle names its room's teams and no side of ours", () => {
  const handover = {
    script: "[GAME]\n{\n\tMyPlayerName=Eve;\n}\n",
    battle: { game: "BAR 1", map: "Hooked", engine: "2026.09.03" },
  };
  const people = {
    battle: 7,
    members: [
      { name: "Amy", kind: "player", ally: 0, faction: "Armada" },
      { name: "Eve", kind: "spectator" },
    ],
  };
  assert.deepEqual(watchFacts(handover, people, "a1"), {
    id: "a1",
    mode: "watch",
    battle: 7,
    engine: "2026.09.03",
    map: "Hooked",
    game: "BAR 1",
    scenario: null,
    teams: [[{ name: "Amy", faction: "Armada", ai: null }]],
    name: "Eve",
    side: null,
  });
});
