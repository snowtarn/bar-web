import assert from "node:assert/strict";
import { test } from "node:test";
import { mapEntry } from "../replay/replay-content.mjs";
import { scenarioMap, scenarioOf } from "./scenario.mjs";
import { SCENARIO_FILE } from "./scenario-fixture.mjs";
import {
  battleOutlines,
  checkedSetup,
  FIXED_SETUP,
  needsBarb,
  startOutlines,
  startScriptOf,
  WASM32_MAX_UNITS,
} from "./setup.mjs";

const withField = (fields) => ({ ...FIXED_SETUP, ...fields });
// An AI slot of the setup: SimpleAI on Cortex on the enemy ally team, with `fields` changed.
const ai = (fields) => ({ ai: "SimpleAI", faction: "Cortex", allyTeam: 1, ...fields });

// The entries of the script's section `name` ("team1"), or its top level's (no name).
function entries(script, name) {
  const body = name ? script.split(`[${name}]`)[1].split("}")[0] : script;
  const indent = name ? "\t\t" : "\t";
  return [...body.matchAll(new RegExp(`^${indent}(\\w+=[^;]*);$`, "gm"))].map((m) => m[1]);
}

test("the fixed setup's script names its game and map and starts at once", () => {
  const top = entries(startScriptOf(FIXED_SETUP));
  for (const entry of [
    "gametype=Beyond All Reason test-32334-bd9d324",
    "mapname=Pinewood_Derby_V1",
    "GameStartDelay=0",
    "ishost=1",
    "numteams=2",
    "startpostype=2",
  ])
    assert.ok(top.includes(entry), entry);
});

test("the player plays team 0 with their faction, the AI team 1 with its own", () => {
  const script = startScriptOf(withField({ faction: "Cortex", ais: [ai({ faction: "Armada" })] }));
  assert.deepEqual(entries(script, "team0"), ["allyteam=0", "teamleader=0", "side=Cortex"]);
  assert.deepEqual(entries(script, "team1"), ["allyteam=1", "teamleader=0", "side=Armada"]);
  assert.deepEqual(entries(script, "player0"), ["team=0", "name=Player", "spectator=0"]);
  assert.deepEqual(entries(script, "ai0"), [
    "team=1",
    "host=0",
    "shortname=SimpleAI",
    "name=SimpleAI 1",
  ]);
});

test("the start delay is the script's countdown", () => {
  assert.ok(entries(startScriptOf(withField({ startDelay: 4 }))).includes("GameStartDelay=4"));
});

test("a setup the script cannot take is refused with each field named", () => {
  assert.throws(() => checkedSetup(withField({ faction: "Random" })), /faction: "Random"/);
  assert.throws(() => checkedSetup(withField({ ais: [ai({ ai: "KAIK" })] })), /AI: "KAIK"/);
  assert.throws(() => checkedSetup(withField({ startDelay: -1 })), /start delay/);
  assert.throws(() => checkedSetup(withField({ playerName: "x;ishost=0" })), /player name/);
  assert.throws(() => checkedSetup(withField({ playerName: "Jo Bo" })), /player name has a space/);
  assert.throws(
    () => checkedSetup(withField({ map: { name: "M\n}", fileName: "m" } })),
    /map name/,
  );
});

test("the fixed setup's map is the content store's archive", () => {
  assert.equal(mapEntry(FIXED_SETUP).path, "maps/pinewood_derby_v1.sd7");
});

test("the script turns the draft spawn order off", () => {
  assert.ok(entries(startScriptOf(FIXED_SETUP), "modoptions").includes("draft_mode=disabled"));
});

test("a setup's unit limit is the script's maxunits; without one the script has none", () => {
  const limited = startScriptOf(withField({ maxUnits: WASM32_MAX_UNITS }));
  assert.ok(entries(limited, "modoptions").includes("maxunits=1000"));
  assert.equal(startScriptOf(FIXED_SETUP).includes("maxunits"), false);
});

