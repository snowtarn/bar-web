import assert from "node:assert/strict";
import { test } from "node:test";
import { People } from "./people.ts";
import { battleStatus } from "./protocol.ts";
import {
  chatMessage,
  KEPT_LINES,
  MAX_MESSAGE,
  parseAiOptions,
  parseStartRect,
  Room,
} from "./room.ts";

const HOST = "Host[EU1][3]";
const line = (text: string) => {
  const space = text.indexOf(" ");
  return { command: text.slice(0, space), args: text.slice(space + 1) };
};

function roomWith(...lines: string[]): Room {
  const people = new People();
  const room = new Room(7, HOST, people, "me");
  for (const text of lines) {
    people.apply(line(text));
    room.apply(line(text));
  }
  return room;
}

// The members as {name, kind, team, ally, ready}, leaving out what the lobby says of the users.
const brief = (room: Room, users: string[]) =>
  room.members(users).map(({ name, kind, team, ally, ready }) => {
    return {
      name,
      kind,
      ...(team === undefined ? {} : { team, ally }),
      ...(ready === undefined ? {} : { ready }),
    };
  });

const player = (team: number, ready = false) =>
  battleStatus({ ready, team, ally: team, player: true });
const spectator = battleStatus({ ready: false, team: 0, ally: 0, player: false });

test("members: the host, users by their battle status, AIs", () => {
  const room = roomWith(
    `CLIENTBATTLESTATUS me ${player(1, true)} 0`,
    `CLIENTBATTLESTATUS watcher ${spectator} 0`,
    `ADDBOT 7 SimpleAI(1) me ${player(0)} 255 SimpleAI`,
    `ADDBOT 8 OtherRoomsAI me ${player(0)} 255 SimpleAI`,
  );
  assert.deepEqual(brief(room, [HOST, "listed"]), [
    { name: HOST, kind: "host" },
    { name: "listed", kind: "spectator" },
    { name: "me", kind: "player", team: 1, ally: 1, ready: true },
    { name: "watcher", kind: "spectator" },
    { name: "SimpleAI(1)", kind: "ai", team: 0, ally: 0 },
  ]);
});

test("members: players and AIs by their side's faction", () => {
  const cortex = Number(player(1)) | (1 << 24);
  const room = roomWith(
    `CLIENTBATTLESTATUS me ${cortex} 0`,
    `ADDBOT 7 SimpleAI(1) me ${player(0)} 255 SimpleAI`,
  );
  const factions = room.members([HOST]).map((m) => [m.name, m.faction]);
  assert.deepEqual(factions, [
    [HOST, undefined],
    ["me", "Cortex"],
    ["SimpleAI(1)", "Armada"],
  ]);
});

test("members: who leaves and AIs removed are gone", () => {
  const room = roomWith(
    `CLIENTBATTLESTATUS bob ${player(1)} 0`,
    "LEFTBATTLE 7 bob",
    `ADDBOT 7 SimpleAI(1) me ${player(0)} 255 SimpleAI`,
    "REMOVEBOT 7 SimpleAI(1)",
  );
  assert.deepEqual(brief(room, []), [{ name: HOST, kind: "host" }]);
});

test("members: an AI moved by UPDATEBOT (no owner in the line) is on its new team", () => {
  const room = roomWith(
    `ADDBOT 7 SimpleAI1 me ${player(1)} 255 SimpleAI`,
    `UPDATEBOT 7 SimpleAI1 ${player(2)} 3166463`,
  );
  assert.deepEqual(brief(room, []).at(-1), { name: "SimpleAI1", kind: "ai", team: 2, ally: 2 });
});

// The room's AIs as {name, ai, profile}.
const aisOf = (room: Room) =>
  room
    .members([])
    .filter((m) => m.kind === "ai")
    .map(({ name, ai, profile }) => ({ name, ai, profile }));

test("members: an AI's kind from its ADDBOT, kept when it moves, without BAR's version", () => {
  const room = roomWith(
    `ADDBOT 7 BARb1 me ${player(1)} 255 BARb|stable`,
    `UPDATEBOT 7 BARb1 ${player(2)} 3166463`,
  );
  assert.deepEqual(aisOf(room), [{ name: "BARb1", ai: "BARb", profile: undefined }]);
});

