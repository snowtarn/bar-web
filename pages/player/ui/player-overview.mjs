// Everybody who plays, with their resources, units and a followable camera, by side, and who
// watches: what the interface and its parts are told of them comes from here (embed/state.mjs).

import { unnamedTeamName } from "./team-name.mjs";

const NO_RESOURCE = { current: 0, storage: 0, income: 0, expense: 0 };

function cameraPlayerOf(team, cameras) {
  const camera = cameras?.players.find((p) => p.team === team) ?? null;
  return camera && (cameras.samples[camera.player]?.length ?? 0) > 0 ? camera.player : null;
}

function nameOf(team, players) {
  const own = players.filter((p) => p.team === team.id);
  return own.map((p) => p.name).join(", ") || team.name || unnamedTeamName(team.id);
}

function teamRow(team, players, state, statistic, cameras) {
  return {
    team: team.id,
    allyTeam: team.allyTeam,
    name: nameOf(team, players),
    ai: team.ai,
    rgb: team.colour,
    dead: state?.dead ?? false,
    metal: state?.metal ?? NO_RESOURCE,
    energy: state?.energy ?? NO_RESOURCE,
    units: state ? state.unitCount : null,
    killed: statistic ? statistic.unitsKilled : null,
    lost: statistic ? statistic.unitsDied : null,
    cameraPlayer: cameraPlayerOf(team.id, cameras),
  };
}

export function playerOverview({ teams, players, states, statistics, cameras }) {
  const present = (players ?? []).filter((p) => p.present !== false);
  const playing = present.filter((p) => !p.spectator);
  return {
    rows: teams
      .filter((team) => team.present && !team.gaia)
      .map((team) =>
        teamRow(team, playing, states?.teams[team.id], statistics?.teams[team.id], cameras),
      )
      .sort((a, b) => a.allyTeam - b.allyTeam),
    spectators: present.filter((p) => p.spectator).map((p) => p.name),
    frame: states?.frame ?? null, // the one the numbers are of
    wind: states?.windSpeed ?? null,
  };
}
