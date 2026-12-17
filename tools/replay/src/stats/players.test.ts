import assert from "node:assert/strict";
import { test } from "node:test";
import type { PlayerInfo } from "../../../../renderer/ts/scene/src/reader/team-records.ts";
import { notePlayers } from "./players.ts";

const player = (id: number, spectator: boolean, name = `p${id}`) =>
  ({ id, team: id, name, spectator, present: true }) as PlayerInfo;

function seenAfter(...tables: PlayerInfo[][]): Map<number, PlayerInfo> {
  const seen = new Map<number, PlayerInfo>();
  for (const table of tables) notePlayers(seen, table);
  return seen;
}

test("a player who became a spectator (resigned, lost) is still a player", () => {
  const seen = seenAfter([player(0, false), player(1, false)], [player(0, false), player(1, true)]);
  assert.equal(seen.get(1)?.spectator, false);
});

test("a spectator from the start stays a spectator", () => {
  const seen = seenAfter([player(5, true)], [player(5, true)]);
  assert.equal(seen.get(5)?.spectator, true);
});

test("the latest name of a player is kept (a name is known once the player joined)", () => {
  const seen = seenAfter([player(0, true, "unknown")], [player(0, true, "joined")]);
  assert.equal(seen.get(0)?.name, "joined");
});

test("a player's latest entry is kept while the player stays one", () => {
  const seen = seenAfter([player(1, false, "before")], [player(1, true, "after")]);
  assert.deepEqual([seen.get(1)?.name, seen.get(1)?.spectator], ["after", false]);
});

test("a frame without a table adds nothing", () => {
  assert.equal(seenAfter([]).size, 0);
  const seen = new Map<number, PlayerInfo>();
  notePlayers(seen, null);
  assert.equal(seen.size, 0);
});
