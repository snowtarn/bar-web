// How often what the viewer shows changes, sampled once per animation
// frame while a game plays: the frame intervals, the minimap's updates (and
// whether a frame that held one took longer), the line-of-sight grids that
// arrived (the fog on the ground changes with them), the grids that reached the
// minimap, the fog's own changes (a blended fog changes between grids), and
// units appearing or disappearing in the team view (whether that happens in the
// same animation frame as the simulation frame that carries it).
//
//   const rates = sampleRates(viewer, counters); ... const summary = rates.stop();
// counters: functions returning running counts, each optional:
//   minimapUpdates()     minimap pictures made so far
//   minimapFogUpdates()  of those, the ones that took a new grid
//   fogChanges()         fog states shown so far (a new grid, or a step of a blend)

const LONG_FRAME_MS = 25; // 1.5 frames at 60 Hz: a frame this long missed a vsync
const MAX_UNIT_ID = 1 << 16;

/** The mean, median, 99th percentile, largest and count above LONG_FRAME_MS of `values` (ms). */
export function intervalSummary(values) {
  const sorted = Float64Array.from(values).sort();
  const n = sorted.length;
  const at = (p) => (n === 0 ? 0 : (sorted[Math.min(n - 1, Math.floor(p * n))] ?? 0));
  const mean = n === 0 ? 0 : sorted.reduce((a, b) => a + b, 0) / n;
  return {
    count: n,
    meanMs: round(mean),
    p50Ms: round(at(0.5)),
    p99Ms: round(at(0.99)),
    maxMs: round(n === 0 ? 0 : (sorted[n - 1] ?? 0)),
    over25Ms: sorted.filter((v) => v > LONG_FRAME_MS).length,
  };
}

/** Events per second over `ms`, and the intervals between the events' times. */
export function rateOf(times, ms) {
  const gaps = [];
  for (let i = 1; i < times.length; i++) gaps.push(times[i] - times[i - 1]);
  return {
    count: times.length,
    perSecond: round((times.length * 1000) / Math.max(1, ms)),
    gapMs: intervalSummary(gaps),
  };
}

function round(v) {
  return Math.round(v * 1000) / 1000;
}

// A counter that is absent counts nothing.
function counter(f) {
  return f ?? (() => 0);
}

// The units whose seen state (unit-visibility.ts Seen, or 255: not alive)
// changed since the last call, with the state kept per unit id.
function seenTracker(viewer) {
  const seen = new Uint8Array(MAX_UNIT_ID).fill(255);
  return () => {
    const { units, sight } = viewer;
    let changed = 0;
    for (let i = 0; i < units.count; i++) {
      const id = units.id(i);
      if (id >= MAX_UNIT_ID) continue;
      const now = sight.seen(id, units.team(id));
      if (seen[id] !== 255 && seen[id] !== now) changed++;
      seen[id] = now;
    }
    return changed;
  };
}

