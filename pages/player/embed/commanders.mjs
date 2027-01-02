// How many commanders each side still has. The units alive are counted, not the players, as a
// commander can change hands or be resurrected. A decoy is not one, as in BAR's own count
// (game_com_counter.lua).

/** `players`: {team, allyTeam} of all who play. Gives [{side, commanders}], of every side. */
export function commandersBySide(players, { units, unitDefs }) {
  const sideOf = new Map(players.map(({ team, allyTeam }) => [team, allyTeam]));
  const counts = new Map(players.map(({ allyTeam }) => [allyTeam, 0]));
  for (let i = 0; i < units.count; i++) {
    const id = units.id(i);
    if (!unitDefs[units.def(id)]?.commander) continue;
    const side = sideOf.get(units.team(id));
    if (side !== undefined) counts.set(side, counts.get(side) + 1);
  }
  return [...counts].map(([side, commanders]) => ({ side, commanders }));
}
