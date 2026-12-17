import assert from "node:assert/strict";
import { test } from "node:test";
import { NO_SCENARIO, setupOf } from "./choices.mjs";
import { startScriptOf } from "./setup.mjs";
import { choicesOfRoom, filled, roomOfChoices, SOLO_NAME, soloLobby } from "./solo-lobby.mjs";
import { parseTeams, teamsText } from "./teams.mjs";

const CHOICES = {
  faction: "armada",
  map: "altair-crossing",
  scenario: NO_SCENARIO,
  teams: [
    { team: 0, ai: "barb-hard", faction: "random" },
    { team: 1, ai: "simpleai", faction: "cortex" },
    { team: 1, ai: "barb-easy", faction: "legion" },
  ],
};
const aiRows = (state) =>
  state.members.filter((m) => m.kind === "ai").map((m) => [m.ally, m.opponent, m.faction]);

test("Play's choices become a room of one and come back the same", () => {
  const state = roomOfChoices(CHOICES);
  assert.equal(state.members[0].name, SOLO_NAME);
  assert.equal(state.members[0].faction, "Armada");
  assert.deepEqual(aiRows(state), [
    [0, "barb-hard", "Random"],
    [1, "simpleai", "Cortex"],
    [1, "barb-easy", "Legion"],
  ]);
  assert.deepEqual(choicesOfRoom(state), CHOICES);
});

test("our team is team 0 of the choices wherever we sit, the others numbered in order", () => {
  const lobby = soloLobby(roomOfChoices(CHOICES));
  lobby.setStatus({ player: true, ally: 3 });
  assert.deepEqual(
    choicesOfRoom(lobby.state()).teams.map((s) => s.team),
    [1, 2, 2],
  );
});

test("a preset keeps the room's AIs in order on the preset's teams", () => {
  const state = filled(roomOfChoices(CHOICES), "2v2");
  assert.deepEqual(aiRows(state), [
    [0, "barb-hard", "Random"],
    [1, "simpleai", "Cortex"],
    [1, "barb-easy", "Legion"],
  ]);
});

test("a preset with more AIs than the room had makes the rest like its first", () => {
  const one = { ...CHOICES, teams: [{ team: 1, ai: "barb-hard", faction: "legion" }] };
  const state = filled(roomOfChoices(one), "1v3");
  assert.deepEqual(aiRows(state), [
    [1, "barb-hard", "Legion"],
    [1, "barb-hard", "Legion"],
    [1, "barb-hard", "Legion"],
  ]);
});

test("teams that the map cannot take move the room to a map that does, and say so", () => {
  const lobby = soloLobby(roomOfChoices({ ...CHOICES, map: "hooked", teams: [] }));
  lobby.change({ kind: "add-ai", ai: "simpleai", ally: 1 });
  assert.equal(lobby.note(), "");
  lobby.fill("8v8");
  assert.match(lobby.note(), /^Map changed to .* for these teams$/);
  assert.notEqual(lobby.state().map.name, "Hooked 1.1.1");
  lobby.fill("1v1");
  assert.equal(lobby.note(), "Map back to Hooked");
  assert.equal(lobby.state().map.name, "Hooked 1.1.1");
});

test("the room view is ours and solo", () => {
  const room = soloLobby(roomOfChoices(CHOICES)).room();
  assert.deepEqual([room.owner, room.solo, room.me, room.link], [true, true, SOLO_NAME, undefined]);
  assert.ok(room.members.every((m) => !m.boss));
});

test("what Start plays from the room is a game the engine takes, and the address keeps it", () => {
  const lobby = soloLobby(roomOfChoices(CHOICES));
  lobby.fill("8v8");
  const choices = choicesOfRoom(lobby.state());
  const setup = setupOf(choices, () => 0);
  assert.doesNotThrow(() => startScriptOf(setup));
  assert.equal(setup.ais.length, 15);
  assert.ok(parseTeams(teamsText(choices.teams)));
});

test("our name in Play's room of one changes when the site takes it, and is told once taken", async () => {
  const told = [];
  const lobby = soloLobby(roomOfChoices(CHOICES, "Jo"), {
    checkName: async (name) => (name === "Bad" ? "This name is not allowed here." : null),
    onRename: (name) => told.push(name),
  });
  assert.equal(lobby.room().me, "Jo");
  assert.equal(lobby.room().renamable, true);
  await assert.rejects(lobby.rename("Bad"), /not allowed/);
  await lobby.rename("Amy");
  assert.equal(lobby.room().me, "Amy");
  assert.ok(lobby.room().members.some((m) => m.name === "Amy" && m.kind === "player"));
  assert.deepEqual(told, ["Amy"]);
});
