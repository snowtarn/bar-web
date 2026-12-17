import assert from "node:assert/strict";
import { test } from "node:test";
import {
  drawnFaction,
  engineAiOf,
  MAX_AIS,
  parseTeams,
  presetSlots,
  teamsFromAddress,
  teamsText,
  withScriptTeams,
} from "./teams.mjs";

const TEMPLATE = { ai: "barb-hard", faction: "cortex" };
const teamsOf = (slots) => slots.map((s) => s.team);

test("each preset has its team shape, each AI as the template has it", () => {
  assert.deepEqual(teamsOf(presetSlots("1v1", TEMPLATE)), [1]);
  assert.deepEqual(teamsOf(presetSlots("2v2", TEMPLATE)), [0, 1, 1]);
  assert.deepEqual(teamsOf(presetSlots("1v3", TEMPLATE)), [1, 1, 1]);
  assert.deepEqual(teamsOf(presetSlots("ffa", TEMPLATE)), [1, 2, 3]);
  assert.deepEqual(presetSlots("1v1", TEMPLATE)[0], { team: 1, ...TEMPLATE });
});

test("team numbers are made the script's, without gaps", () => {
  assert.deepEqual(
    teamsOf(withScriptTeams([{ team: 3 }, { team: 0 }, { team: 1 }, { team: 3 }])),
    [2, 0, 1, 2],
  );
});

test("a roster's text is read back", () => {
  const slots = [
    { team: 0, ai: "simpleai", faction: "armada" },
    { team: 1, ai: "barb-hard", faction: "random" },
  ];
  assert.equal(teamsText(slots), "0:simpleai:armada,1:barb-hard:random");
  assert.deepEqual(parseTeams(teamsText(slots)), slots);
});

test("a text that is not a roster is not read", () => {
  for (const text of [
    "",
    "1:simpleai",
    "1:kaik:cortex",
    "1:simpleai:sith",
    "9:simpleai:cortex",
    "x:simpleai:cortex",
    "1:simpleai:cortex:2",
    "1:simpleai:cortex,",
  ])
    assert.equal(parseTeams(text), null, text);
  assert.equal(parseTeams(Array(16).fill("1:simpleai:cortex").join(",")), null);
});

test("the address names a preset or a roster", () => {
  assert.equal(teamsFromAddress("2v2", TEMPLATE).length, 3);
  assert.equal(teamsFromAddress("1:simpleai:cortex", TEMPLATE).length, 1);
  assert.equal(teamsFromAddress("nonsense", TEMPLATE), null);
  assert.equal(teamsFromAddress(null, TEMPLATE), null);
});

test("the 8v8 preset has seven allies and eight enemies", () => {
  const slots = presetSlots("8v8", TEMPLATE);
  assert.deepEqual(teamsOf(slots), [...Array(7).fill(0), ...Array(8).fill(1)]);
  assert.equal(parseTeams(teamsText(slots))?.length, 15);
});

test("a roster takes up to 15 AIs (an 8v8 with the player) and no more", () => {
  const roster = (n) => Array(n).fill("1:simpleai:cortex").join(",");
  assert.equal(MAX_AIS, 15);
  assert.equal(parseTeams(roster(15))?.length, 15);
  assert.equal(parseTeams(roster(16)), null);
});

test("the address's 8v8 preset gives the preset's roster", () => {
  assert.deepEqual(teamsFromAddress("8v8", TEMPLATE), presetSlots("8v8", TEMPLATE));
});

test("an opponent's key gives the engine's AI, BARb with its profile and threads", () => {
  assert.deepEqual(engineAiOf("simpleai", 4), { ai: "SimpleAI" });
  assert.deepEqual(engineAiOf("barb-easy"), { ai: "BARb", profile: "easy" });
  assert.deepEqual(engineAiOf("barb-expert", 2), {
    ai: "BARb",
    profile: "hard_aggressive",
    jobThreads: 2,
  });
  assert.throws(() => engineAiOf("kaik"), /no AI kaik/);
});

test("a faction choice in either spelling is the game's, and random is drawn", () => {
  assert.equal(
    drawnFaction("cortex", () => 0),
    "Cortex",
  );
  assert.equal(
    drawnFaction("Legion", () => 0),
    "Legion",
  );
  assert.equal(
    drawnFaction("random", () => 0.99),
    "Legion",
  );
  assert.equal(
    drawnFaction("Random", () => 0),
    "Armada",
  );
});
