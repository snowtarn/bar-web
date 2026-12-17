// What the pixels read back from the canvas must show, whether the engine side
// echoed the camera the page wrote, and whether it followed the playback asked for.

const LIMITS = {
  minTerrainShare: 0.05, // of the overview's pixels
  minTeams: 2, // teams with unit pixels in the overview
  minCloseUpUnitShare: 0.005, // of the close-up's pixels, for the unit boxes it looks at
  minTextureDifference: 6, // mean per channel (0..255), textured against untextured terrain
  minTextureVariety: 24, // distinct colours (4 bits per channel) on the textured terrain
  minWaterShare: 0.002, // of the overview's pixels, on a map with water
  minTeamPixels: 20, // a team needs this many pixels for its colour to be judged
  minTeamColourMatch: 0.97, // cosine between the seen and the team's colour
  minMarkerTeams: 2, // teams with markers in the overview, when markers are expected
  minModelTeamMatch: 0.95, // cosine for a model's team-coloured pixels (lit, with highlights)
};

function pct(x) {
  return `${(x * 100).toFixed(2)}%`;
}

function textureProblems(o) {
  if (o.textureDifference < LIMITS.minTextureDifference)
    return [
      `the textured terrain differs from the untextured by only ${o.textureDifference.toFixed(1)}`,
    ];
  if (o.textureVariety < LIMITS.minTextureVariety)
    return [`the textured terrain has only ${o.textureVariety} distinct colours`];
  return [];
}

function teamColourProblems(teamColours) {
  const judged = teamColours.filter((t) => t.pixels >= LIMITS.minTeamPixels && t.expected);
  const wrong = judged.filter((t) => t.match < LIMITS.minTeamColourMatch);
  const problems = wrong.map(
    (t) =>
      `team ${t.team} is drawn ${JSON.stringify(t.seen)}, its colour is ${JSON.stringify(t.expected)}`,
  );
  if (judged.length - wrong.length < LIMITS.minTeams)
    problems.push(`only ${judged.length - wrong.length} team(s) drawn in their own colour`);
  return problems;
}

// overview: {census, textureDifference, textureVariety, teamColours}; expect:
// {textured, water, markers}: what this map and view should show.
export function judgeOverview(overview, expect) {
  const { census } = overview;
  const problems = [];
  const terrainShare = census.terrain / census.pixels;
  const waterShare = census.water / census.pixels;
  const teams = Object.keys(census.unitsByTeam).length;
  const markerTeams = Object.keys(census.markersByTeam).length;
  if (terrainShare < LIMITS.minTerrainShare)
    problems.push(`terrain covers ${pct(terrainShare)} of the overview`);
  if (teams < LIMITS.minTeams) problems.push(`unit pixels of ${teams} team(s) in the overview`);
  if (expect.textured) problems.push(...textureProblems(overview));
  if (expect.water && waterShare < LIMITS.minWaterShare)
    problems.push(`water covers ${pct(waterShare)} of the overview`);
  if (expect.markers && markerTeams < LIMITS.minMarkerTeams)
    problems.push(`markers of ${markerTeams} team(s) in the overview`);
  problems.push(...teamColourProblems(overview.teamColours));
  return { terrainShare, waterShare, teams, markerTeams, problems };
}

export function judgeCloseUp(census) {
  const share = (census.units + (census.models ?? 0)) / census.pixels;
  const problems =
    share < LIMITS.minCloseUpUnitShare ? [`the unit covers ${pct(share)} of the close-up`] : [];
  return { closeUpUnitShare: share, problems };
}

// A close-up of one unit whose model is loaded: it must be drawn as its model,
// and the pixels its texture marks as team colour must show its team's colour.
// census: of the close-up's class frame; masked: {colour, pixels} of those
// pixels (teamMaskedColour); expected: the team's colour; colourMatch: the
// cosine of the two.
export function judgeModelCloseUp({ census, masked, expected, match }) {
  const problems = [];
  const share = census.models / census.pixels;
  if (share < LIMITS.minCloseUpUnitShare)
    problems.push(`the unit's model covers ${pct(share)} of the close-up`);
  if (masked.pixels < LIMITS.minTeamPixels)
    problems.push(`only ${masked.pixels} team-coloured model pixels in the close-up`);
  else if (match < LIMITS.minModelTeamMatch)
    problems.push(
      `the model's team colour is drawn ${JSON.stringify(masked.colour)}, the team's is ${JSON.stringify(expected)}`,
    );
  return { modelShare: share, problems };
}

// written: the camera the page wrote; echo: what the engine side copied back.
export function judgeEcho(written, echo) {
  const same =
    echo.inputSequence === written.sequence &&
    close(echo.position, written.position) &&
    close(echo.target, written.target) &&
    Math.abs(echo.fovY - written.fovY) < 1e-6;
  return same ? [] : [`camera echo ${JSON.stringify(plain(echo))} differs from what was written`];
}

// speed: {wanted, state}; pause: {state, framesWhilePaused}; resumed: {state}
// (state: the engine side's playback status once it answered, or null).
export function judgePlayback({ speed, pause, resumed }) {
  const problems = [];
  if (!speed.state || speed.state.wantedSpeed !== speed.wanted)
    problems.push(
      `asked for speed ${speed.wanted}, the engine side reports ${JSON.stringify(speed.state)}`,
    );
  if (!pause.state?.paused) problems.push("asked to pause, the engine side did not");
  else if (pause.framesWhilePaused > 0)
    problems.push(`${pause.framesWhilePaused} simulation frames ran while paused`);
  if (!resumed.state || resumed.state.paused)
    problems.push("asked to resume, the engine side did not");
  return problems;
}

function close(a, b) {
  return a.length === b.length && Array.from(a).every((x, i) => Math.abs(x - b[i]) < 1e-3);
}

function plain(echo) {
  return { ...echo, position: Array.from(echo.position), target: Array.from(echo.target) };
}

// Units alive at both times that moved more than `min` world units in between.
export function movedBetween(before, after, min = 1) {
  let moved = 0;
  for (const [id, [x, z]] of after) {
    const old = before.get(id);
    if (old && Math.hypot(x - old[0], z - old[1]) > min) moved++;
  }
  return moved;
}