test("a unit limit must be a whole number of at least 1", () => {
  for (const maxUnits of [0, 1.5, "1000"])
    assert.throws(() => checkedSetup(withField({ maxUnits })), /unit limit/);
});

const legionOption = (setup) =>
  entries(startScriptOf(setup), "modoptions").find((e) =>
    e.startsWith("experimentallegionfaction"),
  );

test("BAR's Legion modoption is on only for a game with Legion", () => {
  assert.equal(legionOption(FIXED_SETUP), "experimentallegionfaction=0");
  assert.equal(legionOption(withField({ faction: "Legion" })), "experimentallegionfaction=1");
  const against = withField({ ais: [ai({ faction: "Legion" })] });
  assert.equal(legionOption(against), "experimentallegionfaction=1");
});

test("a room's Legion modoption stays on whatever its players take", () => {
  assert.equal(legionOption(withField({ friends: [] })), "experimentallegionfaction=1");
});

test("Legion can be either side", () => {
  const script = startScriptOf(withField({ faction: "Legion", ais: [ai({ faction: "Legion" })] }));
  assert.ok(entries(script, "team0").includes("side=Legion"));
  assert.ok(entries(script, "team1").includes("side=Legion"));
});

const scenarioData = scenarioOf(SCENARIO_FILE);
const scenarioSetup = (fields) => ({
  ...FIXED_SETUP,
  map: scenarioMap(scenarioData),
  faction: "Cortex",
  scenario: { id: "demo", data: scenarioData },
  ...fields,
});

test("a scenario's setup starts the scenario's own script for the player's side", () => {
  const script = startScriptOf(scenarioSetup({ playerName: "Ann" }));
  for (const line of ["Side = Cortex;", "Name = Ann;;", "mapname = BarR 1.1;"])
    assert.ok(script.includes(line), line);
  assert.ok(script.includes(`gametype = ${FIXED_SETUP.game};`));
});

test("a scenario's setup with a unit limit has it in the scenario's modoptions", () => {
  const script = startScriptOf(scenarioSetup({ maxUnits: WASM32_MAX_UNITS }));
  assert.match(script, /\[modoptions\]\s*\{\s*maxunits = 1000;/);
});

test("a scenario's setup is refused a side the scenario does not allow", () => {
  assert.throws(
    () => checkedSetup(scenarioSetup({ faction: "Legion" })),
    /not a side of scenario demo/,
  );
});

test("a scenario's setup is checked for the values a script cannot take", () => {
  assert.throws(() => checkedSetup(scenarioSetup({ playerName: "a;b" })), /player name/);
});

const BARB = ai({ ai: "BARb", profile: "hard", jobThreads: 2 });

test("BARb plays its version with its profile and job threads as AI options", () => {
  const script = startScriptOf(withField({ ais: [BARB] }));
  assert.deepEqual(entries(script, "ai0"), [
    "team=1",
    "host=0",
    "shortname=BARb",
    "name=BARb 1",
    "version=stable",
  ]);
  assert.match(
    script,
    /\[options\]\n\t\t\{\n\t\t\tprofile=hard;\n\t\t\tjob_threads=2;\n\t\t\}\n\t\}/,
  );
});

test("a Lua AI has no AI options", () => {
  assert.doesNotMatch(startScriptOf(FIXED_SETUP), /\[options\]/);
});

test("with an AI for the player, it plays team 0 and the player watches", () => {
  const script = startScriptOf(
    withField({ ais: [BARB], playerAi: { ai: "BARb", profile: "easy" } }),
  );
  assert.ok(entries(script, "player0").includes("spectator=1"));
  assert.deepEqual(entries(script, "ai1").slice(0, 4), [
    "team=0",
    "host=0",
    "shortname=BARb",
    "name=BARb for Player",
  ]);
});

test("BARb's options are checked", () => {
  assert.throws(
    () => checkedSetup(withField({ ais: [{ ...BARB, profile: "dev" }] })),
    /profile: "dev"/,
  );
  assert.throws(
    () => checkedSetup(withField({ ais: [{ ...BARB, jobThreads: 9 }] })),
    /job threads: 9/,
  );
  assert.throws(
    () => checkedSetup(withField({ playerAi: { ai: "NullAI" } })),
    /player's AI: "NullAI"/,
  );
});

