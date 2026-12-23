import assert from "node:assert/strict";
import { test } from "node:test";
import { readStatus, roomSides } from "./protocol.ts";
import type { Member } from "./room.ts";
import {
  AI_COLOR,
  freeTeam,
  type LobbyLine,
  linesFor,
  newAiName,
  type RoomRequest,
} from "./room-admin.ts";

const AIS = ["SimpleAI", "BARb"];
const ROOM: Member[] = [
  { name: "Host[EU1]", kind: "host" },
  { name: "me", kind: "player", team: 0, ally: 0 },
  { name: "friend", kind: "player", team: 2, ally: 1 },
  { name: "SimpleAI1", kind: "ai", team: 1, ally: 1, ai: "SimpleAI", faction: "Armada" },
  { name: "BARb1", kind: "ai", team: 4, ally: 1, ai: "BARb", faction: "Cortex" },
  { name: "watcher", kind: "spectator" },
];

// The lines of `request` in ROOM.
const linesOf = (request: RoomRequest, sides = roomSides(false)) =>
  linesFor(request, ROOM, AIS, sides);

// The one line of `request` in ROOM.
function lineOf(request: RoomRequest): LobbyLine {
  const lines = linesOf(request);
  assert.equal(lines.length, 1);
  return lines[0];
}

// The ADDBOT or UPDATEBOT line's name, status and colour.
function botLine(args: string) {
  const [name, status, color, ai] = args.split(" ");
  return { name, ...readStatus(Number(status)), color: Number(color), ai };
}

test("a new AI takes the first free team and number, ready, on the asked ally team", () => {
  const line = lineOf({ kind: "add-ai", ai: "SimpleAI", ally: 0 });
  assert.equal(line.command, "ADDBOT");
  assert.deepEqual(botLine(line.args), {
    name: "SimpleAI2",
    ready: true,
    team: 3,
    ally: 0,
    player: true,
    side: 0,
    color: AI_COLOR,
    ai: "SimpleAI",
  });
});

test("only the site's AIs may be added, and only to an ally team that can be", () => {
  assert.throws(() => linesOf({ kind: "add-ai", ai: "Other", ally: 0 }), /no such AI/);
  assert.throws(() => linesOf({ kind: "add-ai", ai: "BARb", ally: 16 }), /ally/);
  assert.throws(() => linesOf({ kind: "add-ai", ai: "BARb", ally: -1 }), /ally/);
});

test("an AI is moved to another ally team on its own team, and removed by name", () => {
  const moved = lineOf({ kind: "move-ai", name: "BARb1", ally: 0 });
  assert.equal(moved.command, "UPDATEBOT");
  const { team, ally, ready, side } = botLine(moved.args);
  assert.deepEqual({ team, ally, ready, side }, { team: 4, ally: 0, ready: true, side: 1 });
  assert.deepEqual(lineOf({ kind: "remove-ai", name: "SimpleAI1" }), {
    command: "REMOVEBOT",
    args: "SimpleAI1",
  });
  assert.throws(() => linesOf({ kind: "remove-ai", name: "friend" }), /no AI/);
});

test("a player is moved with SPADS's !force, its ally teams counted from 1", () => {
  assert.deepEqual(lineOf({ kind: "move-player", name: "friend", ally: 0 }), {
    command: "SAYBATTLE",
    args: "!force friend team 1",
  });
  assert.throws(() => linesOf({ kind: "move-player", name: "watcher", ally: 0 }));
  assert.throws(() => linesOf({ kind: "move-player", name: "a b", ally: 0 }));
});

test("a player is made a watcher with SPADS's !spec", () => {
  assert.deepEqual(lineOf({ kind: "spectate", name: "friend" }), {
    command: "SAYBATTLE",
    args: "!spec friend",
  });
  assert.throws(() => linesOf({ kind: "spectate", name: "watcher" }));
});

test("the map is asked for with !map, on one line", () => {
  assert.deepEqual(lineOf({ kind: "map", map: " Supreme Isthmus v2.1 " }), {
    command: "SAYBATTLE",
    args: "!map Supreme Isthmus v2.1",
  });
  assert.throws(() => linesOf({ kind: "map", map: "a\nb" }), /map/);
});

test("the room's own flow sends nothing here", () => {
  assert.deepEqual(linesOf({ kind: "start" }), []);
});

test("names and teams: the first free ones", () => {
  assert.equal(freeTeam([]), 0);
  assert.equal(freeTeam(ROOM), 3);
  assert.equal(newAiName("BARb", ROOM), "BARb2");
});

test("a new AI's profile follows its ADDBOT as a quiet !aiProfile, as BAR's lobby sends it", () => {
  const [bot, profile] = linesOf({ kind: "add-ai", ai: "BARb", ally: 1, profile: "hard" });
  assert.equal(botLine(bot.args).name, "BARb2");
  assert.deepEqual(profile, {
    command: "SAYBATTLE",
    args: '!aiProfile BARb2 {"profile":"hard"}',
    quiet: true,
  });
  assert.throws(() => linesOf({ kind: "add-ai", ai: "BARb", ally: 1, profile: "a b" }), /profile/);
});

test("an AI of the same kind gets another profile, or another faction on its own team", () => {
  assert.deepEqual(linesOf({ kind: "set-ai", name: "BARb1", ai: "BARb", profile: "easy" }), [
    { command: "SAYBATTLE", args: '!aiProfile BARb1 {"profile":"easy"}', quiet: true },
  ]);
  const { team, ally, side } = botLine(
    lineOf({ kind: "set-ai", name: "BARb1", faction: "Armada" }).args,
  );
  assert.deepEqual({ team, ally, side }, { team: 4, ally: 1, side: 0 });
  const legion: RoomRequest = { kind: "set-ai", name: "BARb1", faction: "Legion" };
  assert.throws(() => linesOf(legion), /faction/);
  assert.equal(botLine(linesOf(legion, roomSides(true))[0].args).side, 2);
  assert.throws(() => linesOf({ kind: "set-ai", name: "friend", profile: "easy" }), /no AI/);
});

test("an AI made another kind is removed and added again on its team, with its profile", () => {
  const [removed, added, profile] = linesOf({
    kind: "set-ai",
    name: "SimpleAI1",
    ai: "BARb",
    profile: "medium",
  });
  assert.deepEqual(removed, { command: "REMOVEBOT", args: "SimpleAI1" });
  const { name, team, ally, ai } = botLine(added.args);
  assert.deepEqual({ name, team, ally, ai }, { name: "BARb2", team: 1, ally: 1, ai: "BARb" });
  assert.equal(profile.args, '!aiProfile BARb2 {"profile":"medium"}');
});