test("members: an AI's profile as the host's answer to !aiProfile says, not shown in the chat", () => {
  const room = roomWith(
    `ADDBOT 7 BARb1 me ${player(1)} 255 BARb`,
    `ADDBOT 7 BARb2 me ${player(2)} 255 BARb`,
    `SAIDBATTLE ${HOST} * AI BARb1 options are set to {'profile': 'hard_aggressive'}`,
    `SAIDBATTLE alice * AI BARb2 options are set to {'profile': 'easy'}`,
  );
  assert.deepEqual(aisOf(room), [
    { name: "BARb1", ai: "BARb", profile: "hard_aggressive" },
    { name: "BARb2", ai: "BARb", profile: undefined },
  ]);
  assert.deepEqual(
    room.linesSince(0).map((l) => l.user),
    ["alice"],
  );
});

test("members: an AI removed and added again has no profile", () => {
  const room = roomWith(
    `ADDBOT 7 BARb1 me ${player(1)} 255 BARb`,
    `SAIDBATTLE ${HOST} * AI BARb1 options are set to {'profile': 'hard'}`,
    "REMOVEBOT 7 BARb1",
    `ADDBOT 7 BARb1 me ${player(1)} 255 BARb`,
  );
  assert.deepEqual(aisOf(room), [{ name: "BARb1", ai: "BARb", profile: undefined }]);
});

test("the host's answer to !aiProfile: the bot and its profile, if it has one", () => {
  assert.deepEqual(parseAiOptions("* AI BARb1 options are set to {'profile': 'easy'}"), {
    name: "BARb1",
    profile: "easy",
  });
  assert.deepEqual(parseAiOptions("* AI BARb1 options are set to {'x': 'y'}"), { name: "BARb1" });
  assert.equal(parseAiOptions("Unable to parse profile info json dict: x"), undefined);
});

test("chat: our own lines said quietly are marked quiet, once each", () => {
  const room = roomWith();
  room.quietly("!boss me");
  for (const text of [
    "SAIDBATTLE me !boss me",
    "SAIDBATTLE alice !boss me",
    "SAIDBATTLE me !boss me",
  ])
    room.apply(line(text));
  assert.deepEqual(
    room.linesSince(0).map(({ user, quiet }) => [user, quiet ?? false]),
    [
      ["me", true],
      ["alice", false],
      ["me", false],
    ],
  );
});

test("chat: numbered lines, the host's marked, actions kept apart", () => {
  const room = roomWith(
    `SAIDBATTLEEX ${HOST} * Hi me! Current battle type is team.`,
    "SAIDBATTLE alice gl  hf",
    "SAIDBATTLEEX alice waves",
  );
  assert.deepEqual(room.linesSince(0), [
    { n: 1, user: HOST, text: "* Hi me! Current battle type is team.", ex: true, host: true },
    { n: 2, user: "alice", text: "gl  hf", ex: false, host: false },
    { n: 3, user: "alice", text: "waves", ex: true, host: false },
  ]);
  assert.deepEqual(
    room.linesSince(2).map((l) => l.n),
    [3],
  );
  assert.equal(room.said(), 3);
});

test("chat leaves out the autohost's BarManager state lines", () => {
  const room = roomWith(
    `SAIDBATTLEEX ${HOST} * BarManager|{"BattleStateChanged": {"locked": "unlocked"}}`,
    `SAIDBATTLEEX ${HOST} * Hi me!`,
  );
  assert.deepEqual(
    room.linesSince(0).map((l) => l.text),
    ["* Hi me!"],
  );
});

test("chat keeps the last lines only", () => {
  const room = roomWith(...Array.from({ length: KEPT_LINES + 5 }, (_, i) => `SAIDBATTLE a ${i}`));
  const lines = room.linesSince(0);
  assert.equal(lines.length, KEPT_LINES);
  assert.equal(lines[0].n, 6);
});

test("a message is one trimmed line, capped, never empty", () => {
  assert.equal(chatMessage("  hi\nthere\t "), "hi there");
  assert.equal(chatMessage("x".repeat(MAX_MESSAGE + 10)).length, MAX_MESSAGE);
  assert.throws(() => chatMessage(" \n "), /nothing to say/);
});