function sampleRates(viewer, counters = {}) {
  const minimapUpdates = counter(counters.minimapUpdates);
  const minimapFogUpdates = counter(counters.minimapFogUpdates);
  const fogChanges = counter(counters.fogChanges);
  const seenChanges = seenTracker(viewer);
  const log = {
    intervals: [],
    withMinimap: [],
    withoutMinimap: [],
    minimap: [],
    minimapFog: [],
    grids: [],
    fog: [],
    simFrames: [],
    seenFrames: [],
    seenChanges: 0,
    seenWithNewFrame: 0,
  };
  const last = {
    now: 0,
    minimap: minimapUpdates(),
    minimapFog: minimapFogUpdates(),
    fog: fogChanges(),
    grid: viewer.sight.gridCopies,
    frame: viewer.units.frame,
  };
  const started = performance.now();
  let running = true;
  const sample = (now) => {
    if (!running) return;
    const minimap = minimapUpdates();
    if (last.now > 0) {
      const interval = now - last.now;
      log.intervals.push(interval);
      (minimap !== last.minimap ? log.withMinimap : log.withoutMinimap).push(interval);
    }
    if (minimap !== last.minimap) log.minimap.push(now);
    const minimapFog = minimapFogUpdates();
    if (minimapFog !== last.minimapFog) log.minimapFog.push(now);
    const fog = fogChanges();
    if (fog !== last.fog) log.fog.push(now);
    const grid = viewer.sight.gridCopies;
    if (grid !== last.grid) log.grids.push(now);
    const frame = viewer.units.frame;
    const newFrame = frame !== last.frame;
    if (newFrame) log.simFrames.push(now);
    const changed = seenChanges();
    if (changed > 0) {
      log.seenFrames.push(now);
      log.seenChanges += changed;
      if (newFrame) log.seenWithNewFrame++;
    }
    Object.assign(last, { now, minimap, minimapFog, fog, grid, frame });
    requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
  return {
    log,
    stop: () => {
      running = false;
      return summarise(log, performance.now() - started);
    },
  };
}

function summarise(log, ms) {
  return {
    seconds: round(ms / 1000),
    frames: intervalSummary(log.intervals),
    framesWithMinimapUpdate: intervalSummary(log.withMinimap),
    framesWithoutMinimapUpdate: intervalSummary(log.withoutMinimap),
    minimap: rateOf(log.minimap, ms),
    minimapFog: rateOf(log.minimapFog, ms),
    groundFogGrids: rateOf(log.grids, ms),
    groundFogChanges: rateOf(log.fog, ms),
    simFrames: rateOf(log.simFrames, ms),
    unitsSeenChanging: {
      ...rateOf(log.seenFrames, ms),
      units: log.seenChanges,
      inFramesWithANewSimFrame: log.seenWithNewFrame,
    },
  };
}

// Asks for ally team `allyTeam`'s view and measures the switch: how long until
// it is drawn with its grid, and the frame intervals for `ms` after asking.
async function switchView(viewer, allyTeam, ms = 2000) {
  const intervals = [];
  const asked = performance.now();
  let shownMs = null;
  let previous = asked;
  await new Promise((resolve) => {
    const sample = (now) => {
      intervals.push(now - previous);
      previous = now;
      if (shownMs === null && viewer.viewAllyTeam === allyTeam && viewer.sight.gridActive)
        shownMs = round(now - asked);
      if (now - asked < ms) requestAnimationFrame(sample);
      else resolve();
    };
    viewer.requestView(allyTeam);
    requestAnimationFrame(sample);
  });
  return { allyTeam, shownMs, frames: intervalSummary(intervals) };
}

// The rates at each playback speed in `speeds` (`seconds` each, after a
// second to settle) in ally team `allyTeam`'s view, then a switch to ally team
// `other`'s view and back. hudCounters: the counters (see sampleRates).
export async function measureRates(viewer, counters, { speeds, seconds, allyTeam, other }) {
  const wait = (s) => new Promise((resolve) => setTimeout(resolve, s * 1000));
  const shown = await switchView(viewer, allyTeam, 5000);
  const bySpeed = [];
  for (const speed of speeds) {
    viewer.setPlayback({ speed, paused: false });
    await wait(1);
    const rates = sampleRates(viewer, counters);
    await wait(seconds);
    bySpeed.push({ speed, units: viewer.units.count, ...rates.stop() });
  }
  const switched = await switchView(viewer, other);
  const back = await switchView(viewer, allyTeam);
  return { shown, bySpeed, switched, back };
}

// The unit of ally team `allyTeam` that moved farthest over `ms`, or -1 if none moved.
async function movingUnit(viewer, allyTeam, ms) {
  const { units, teams } = viewer;
  const ours = units.ids().filter((id) => teams[units.team(id)]?.allyTeam === allyTeam);
  const before = new Map(ours.map((id) => [id, units.position(id)]));
  await new Promise((resolve) => setTimeout(resolve, ms));
  let [best, farthest] = [-1, 0];
  for (const [id, [x, , z]] of before) {
    if (!units.alive(id)) continue;
    const [nx, , nz] = units.position(id);
    const d = Math.hypot(nx - x, nz - z);
    if (d > farthest) [best, farthest] = [id, d];
  }
  return best;
}

// A short sequence of pictures of the fog's edge: the camera on a
// moving unit of ally team `allyTeam` (in its view), `count` pictures `everyMs`
// apart, each with the time, the grids taken so far and the unit's place.
export async function fogFrames(
  viewer,
  toPng,
  { allyTeam = 0, count = 16, everyMs = 125, half = 900, width = 480 } = {},
) {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  await switchView(viewer, allyTeam, 3000);
  const id = await movingUnit(viewer, allyTeam, 2000);
  if (id < 0)
    return {
      error: "no moving unit of the ally team",
      units: viewer.units.count,
      frame: viewer.units.frame,
      allyTeams: viewer.teams.map((t) => t.allyTeam),
    };
  const at = viewer.units.position(id);
  viewer.focus(at[0], at[1], at[2], half);
  await wait(1000);
  const frames = [];
  const started = performance.now();
  for (let i = 0; i < count; i++) {
    const image = await viewer.readCanvas();
    frames.push({
      ms: Math.round(performance.now() - started),
      simFrame: viewer.units.frame,
      grids: viewer.sight.gridCopies,
      png: await toPng(image, width),
    });
    await wait(everyMs);
  }
  return { unit: id, at, frames };
}