test("a setup needs the BARb engine when BARb plays either side", () => {
  assert.equal(needsBarb(FIXED_SETUP), false);
  assert.equal(needsBarb(withField({ ais: [BARB] })), true);
  assert.equal(needsBarb(withField({ playerAi: { ai: "BARb" } })), true);
});

test("a map with boxes gives each ally team its start box, as fractions of the map", () => {
  const script = startScriptOf(FIXED_SETUP);
  assert.deepEqual(entries(script, "allyteam0"), [
    "numallies=0",
    "startrectleft=0",
    "startrecttop=0",
    "startrectright=0.2",
    "startrectbottom=1",
  ]);
  assert.ok(entries(script, "allyteam1").includes("startrectleft=0.8"));
});

test("the boxes are also a modoption of the game's own format", () => {
  const [option] = entries(startScriptOf(FIXED_SETUP), "modoptions").filter((e) =>
    e.startsWith("mapmetadata_startboxes_set="),
  );
  const set = JSON.parse(atob(option?.split("=")[1] ?? ""));
  assert.deepEqual(set["2"].startboxes[1].poly, [
    { x: 160, y: 0 },
    { x: 200, y: 200 },
  ]);
});

test("a map without boxes starts in the whole map", () => {
  const script = startScriptOf(withField({ map: { name: "Other_Map", fileName: "other_map" } }));
  assert.deepEqual(entries(script, "allyteam0"), ["numallies=0"]);
  assert.ok(!script.includes("mapmetadata_startboxes_set"));
});

const withAis = (...ais) => withField({ ais });
const team = (allyTeam, fields) => ai({ allyTeam, ...fields });

test("a 2v2 puts an AI ally on the player's ally team and two AIs on the other", () => {
  const script = startScriptOf(withAis(team(0), team(1), team(1)));
  assert.deepEqual(
    [0, 1, 2, 3].map((n) => entries(script, `team${n}`)[0]),
    ["allyteam=0", "allyteam=0", "allyteam=1", "allyteam=1"],
  );
  assert.ok(entries(script).includes("numteams=4") && entries(script).includes("numallyteams=2"));
  assert.deepEqual(
    [0, 1, 2].map((n) => entries(script, `ai${n}`)[0]),
    ["team=1", "team=2", "team=3"],
  );
});

test("two teams of two have the arrangement's room for two in a box", () => {
  const script = startScriptOf(withAis(team(0), team(1), team(1)));
  const [option] = entries(script, "modoptions").filter((e) => e.startsWith("mapmetadata_"));
  assert.equal(JSON.parse(atob(option.split("=")[1]))["2"].maxPlayersPerStartbox, 2);
});

test("a free-for-all gets a box for each of its ally teams on a map that has four", () => {
  const map = { name: "Comet Catcher Remake 1.8", fileName: "comet_catcher_remake_1.8" };
  const script = startScriptOf(withField({ map, ais: [team(1), team(2), team(3)] }));
  assert.ok(entries(script).includes("numallyteams=4"));
  for (const n of [0, 1, 2, 3]) assert.ok(entries(script, `allyteam${n}`).length > 1, `box ${n}`);
  assert.deepEqual(entries(script, "team3"), ["allyteam=3", "teamleader=0", "side=Cortex"]);
});

test("uneven teams are allowed, but not more teams than the map has start boxes for", () => {
  assert.doesNotThrow(() => checkedSetup(withAis(team(0), team(0), team(1))));
  assert.throws(
    () => checkedSetup(withAis(team(1), team(2))),
    /has no start boxes for 3 ally teams/,
  );
});

