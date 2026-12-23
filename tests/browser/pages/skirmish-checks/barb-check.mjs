// The skirmish's opponent check (barbcheck=1): every opponent is BARb and gives orders. A side
// that still has only the commander it started with has built nothing: its BARb gave no orders.

// A minute of game time: how long an opponent gets to start building.
export const GIVE_UP_FRAMES = 1800;

const POLL_MS = 100;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const unitsOfTeam = (units, team) => units.ids().filter((id) => units.team(id) === team).length;

function problemOf({ ai }, team, units) {
  if (ai !== "BARb") return `team ${team} plays ${ai}, not BARb`;
  const count = unitsOfTeam(units, team);
  return count > 1 ? null : `BARb on team ${team} built nothing (${count} units)`;
}

// What is wrong with the opponents now. Their teams follow the player's team 0 (setup.mjs).
export function barbProblems(ais, units) {
  if (ais.length === 0) return ["the game has no opponent"];
  return ais.map((ai, i) => problemOf(ai, i + 1, units)).filter(Boolean);
}

// Plays at least `frames` frames, and on up to GIVE_UP_FRAMES while there is a problem.
// `units`: the page's view of the game's units.
export async function checkBarb({ ais, frames, units }) {
  const limit = Math.max(frames, GIVE_UP_FRAMES);
  while (units.frame < frames) await pause(POLL_MS);
  while (units.frame < limit && barbProblems(ais, units).length > 0) await pause(POLL_MS);
  const problems = barbProblems(ais, units);
  return { ok: problems.length === 0, problems, frame: units.frame };
}
