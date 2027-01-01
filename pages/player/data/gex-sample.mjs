// A made-up game in the shape of Gex's answer (gex-events.mjs), the same on every call: for the
// tests and for looking at the Events panel without a real one. Half the players are on each side
// of a map of SIZE by SIZE; every side loses units in fights that grow through the game.

const PER_SECOND = 30;
const SIZE = 8000;
const SAMPLE_FRAMES = 450;
const GAME_REMOVED = -21;

// [name, shown, metal, unit group, more]
const UNITS = [
  ["armcom", "Armada Commander", 2700, "builder", { isCommander: true }],
  ["armlab", "Bot Lab", 500, "builder", { isFactory: true }],
  ["armalab", "Advanced Bot Lab", 2600, "buildert2", { isFactory: true }],
  ["armshltx", "Experimental Gantry", 7900, "buildert3", { isFactory: true }],
  ["armpw", "Pawn", 54, "weapon"],
  ["armstump", "Stout", 260, "weapon"],
  ["armbull", "Bull", 1000, "weapon"],
  ["armbanth", "Titan", 13500, "weapon"],
  ["armfus", "Fusion Reactor", 3350, "energy"],
  ["armsilo", "Armageddon", 8100, "nuke"],
  ["armatlas", "Stork", 68, ""],
  ["armwin", "Wind Turbine", 40, "energy"],
];

const definitionId = (name) => UNITS.findIndex(([n]) => n === name) + 1;

const unitDefinitions = () =>
  UNITS.map(([definitionName, name, metalCost, unitGroup, more = {}], i) => ({
    definitionID: i + 1,
    definitionName,
    name,
    metalCost,
    unitGroup,
    isCommander: false,
    isFactory: false,
    ...more,
  }));

