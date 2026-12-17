import assert from "node:assert/strict";
import { test } from "node:test";
import {
  amount,
  buildQueue,
  doingText,
  fromMinimap,
  groupPanel,
  unitFacts,
  unitKind,
  unitPanel,
  withEnglishNames,
} from "./hud-model.mjs";

test("amounts are written short: 950, 1.2k, 12k, 1.3M", () => {
  assert.deepEqual(
    [amount(950), amount(1234), amount(12345), amount(1.3e6)],
    ["950", "1.2k", "12k", "1.3M"],
  );
});

const DEFS = [{}, { name: "armpw" }, { name: "armlab" }];
const details = (commands, more = {}) => ({
  found: true,
  unitId: 7,
  humanName: "Bot Lab",
  tooltip: "Produces bots",
  buildPic: "unitpics/armlab.dds",
  health: 1500.4,
  maxHealth: 2000,
  experience: 0,
  factory: true,
  buildeeId: null,
  commands,
  metalMake: 0,
  metalUse: 1,
  energyMake: 0,
  energyUse: 2,
  ...more,
});

test("a factory's queue groups consecutive builds of one definition", () => {
  const queue = buildQueue(
    details([{ id: -1 }, { id: -1 }, { id: -2 }, { id: 10 }, { id: -1 }]),
    DEFS,
  );
  assert.deepEqual(
    queue.map((r) => [r.name, r.count]),
    [
      ["armpw", 2],
      ["armlab", 1],
      ["armpw", 1],
    ],
  );
});

test("what a unit is doing comes from its first command", () => {
  assert.equal(doingText(details([{ id: 10 }]), DEFS), "Moving");
  assert.equal(doingText(details([{ id: -1 }]), DEFS), "Building armpw");
  assert.equal(doingText(details([]), DEFS), "Idle");
  assert.equal(doingText(details([], { buildeeId: 4 }), DEFS), "Building");
});

test("one unit's panel takes names and numbers from its details, if they are for it", () => {
  const unit = { id: 7, def: 2, team: 0, health: 0.75, built: 1 };
  const panel = unitPanel(unit, DEFS, details([{ id: -1 }]));
  assert.deepEqual(
    [panel.name, panel.health, panel.maxHealth, panel.picture],
    ["Bot Lab", 1500, 2000, "unitpics/armlab.dds"],
  );
  assert.deepEqual(panel.queue, [
    { def: 1, name: "armpw", picture: "unitpics/armpw.dds", count: 1 },
  ]);
  const other = unitPanel({ ...unit, id: 8 }, DEFS, details([]));
  assert.deepEqual([other.name, other.health, other.healthFraction], ["armlab", null, 0.75]);
  assert.equal(other.picture, "unitpics/armlab.dds"); // BAR's convention without details
});

test("a unit's description is BAR's English one, never its internal name", () => {
  const defs = [{}, { name: "armcom", internal: "armcom", description: "" }];
  const unit = { id: 7, def: 1, team: 0, health: 1, built: 1 };
  assert.equal(unitPanel(unit, defs, details([], { tooltip: "armcom" })).description, "");
  const english = [{}, { ...defs[1], description: "Commander" }];
  assert.equal(
    unitPanel(unit, english, details([], { tooltip: "armcom" })).description,
    "Commander",
  );
});

test("the facts table has tech level, kind, experience, orders and resources", () => {
  const defs = [{}, { name: "armlab", techLevel: 1, building: true }];
  const unit = { id: 7, def: 1, team: 0, health: 1, built: 1 };
  const facts = unitFacts(unitPanel(unit, defs, details([{ id: -1 }], { commandCount: 3 })));
  assert.deepEqual(facts, [
    ["Tech", "T1"],
    ["Kind", "Building"],
    ["Experience", "0.00"],
    ["Orders", "3"],
    ["Metal", "−1.0"],
    ["Energy", "−2.0"],
  ]);
  assert.deepEqual(unitFacts(unitPanel(unit, [{}], null)), []); // an unknown definition, no details
});

test("a definition's kind comes from its flags, the commander first", () => {
  assert.deepEqual(
    [{ commander: true, canFly: true }, { canFly: true }, { building: true }, {}].map(unitKind),
    ["Commander", "Aircraft", "Building", "Mobile unit"],
  );
});

