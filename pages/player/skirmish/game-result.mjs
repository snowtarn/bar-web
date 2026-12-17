// The end of a skirmish, from the render interface's team tables. Gaia never counts.

export function outcome(teams, states, playerTeam) {
  const player = teams[playerTeam];
  if (!player || !states) return null;
  const dead = new Set(states.teams.filter((s) => s.dead).map((s) => s.team));
  const playing = teams.filter((t) => t.present && !t.gaia);
  const allDead = (list) => list.length > 0 && list.every((t) => dead.has(t.id));
  if (allDead(playing.filter((t) => t.allyTeam === player.allyTeam))) return "lost";
  if (allDead(playing.filter((t) => t.allyTeam !== player.allyTeam))) return "won";
  return null;
}

export function standings(teams, states) {
  const dead = new Set((states?.teams ?? []).filter((s) => s.dead).map((s) => s.team));
  const byAlly = new Map();
  for (const t of teams.filter((x) => x.present && !x.gaia)) {
    byAlly.set(t.allyTeam, [...(byAlly.get(t.allyTeam) ?? []), t.id]);
  }
  return [...byAlly]
    .sort(([a], [b]) => a - b)
    .map(([allyTeam, ids]) => ({ allyTeam, teams: ids, out: ids.every((id) => dead.has(id)) }));
}