test("ally teams must be numbered from 0 without gaps, and each AI needs a faction", () => {
  const map = { name: "Other_Map", fileName: "other_map" };
  assert.throws(() => checkedSetup(withField({ map, ais: [team(2)] })), /without gaps/);
  assert.throws(() => checkedSetup(withAis(team(1, { faction: "Sith" }))), /AI 1's faction/);
  assert.throws(() => checkedSetup(withField({ ais: [] })), /no AI/);
});

test("a setup needs BARb when any of its AIs is BARb", () => {
  assert.equal(needsBarb(withAis(team(1), BARB)), true);
});

test("a scenario needs BARb when its start script names it as an AI", () => {
  const scenario = (startscript) => ({ scenario: { id: "x", data: { startscript } } });
  assert.equal(needsBarb(scenario("[ai0] { ShortName = BARb; Team = 1; }")), true);
  assert.equal(needsBarb(scenario("[ai0] { ShortName = SimpleAI; }")), false);
  assert.equal(needsBarb(scenario("[ai0] { ShortName = BARbarian; }")), false);
});

const ISTHMUS = { name: "Supreme Isthmus v2.1", fileName: "supreme_isthmus_v2.1" };
const enemies = (n) =>
  Array.from({ length: n }, () => ({ ai: "SimpleAI", faction: "Cortex", allyTeam: 1 }));

test("a polygon map's start rectangles may overlap; the game gets the polygons", () => {
  const script = startScriptOf(withField({ map: ISTHMUS, ais: enemies(1) }));
  assert.match(script, /mapmetadata_startboxes_set=/);
  const outlines = startOutlines(withField({ map: ISTHMUS, ais: enemies(1) }));
  assert.equal(outlines.length, 2);
  assert.ok(outlines[0].length > 4);
  assert.ok(outlines.flat().every(([x, z]) => x >= 0 && x <= 1 && z >= 0 && z <= 1));
});

test("a rectangle map's outlines are its rectangles; a scenario has none", () => {
  assert.equal(startOutlines(FIXED_SETUP)[0].length, 4);
  assert.equal(startOutlines(withField({ scenario: { id: "001", data: {} } })), null);
});

test("a friend's game has the host's outlines, by its battle's map and ally teams", () => {
  const host = startOutlines(withField({ map: ISTHMUS, ais: enemies(1) }));
  const name = withField({ map: ISTHMUS }).map.name;
  assert.deepEqual(battleOutlines({ map: name, allyTeams: 2 }), host);
  assert.equal(battleOutlines({ map: name }), null);
  assert.equal(battleOutlines(undefined), null);
});

// A friend of a room by link.
const friend = (fields = {}) => ({
  name: "amy",
  password: "secret1",
  faction: "Legion",
  allyTeam: 1,
  ...fields,
});

test("a friend plays the team after the AIs' as a player of its own, with its password", () => {
  const script = startScriptOf(withField({ ais: [ai()], friends: [friend()] }));
  assert.deepEqual(entries(script, "player1"), [
    "team=2",
    "name=amy",
    "password=secret1",
    "spectator=0",
  ]);
  assert.deepEqual(entries(script, "team2"), ["allyteam=1", "teamleader=1", "side=Legion"]);
  assert.deepEqual(entries(script, "team1").slice(0, 2), ["allyteam=1", "teamleader=0"]);
  const top = entries(script);
  assert.ok(top.includes("numplayers=2") && top.includes("numteams=3"));
});

test("friends alone make a game; their names, passwords and teams are checked", () => {
  const script = startScriptOf(withField({ ais: [], friends: [friend()] }));
  assert.ok(entries(script).includes("numteams=2"));
  assert.throws(() => checkedSetup(withField({ ais: [], friends: [] })), /no AI to play/);
  const bad = [
    friend({ name: "Player" }),
    friend({ name: "b;x", password: "" }),
    friend({ name: "Jo Bo" }),
  ];
  assert.throws(
    () => checkedSetup(withField({ friends: bad })),
    /friend 1's name is taken.*friend 2's name.*friend 2's password.*friend 3's name has a space/,
  );
  assert.throws(() => checkedSetup(withField({ friends: [friend({ allyTeam: 9 })] })), /ally team/);
});
