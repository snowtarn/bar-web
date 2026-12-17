import assert from "node:assert/strict";
import { test } from "node:test";
import type { BattleView } from "../lobby/battles.ts";
import { openRooms, runningBattles, summarize } from "./summary.ts";

const OURS = { engineVersions: ["2026.09.03"] };

function battle(id: number, extra: Partial<BattleView> = {}): BattleView {
  return {
    id,
    founder: "Host",
    ip: "1.2.3.4",
    port: 8452,
    maxPlayers: 16,
    passworded: false,
    engineName: "Recoil",
    engineVersion: "2026.09.03",
    mapName: "Map",
    title: "Title",
    gameName: "Game",
    spectatorCount: 2,
    locked: false,
    running: true,
    users: [],
    ...extra,
  };
}

test("a battle seen to start has a game time", () => {
  const summary = summarize(battle(1, { startedAt: 1_000 }), OURS, 61_400);
  assert.equal(summary.gameSeconds, 60);
  assert.equal(summary.joinable, true);
});

test("a battle names its engine version", () => {
  assert.equal(summarize(battle(1), OURS, 5_000).engine, "2026.09.03");
});

test("a battle running at login has none", () => {
  assert.equal("gameSeconds" in summarize(battle(1), OURS, 5_000), false);
});

test("a refused battle says why", () => {
  const summary = summarize(battle(1, { passworded: true }), OURS, 0);
  assert.deepEqual([summary.joinable, summary.reason], [false, "needs a password"]);
});

test("only running battles are listed, joinable first, longest game first", () => {
  const list = runningBattles(
    [
      battle(1, { startedAt: 9_000 }),
      battle(2, { running: false }),
      battle(3, { startedAt: 1_000 }),
      battle(4, { locked: true, startedAt: 0 }),
      battle(5),
    ],
    OURS,
    10_000,
  );
  assert.deepEqual(
    list.map((b) => b.id),
    [3, 1, 5, 4],
  );
});

test("a room not yet started may be joined as a player", () => {
  const summary = summarize(battle(1, { running: false }), OURS, 0);
  assert.deepEqual([summary.playerJoinable, summary.playerReason], [true, undefined]);
});

test("a running battle, a locked room or another engine is not joined as a player", () => {
  assert.equal(summarize(battle(1), OURS, 0).playerReason, "running: spectate it");
  const locked = battle(2, { running: false, locked: true });
  assert.equal(summarize(locked, OURS, 0).playerReason, "locked");
  const other = battle(3, { running: false, engineVersion: "2025.01.01" });
  assert.match(summarize(other, OURS, 0).playerReason ?? "", /engine/);
});

test("open rooms: ours first, then joinable ones, then the most spectators", () => {
  const open = (id: number, spectatorCount: number, extra: Partial<BattleView> = {}) =>
    battle(id, { running: false, spectatorCount, ...extra });
  const rooms = [open(1, 2), open(2, 1), open(3, 5), open(4, 9, { locked: true }), open(5, 1)];
  const list = openRooms([...rooms, battle(6)], OURS, 0, 5);
  assert.deepEqual(
    list.map((b) => b.id),
    [5, 3, 1, 2, 4],
  );
  assert.deepEqual(
    list.filter((b) => b.ours).map((b) => b.id),
    [5],
  );
});
