// One colour per ally team, if the viewer asks for it: each team takes the colour of the first
// team of its ally team (by id), Gaia keeping its own. The teams are otherwise as they were.

import type { TeamInfo } from "../reader/records.ts";

export function oneColourPerAllyTeam(teams: readonly TeamInfo[]): TeamInfo[] {
  const first = new Map<number, TeamInfo["colour"]>();
  for (const t of [...teams].sort((a, b) => a.id - b.id))
    if (!t.gaia && !first.has(t.allyTeam)) first.set(t.allyTeam, t.colour);
  return teams.map((t) => (t.gaia ? t : { ...t, colour: first.get(t.allyTeam) ?? t.colour }));
}
