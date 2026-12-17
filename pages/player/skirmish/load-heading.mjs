// What the skirmish's loading screen says it is loading: the map (or the scenario), and who
// plays on which side.

import { allyNumbers } from "../spectate/link-room.mjs";
import { mapLabel } from "./maps.mjs";
import { allyTeamsOf, factionsOf, teamNames } from "./team-names.mjs";

const labelOf = (name) => mapLabel(name, name.replaceAll("_", " "));

// The subtitle is the two factions of a 1v1, else the teams' sizes.
export function headingOfPlayers(map, players) {
  const duel = players.length === 2 && players[0].allyTeam !== players[1].allyTeam;
  const sizes = [];
  for (const { allyTeam } of players) sizes[allyTeam] = (sizes[allyTeam] ?? 0) + 1;
  const line = ({ name, faction, allyTeam }) =>
    duel ? `${name}: ${faction}` : `${name}: ${faction} (team ${allyTeam + 1})`;
  return {
    title: labelOf(map),
    subtitle: duel ? `${players[0].faction} against ${players[1].faction}` : sizes.join("v"),
    lines: players.map(line),
  };
}

export function headingOfSetup(setup) {
  const scenario = setup.scenario?.data?.title;
  if (scenario)
    return {
      title: scenario,
      subtitle: labelOf(setup.map.name),
      lines: [`You play ${setup.faction}`],
    };
  const factions = factionsOf(setup);
  const allies = allyTeamsOf(setup);
  const players = teamNames(setup).map((name, team) => ({
    name,
    faction: factions[team],
    allyTeam: allies[team],
  }));
  return headingOfPlayers(setup.map.name, players);
}

// Ally teams are numbered in order of appearance, the host's first, as the game's setup does.
export function headingOfRoom(room) {
  const numbers = allyNumbers(room.members);
  const players = room.members
    .filter((m) => m.kind === "player" || m.kind === "ai")
    .map((m) => ({ name: m.name, faction: m.faction, allyTeam: numbers.get(m.ally) }));
  return headingOfPlayers(room.map, players);
}