test("a unit under construction shows its progress", () => {
  const panel = unitPanel({ id: 7, def: 1, team: 0, health: 0.2, built: 0.4 }, DEFS, null);
  assert.equal(panel.buildProgress, 0.4);
});

test("a group names the ally teams of its units, each once and in order", () => {
  const allyTeamOf = (team) => ({ 0: 1, 1: 0, 2: 1 })[team];
  const units = (...teams) => teams.map((team, id) => ({ id, def: 1, team, health: 1 }));
  assert.equal(groupPanel(units(0, 2), DEFS, allyTeamOf).teams, "Team 2");
  assert.equal(groupPanel(units(0, 1, 2), DEFS, allyTeamOf).teams, "Team 1, Team 2");
  assert.equal(groupPanel(units(0, 7), DEFS, allyTeamOf).teams, "Team 2"); // 7: not known
  assert.equal(groupPanel(units(0), DEFS).teams, "");
});

test("a group of several teams has a heading and its own rows for each, unknown teams last", () => {
  const allyTeamOf = (team) => ({ 0: 1, 1: 0 })[team];
  const unit = (id, def, team) => ({ id, def, team, health: 1 });
  const group = groupPanel(
    [unit(1, 1, 0), unit(2, 1, 1), unit(3, 1, 1), unit(4, 2, 1), unit(5, 1, 9)],
    DEFS,
    allyTeamOf,
  );
  assert.deepEqual(
    group.items.map((i) => (i.header ? `# ${i.name} ${i.count}` : `${i.name} ${i.ids}`)),
    ["# Team 1 3", "armpw 2,3", "armlab 4", "# Team 2 1", "armpw 1", "# Other 1", "armpw 5"],
  );
});

test("a group of one team has no heading", () => {
  const group = groupPanel([{ id: 1, def: 1, team: 0, health: 1 }], DEFS, () => 0);
  assert.deepEqual(
    group.items.map((i) => i.header ?? false),
    [false],
  );
});

test("several units are counted by definition, most first, with their mean health", () => {
  const group = groupPanel(
    [
      { id: 4, def: 1, health: 1 },
      { id: 5, def: 2, health: 0.5 },
      { id: 6, def: 1, health: 0.5 },
    ],
    DEFS,
  );
  assert.equal(group.count, 3);
  assert.deepEqual(
    group.items.map((r) => [r.name, r.count, r.health, r.ids, r.picture]),
    [
      ["armpw", 2, 0.75, [4, 6], "unitpics/armpw.dds"],
      ["armlab", 1, 0.5, [5], "unitpics/armlab.dds"],
    ],
  );
});

test("minimap pixels map onto world places, clamped to the map", () => {
  const map = { width: 8192, height: 4096 };
  assert.deepEqual(fromMinimap(128, 32, map, 256, 128), [4096, 1024]);
  assert.deepEqual(fromMinimap(-5, 500, map, 256, 128), [0, 4096]);
});

test("definitions take BAR's English names and descriptions where the language file has them", () => {
  const language = {
    units: { names: { armlab: "Bot Lab" }, descriptions: { armlab: "Produces Tech 1 Bots" } },
  };
  const defs = withEnglishNames([{}, { name: "armpw" }, { name: "armlab" }], language);
  assert.deepEqual(
    defs.map((d) => [d.name, d.description]),
    [
      [undefined, ""],
      ["armpw", ""],
      ["Bot Lab", "Produces Tech 1 Bots"],
    ],
  );
  const panel = unitPanel({ id: 7, def: 2, team: 0, health: 1, built: 1 }, defs, null);
  assert.deepEqual([panel.name, panel.description], ["Bot Lab", "Produces Tech 1 Bots"]);
});

test("metal and energy are listed only for a unit that makes or uses them", () => {
  const defs = [{}, { name: "armpw" }];
  const unit = { id: 7, def: 1, team: 0, health: 1, built: 1 };
  const facts = (more) => unitFacts(unitPanel(unit, defs, details([], more)));
  const labels = (more) => facts(more).map(([k]) => k);
  const none = { metalMake: 0, metalUse: 0, energyMake: 0, energyUse: 0.01 };
  assert.deepEqual(labels(none), ["Kind", "Experience"]);
  assert.deepEqual(
    facts({ ...none, metalMake: 2 }).find(([k]) => k === "Metal"),
    ["Metal", "+2.0"],
  );
});