// Numbers from 0 to 1 that are the same on every run (mulberry32).
function randomNumbers(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

class MadeUpGame {
  constructor({ minutes, players }) {
    this.last = minutes * 60 * PER_SECOND;
    this.players = players;
    this.random = randomNumbers(7);
    this.nextUnit = 100;
    this.answer = {
      gameID: "0".repeat(32),
      unitDefinitions: unitDefinitions(),
      unitsCreated: [],
      unitsKilled: [],
      unitsGiven: [],
      unitsTaken: [],
      factoryUnitCreated: [],
      transportLoaded: [],
      transportUnloaded: [],
      teamDiedEvents: [],
      teamStats: [],
    };
  }

  at(share) {
    return Math.round(share * this.last);
  }

  near(x, spread = 600) {
    return Math.round(x + (this.random() - 0.5) * spread);
  }

  home(team) {
    const side = team < this.players / 2 ? 0.12 : 0.88;
    const row = (team % (this.players / 2)) + 0.5;
    return { x: SIZE * side, z: (SIZE * row) / (this.players / 2) };
  }

  build(team, name, frame, place = this.home(team)) {
    const unitID = this.nextUnit++;
    const [unitX, unitZ] = [this.near(place.x), this.near(place.z)];
    const definitionID = definitionId(name);
    const created = { unitID, teamID: team, definitionID, definitionName: name, unitX, unitZ };
    this.answer.unitsCreated.push({
      ...created,
      frame: Math.max(0, frame - 300),
      completed: frame,
    });
    return unitID;
  }

  make(team, name, factory, frame) {
    const unitID = this.build(team, name, frame);
    this.answer.factoryUnitCreated.push({
      frame,
      unitID,
      teamID: team,
      definitionID: definitionId(name),
      factoryDefinitionID: definitionId(factory),
    });
    return unitID;
  }

  kill(unitID, frame, place, by, weaponDefinitionID = 12) {
    const { teamID, definitionID } = this.answer.unitsCreated.find((u) => u.unitID === unitID);
    this.answer.unitsKilled.push({
      frame,
      unitID,
      teamID,
      definitionID,
      weaponDefinitionID,
      attackerTeam: by?.team ?? null,
      attackerDefinitionID: by ? definitionId(by.name) : null,
      killedX: this.near(place.x),
      killedZ: this.near(place.z),
    });
  }

  give(from, to, names, frame) {
    for (const name of names) {
      const unitID = this.build(from, name, frame - 300);
      const { x, z } = this.home(from);
      const gift = { frame, unitID, teamID: from, definitionID: definitionId(name) };
      this.answer.unitsGiven.push({ ...gift, newTeamID: to, unitX: x, unitZ: z });
      this.answer.unitsTaken.push({ ...gift, newTeamID: null, unitX: x, unitZ: z });
    }
  }

  fly(unitID, team, frame, seconds) {
    const transportUnitID = this.build(team, "armatlas", frame - 900);
    const { definitionID } = this.answer.unitsCreated.find((u) => u.unitID === unitID);
    const ride = { unitID, teamID: team, definitionID, transportUnitID, transportTeamID: 0 };
    const { x, z } = this.home(team);
    this.answer.transportLoaded.push({ ...ride, frame, unitX: x, unitZ: z });
    const drop = { frame: frame + seconds * PER_SECOND, unitX: SIZE / 2, unitZ: z };
    this.answer.transportUnloaded.push({ ...ride, ...drop });
  }

  other(team) {
    return (team + this.players / 2) % this.players;
  }

  // `units` small losses of everyone around one place, over twenty seconds.
  fight(frame, units, place) {
    for (let i = 0; i < units; i++) {
      const team = Math.floor(this.random() * this.players);
      const name = this.random() < 0.6 ? "armpw" : "armstump";
      const at = frame + Math.round((i * 20 * PER_SECOND) / units);
      const unit = this.make(team, name, "armlab", at - 600);
      this.kill(unit, at, place, { team: this.other(team), name: "armstump" });
    }
  }

  out(team, frame, commander) {
    this.kill(commander, frame, this.home(team), { team: this.other(team), name: "armbull" });
    this.answer.teamDiedEvents.push({ frame: frame + 60, teamID: team });
    const left = this.build(team, "armwin", frame - 3000);
    this.kill(left, frame + 60, this.home(team), null, GAME_REMOVED);
  }

  sampleStats(rates) {
    for (let frame = 0; frame <= this.last; frame += SAMPLE_FRAMES)
      for (const [teamID, rate] of rates.entries()) {
        const grown = (frame / SAMPLE_FRAMES) ** 1.5 * rate;
        const fought = frame > this.at(0.2) ? grown * 2 : 0;
        const unitsKilled = Math.round(fought / 200);
        const stats = { metalProduced: 1000 + 40 * grown, damageDealt: 30 * fought, unitsKilled };
        this.answer.teamStats.push({ frame, teamID, ...stats });
      }
  }
}

function buildUp(game, team) {
  const late = (team % 5) * 200;
  game.build(team, "armlab", 1100 + late);
  game.build(team, "armalab", game.at(0.3) + 3 * late);
  if (team % 3 === 0) game.build(team, "armfus", game.at(0.45) + late);
  for (let i = 0; i < 3; i++) game.make(team, "armbull", "armalab", game.at(0.5 + i * 0.1) + late);
}

/** Gex's answer for a game of `minutes` between `players` (an even number). */
export function gexSample({ minutes = 20, players = 2 } = {}) {
  const game = new MadeUpGame({ minutes, players });
  const teams = Array.from({ length: players }, (_, team) => team);
  const commanders = teams.map((team) => game.build(team, "armcom", 0));
  for (const team of teams) buildUp(game, team);
  const [first, last] = [0, players - 1];
  const mate = players > 2 ? 1 : last;
  for (let i = 1; i < 18; i++)
    game.fight(game.at(0.1 + i * 0.05), 4 + 3 * i, {
      x: SIZE * (0.35 + 0.3 * game.random()),
      z: SIZE * game.random(),
    });
  game.fly(commanders[first], first, game.at(0.25), 24);
  game.give(first, mate, ["armstump", "armstump", "armpw"], game.at(0.33));
  game.give(mate, first, ["armfus", "armbull", ...Array(8).fill("armstump")], game.at(0.62));
  game.build(last, "armsilo", game.at(0.7));
  game.build(first, "armshltx", game.at(0.66));
  const titan = game.make(first, "armbanth", "armshltx", game.at(0.8));
  game.kill(titan, game.at(0.92), game.home(last), { team: last, name: "armbull" });
  game.out(last, game.at(0.95), commanders[last]);
  game.sampleStats(teams.map(() => 0.6 + game.random()));
  return game.answer;
}
