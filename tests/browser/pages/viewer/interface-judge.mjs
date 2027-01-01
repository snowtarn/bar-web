// The verdict on the shared interface's checks (interface-check.mjs), as plain
// values, so that it is unit-tested.

const INTERFACE_LIMITS = {
  minFramesDrawnWhileSeeking: 2, // a few frames drawn while seeking
  // Frames between a seek's target and the frame shown after it. The engine publishes once per
  // pass of its loop and plays the frames it has been sent: a few frames at a time on a quiet
  // machine, and a stalled pass is worth tens. The late seek this limit is for was 150 frames.
  maxLandingOff: 60,
  maxMedianLandingOff: 20, // the landings' typical offset; a busy machine reaches 12
  maxFollowOff: 200, // world units between the camera and the followed player's camera
};

function barProblems(bar) {
  const problems = [];
  if (!bar.shown) problems.push("the playback bar did not show");
  if (bar.framesPlayed > 30 && bar.before === bar.after)
    problems.push(`the bar's time stayed at ${bar.before} while ${bar.framesPlayed} frames played`);
  return problems;
}

function panelProblems(panels) {
  return Object.entries(panels)
    .filter(([, p]) => p.toggled === p.was || p.back !== p.was)
    .map(([name]) => `the ${name} panel's button does not close and open it`);
}

function forwardProblems(f) {
  if (f.skipped) return [];
  if (!f.under) return [`a seek to frame ${f.target} did not start`];
  if (!f.seek) return [`a seek to frame ${f.target} did not end`];
  const problems = [];
  if (f.seek.how !== "reached")
    problems.push(`a seek to frame ${f.target} ended ${f.seek.how} at ${f.seek.reachedAt}`);
  if (f.seek.framesDrawn < INTERFACE_LIMITS.minFramesDrawnWhileSeeking)
    problems.push(`only ${f.seek.framesDrawn} frames were drawn while seeking`);
  if (f.after.speed !== f.before.speed || f.after.paused !== f.before.paused)
    problems.push(
      `after the seek the playback is ${JSON.stringify(f.after)}, before it was ${JSON.stringify(f.before)}`,
    );
  return problems;
}

function backProblems(b) {
  if (b.skipped) return [];
  const problems = [];
  if (!b.shown || !b.namesTime) problems.push("a seek back did not ask first with its time");
  if (!b.closed) problems.push("the restart notice did not close on 'Stay here'");
  if (b.engineFrameAfter < b.from || b.seeking) problems.push("staying here moved the engine");
  return problems;
}

// The frame shown after a seek (once an engine that was paused has settled) is the frame asked for.
function landingProblems(landings) {
  const offs = landings.map((l) => (l.settled ?? l.shown) - l.target);
  const problems = landings.flatMap((l, i) => {
    if (Math.abs(offs[i]) <= INTERFACE_LIMITS.maxLandingOff) return [];
    const state = l.paused ? "paused" : "playing";
    return [
      `a seek to frame ${l.target} while ${state} landed on ${l.settled ?? l.shown} (${offs[i]} frames off)`,
    ];
  });
  // Playing goes on after a seek, by more frames the busier the machine: the typical offset is
  // taken where each seek ended.
  const typical = median(
    landings.map((l) => Math.abs((l.settled ?? l.seek?.shownAt ?? l.shown) - l.target)),
  );
  if (typical > INTERFACE_LIMITS.maxMedianLandingOff)
    problems.push(`seeks land ${typical} frames off the frame asked for, typically`);
  return problems;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length === 0 ? 0 : sorted[Math.floor(sorted.length / 2)];
}

function graphProblems(g) {
  const problems = [];
  if (g.teams === 0) problems.push("the graphs have no teams");
  if (g.bins.some((n) => n === 0)) problems.push("a team's units are not in the graphs");
  if (g.bins.some((n) => n > g.lastBinAllowed))
    problems.push(`the graphs run past the frame simulated (${g.bins} bins)`);
  if (g.curveAfterSimulated > 0)
    problems.push(
      `the damage curve is drawn in ${g.curveAfterSimulated} columns after the frame simulated`,
    );
  // the engine's damage: every ally team's series, never ahead of the simulation
  const damage = g.damageBins ?? [];
  if (damage.length === 0 || damage.some((n) => n === 0))
    problems.push("an ally team's damage is not in the graphs");
  if (damage.some((n) => n > g.lastBinAllowed))
    problems.push(`the damage graph runs past the frame simulated (${damage} bins)`);
  return problems;
}

function followProblems(f) {
  if (f.skipped) return [];
  return f.off > INTERFACE_LIMITS.maxFollowOff
    ? [`following player ${f.player}'s camera left the camera ${f.off} units off`]
    : [];
}

export function judgeInterface(r) {
  return [
    ...barProblems(r.bar),
    ...panelProblems(r.panels),
    ...forwardProblems(r.seekForward),
    ...backProblems(r.seekBack),
    ...landingProblems(r.seekLandings ?? []),
    ...graphProblems(r.graphs),
    ...(r.side?.error ? [`the replay file's chat and cameras: ${r.side.error}`] : []),
    ...followProblems(r.follow),
  ];
}