test("members carry what the lobby says of them: country, rank, skill, state", () => {
  const room = roomWith(
    "ADDUSER bob SE 1234 5",
    "CLIENTSTATUS bob 14", // away, rank 3 (bits 2-4 = 3)
    "SETSCRIPTTAGS game/players/bob/skill=24.5\tgame/players/bob/skilluncertainty=2",
    `CLIENTBATTLESTATUS bob ${player(0)} 0`,
  );
  const bob = room.members([]).find((m) => m.name === "bob");
  assert.deepEqual(bob?.country, "SE");
  assert.deepEqual(
    [bob?.rank, bob?.away, bob?.skill],
    [4, true, { value: 24.5, origin: "rating" }],
  );
});

test("a boss named by the autohost is marked", () => {
  const room = roomWith(
    `CLIENTBATTLESTATUS bob ${player(0)} 0`,
    `SAIDBATTLEEX ${HOST} * BarManager|{"BattleStateChanged": {"boss": "bob,x", "nbTeams": 2, "locked": "locked"}}`,
  );
  assert.equal(room.members([]).find((m) => m.name === "bob")?.boss, true);
  assert.deepEqual(room.settings(), { boss: "bob,x", nbTeams: "2", locked: "locked" });
});

test("settings come only from the autohost", () => {
  const room = roomWith(
    `SAIDBATTLEEX alice * BarManager|{"BattleStateChanged": {"locked": "locked"}}`,
  );
  assert.deepEqual(room.settings(), {});
});

test("start boxes come and go with ADDSTARTRECT and REMOVESTARTRECT", () => {
  const room = roomWith("ADDSTARTRECT 1 160 0 200 200", "ADDSTARTRECT 0 0 0 40 200");
  assert.deepEqual(
    room.startRects().map((r) => r.ally),
    [0, 1],
  );
  room.apply(line("REMOVESTARTRECT 0"));
  assert.deepEqual(room.startRects(), [{ ally: 1, left: 160, top: 0, right: 200, bottom: 200 }]);
  assert.equal(parseStartRect("1 nope"), undefined);
});

test("the free team is the lowest number no one has", () => {
  const room = roomWith(
    `CLIENTBATTLESTATUS a ${player(0)} 0`,
    `CLIENTBATTLESTATUS b ${player(2)} 0`,
    `ADDBOT 7 AI(1) a ${player(1)} 255 SimpleAI`,
  );
  assert.equal(room.freeTeam(), 3);
});

test("a vote the autohost calls runs until it ends; our own vote is marked", () => {
  const room = roomWith(
    `SAIDBATTLEEX ${HOST} * alice called a vote for command "forcestart" [!vote y, !vote n, !vote b]`,
    "SAIDBATTLE me !vote n",
    `SAIDBATTLEEX ${HOST} * Vote in progress: "forcestart" [y:2/4, n:1/2] (40s remaining)`,
  );
  assert.deepEqual(
    [room.vote()?.command, room.vote()?.yes, room.vote()?.no, room.vote()?.mine],
    ["forcestart", 2, 1, "no"],
  );
  room.apply(line(`SAIDBATTLEEX ${HOST} * Vote for command "forcestart" passed.`));
  assert.equal(room.vote(), undefined);
  assert.equal(room.lastVote()?.result, "passed");
});

test("players' lines saying vote words do not move the vote", () => {
  const room = roomWith(`SAIDBATTLEEX bob * Vote in progress: "x" [y:1/2, n:0/1] (9s remaining)`);
  assert.equal(room.vote(), undefined);
});

const legionTag = (value: string) =>
  `SETSCRIPTTAGS game/startpostype=2\tgame/modoptions/experimentallegionfaction=${value}`;

test("Legion is a faction of the room only while its game option is on", () => {
  assert.deepEqual(roomWith().sides(), ["Armada", "Cortex"]);
  assert.deepEqual(roomWith(legionTag("1")).sides(), ["Armada", "Cortex", "Legion"]);
  assert.deepEqual(roomWith(legionTag("1"), legionTag("0")).sides(), ["Armada", "Cortex"]);
});

test("removing the Legion option's tag turns it off", () => {
  const removed = "REMOVESCRIPTTAGS game/modoptions/experimentallegionfaction";
  assert.deepEqual(roomWith(legionTag("1"), removed).sides(), ["Armada", "Cortex"]);
});

test("other tags leave the factions as they are", () => {
  const skill = "SETSCRIPTTAGS game/players/bob/skill=24.5";
  assert.equal(roomWith(legionTag("1"), skill).sides().length, 3);
});
