const ELIMINATED = "ally-eliminated";

/** The side that is left when all others were eliminated, by stats.json. Null when it does not tell. */
export function winnerOf(stats) {
  const { teams = [], events = [] } = stats ?? {};
  const out = new Set(events.filter((e) => e.kind === ELIMINATED).map((e) => e.allyTeam));
  const left = new Set(teams.map((t) => t.allyTeam).filter((side) => !out.has(side)));
  return out.size > 0 && left.size === 1 ? [...left][0] : null;
}
