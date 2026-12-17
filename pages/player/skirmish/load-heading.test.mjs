import assert from "node:assert/strict";
import { test } from "node:test";
import { headingOfRoom, headingOfSetup } from "./load-heading.mjs";
import { FIXED_SETUP } from "./setup.mjs";

test("a skirmish names the map and the two sides", () => {
  assert.deepEqual(headingOfSetup(FIXED_SETUP), {
    title: "Pinewood Derby",
    subtitle: "Armada against Cortex",
    lines: ["Player: Armada", "SimpleAI: Cortex"],
  });
});

test("an AI's difficulty is part of its name", () => {
  const ais = [{ ai: "BARb", profile: "hard_aggressive", faction: "Legion", allyTeam: 1 }];
  const { lines } = headingOfSetup({ ...FIXED_SETUP, ais });
  assert.equal(lines[1], "BARb, hard aggressive: Legion");
});

test("an AI that plays for the player is named in the player's place", () => {
  const { lines } = headingOfSetup({ ...FIXED_SETUP, playerAi: { ai: "SimpleAI" } });
  assert.equal(lines[0], "SimpleAI: Armada");
});

test("a map the page does not list is named by its own name", () => {
  const map = { name: "Some_Map_V2", fileName: "some_map_v2" };
  assert.equal(headingOfSetup({ ...FIXED_SETUP, map }).title, "Some Map V2");
});

test("a scenario is named by its title, with its map under it", () => {
  const scenario = { id: "1", data: { title: "DGunning" } };
  assert.deepEqual(headingOfSetup({ ...FIXED_SETUP, scenario }), {
    title: "DGunning",
    subtitle: "Pinewood Derby",
    lines: ["You play Armada"],
  });
});

const SLOT = { ai: "SimpleAI", faction: "Cortex" };
const TWO_V_TWO = {
  ...FIXED_SETUP,
  ais: [
    { ...SLOT, allyTeam: 0, faction: "Legion" },
    { ...SLOT, allyTeam: 1 },
    { ...SLOT, allyTeam: 1, ai: "BARb", profile: "hard" },
  ],
};

test("a team game is named by its shape, each player with its team", () => {
  assert.deepEqual(headingOfSetup(TWO_V_TWO), {
    title: "Pinewood Derby",
    subtitle: "2v2",
    lines: [
      "Player: Armada (team 1)",
      "SimpleAI 1: Legion (team 1)",
      "SimpleAI 2: Cortex (team 2)",
      "BARb, hard 3: Cortex (team 2)",
    ],
  });
});

test("a room's friends are named with their sides", () => {
  const friends = [{ name: "Amy", faction: "Legion", allyTeam: 1, password: "p" }];
  assert.deepEqual(headingOfSetup({ ...FIXED_SETUP, friends }), {
    title: "Pinewood Derby",
    subtitle: "1v2",
    lines: ["Player: Armada (team 1)", "SimpleAI: Cortex (team 2)", "Amy: Legion (team 2)"],
  });
  const duel = headingOfSetup({ ...FIXED_SETUP, ais: [], friends });
  assert.equal(duel.subtitle, "Armada against Legion");
});

test("a friend's loading screen names the room's map and players", () => {
  const room = {
    map: "Pinewood_Derby",
    members: [
      { kind: "player", name: "Host", faction: "Armada", ally: 0 },
      { kind: "watcher", name: "Bo", faction: "Armada", ally: 0 },
      { kind: "player", name: "Amy", faction: "Cortex", ally: 3 },
      { kind: "ai", name: "SimpleAI1", faction: "Legion", ally: 3 },
    ],
  };
  assert.deepEqual(headingOfRoom(room), {
    title: "Pinewood Derby",
    subtitle: "1v2",
    lines: ["Host: Armada (team 1)", "Amy: Cortex (team 2)", "SimpleAI1: Legion (team 2)"],
  });
});
