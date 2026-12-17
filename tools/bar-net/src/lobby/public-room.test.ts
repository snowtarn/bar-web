import assert from "node:assert/strict";
import { test } from "node:test";
import type { BattleView } from "./battles.ts";
import { emptyPublicRoom } from "./public-room.ts";

const ENGINE = "2026.09.03";

const room = (id: number, extra: Partial<BattleView> = {}): BattleView => ({
  id,
  founder: `Host[EU1][${id}]`,
  ip: "1.2.3.4",
  port: 8452,
  maxPlayers: 16,
  passworded: false,
  engineName: "Recoil",
  engineVersion: ENGINE,
  mapName: "Comet Catcher Remake 1.8",
  title: `Room ${id}`,
  gameName: "Beyond All Reason",
  spectatorCount: 1,
  locked: false,
  running: false,
  users: [`Host[EU1][${id}]`],
  ...extra,
});

const found = (battles: BattleView[]) => emptyPublicRoom(battles, "Host[EU1]", ENGINE)?.id;

test("an empty public room of the manager's instances is found", () => {
  assert.equal(found([room(1)]), 1);
});

test("a room with someone in it, running, passworded, locked or on another engine is not", () => {
  assert.equal(found([room(1, { users: ["Host[EU1][1]", "Amy"] })]), undefined);
  assert.equal(found([room(2, { running: true })]), undefined);
  assert.equal(found([room(3, { passworded: true })]), undefined);
  assert.equal(found([room(4, { locked: true })]), undefined);
  assert.equal(found([room(5, { engineVersion: "2025.01.01" })]), undefined);
  assert.equal(found([room(6, { founder: "Host[US1][6]", users: ["Host[US1][6]"] })]), undefined);
  assert.equal(found([room(7, { running: true }), room(8)]), 8);
});

test("a room someone spectates besides its autohost is not empty", () => {
  assert.equal(found([room(1, { spectatorCount: 2 }), room(2)]), 2);
});
