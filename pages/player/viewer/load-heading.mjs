// What the viewer's loading screen says it is loading: the replay's map and who played.

const MAX_PLAYERS_SHOWN = 8;

// One team's line: its players' names, the rest counted.
function teamLine(names) {
  const shown = names.slice(0, MAX_PLAYERS_SHOWN).join(", ");
  const more = names.length - MAX_PLAYERS_SHOWN;
  return more > 0 ? `${shown} and ${more} more` : shown;
}

// {title, subtitle, lines} for a replay's details (replay-link.mjs replayInfo, indexInfo):
// nothing known of it gives a plain heading.
export function headingOfReplay(info) {
  const teams = (info?.teams ?? []).filter((names) => names.length > 0);
  const sizes = teams.map((names) => names.length).join(" against ");
  return {
    title: info?.map?.name ?? "Replay",
    subtitle: teams.length > 1 ? sizes : "",
    lines: teams.map(teamLine),
  };
}

// The heading of a spectated battle (the lobby's summary): its map, with the lobby's title.
export function headingOfBattle(battle) {
  return {
    title: battle?.map ?? "Live battle",
    subtitle: "Spectating live",
    lines: battle?.title ? [battle.title] : [],
  };
}
