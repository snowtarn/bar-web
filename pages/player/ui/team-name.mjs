// "Team N" counted from 1: the render interface's ally teams count from 0.
export function allyTeamName(allyTeam) {
  return `Team ${allyTeam + 1}`;
}

// A side in the game with no name of its own (the engine's team, one per player or AI):
// "Player N", counted from 1, so it is never taken for an ally team.
export function unnamedTeamName(team) {
  return `Player ${team + 1}`;
}
