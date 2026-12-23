// The watch page's time base checks (measure=drift): drift after a
// change of time while paused, and seeks forward and back
// while playing at speeds 0.25 to 16, and effects after a seek back across a
// battle, counted as the renderer draws them (its effect ring, which both
// backends copy). Parameters: battle=F (a frame with explosions around it;
// default the recording's middle).
import { nextFrame, seconds, until } from "../../../../pages/player/viewer/waits.mjs";

const SPEEDS = [0.25, 1, 4, 16];

function frameTimes(viewer) {
  return { frameMs: viewer.frameTimes.summary(), cpuMs: viewer.cpuTimes.summary() };
}

// Where the renderer draws every live unit now (its interpolated position),
// and how far that is from the latest frame's record (the target's state).
function drawnUnits(viewer) {
  const { units } = viewer;
  const alpha = units.alpha(performance.now());
  const out = new Float32Array(7);
  const places = new Map();
  let maxOffTarget = 0;
  for (const id of units.ids()) {
    units.interpolate(id, alpha, out, 0);
    places.set(id, [out[0], out[1], out[2]]);
    const [x, y, z] = units.position(id);
    maxOffTarget = Math.max(maxOffTarget, Math.hypot(out[0] - x, out[1] - y, out[2] - z));
  }
  return { frame: units.frame, alpha, shotFrame: units.drawnFrame(alpha), places, maxOffTarget };
}

// Units drawn somewhere else than in the first sample, and the farthest of them.
function movedSince(first, later) {
  let moved = 0;
  let farthest = 0;
  for (const [id, [x, y, z]] of later.places) {
    const was = first.places.get(id);
    if (!was) continue;
    const d = Math.hypot(x - was[0], y - was[1], z - was[2]);
    if (d > 0.001) moved++;
    farthest = Math.max(farthest, d);
  }
  return { moved, farthest };
}

// Samples the drawn units for `ms` after `label`'s action: does anything move?
async function holdsStill(viewer, label, ms) {
  const first = drawnUnits(viewer);
  const samples = [];
  for (let t = 0; t < ms; t += 250) {
    await seconds(0.25);
    const now = drawnUnits(viewer);
    samples.push({
      ms: t + 250,
      alpha: Number(now.alpha.toFixed(3)),
      shotFrame: Number(now.shotFrame.toFixed(2)),
      maxOffTarget: Number(now.maxOffTarget.toFixed(3)),
      ...movedSince(first, now),
    });
  }
  return {
    label,
    frame: first.frame,
    units: first.places.size,
    firstMaxOffTarget: Number(first.maxOffTarget.toFixed(3)),
    firstShotFrame: Number(first.shotFrame.toFixed(2)),
    samples,
  };
}

// Pause, then change the time several ways; the renderer should hold
// still, at the target frame's state, after each.
async function pausedSeeks(player, viewer) {
  viewer.setPlayback({ speed: 1, paused: true });
  await until(() => player.paused, 5_000);
  const checks = [await holdsStill(viewer, "paused while playing", 2_000)];
  const steps = [
    ["paused, +1 minute", 1800],
    ["paused, -30 s", -900],
    ["paused, +10 s", 300],
    ["paused, +10 s again", 300],
    ["paused, the same frame again", 0],
  ];
  for (const [label, frames] of steps) {
    const target = player.frame + frames;
    await player.seek(target, performance.now());
    await until(() => viewer.units.frame === target, 30_000);
    checks.push(await holdsStill(viewer, label, 3_000));
  }
  return checks;
}

// The time drawn on every animation frame for `ms`: how far the first is
// from `target`, the most it ran ahead of the speed in one step (a jump), how
// often it went back, and how far behind the player it ended (creep).
async function followTime(viewer, player, speed, target, ms) {
  let last = viewer.drawnFrame();
  let lastAt = performance.now();
  const first = last;
  let maxExcess = 0;
  let backwards = 0;
  let samples = 0;
  for (const end = lastAt + ms; performance.now() < end; samples++) {
    await nextFrame();
    const now = performance.now();
    const time = viewer.drawnFrame(now);
    const allowed = ((now - lastAt) / 1000) * 30 * speed;
    maxExcess = Math.max(maxExcess, time - last - allowed);
    if (time < last) backwards++;
    [last, lastAt] = [time, now];
  }
  const round = (x) => Number(x.toFixed(2));
  return {
    target,
    firstOffTarget: round(first - target),
    maxExcess: round(maxExcess),
    backwards,
    samples,
    endBehindPlayer: round(player.frame - last),
  };
}

// Seeks to `target` and waits until the renderer drew the new epoch's first frame.
async function seekDrawn(player, viewer, target) {
  const restarts = viewer.epoch.restarts;
  await player.seek(target, performance.now());
  await until(() => viewer.epoch.restarts > restarts && viewer.framesDrawn > 0, 30_000);
  const drawn = viewer.framesDrawn;
  await until(() => viewer.framesDrawn > drawn, 30_000);
}

// Seeks forward and back while playing, at each speed.
async function playingSeeks(player, viewer) {
  const rows = [];
  const last = player.lastFrame - 2000;
  for (const speed of SPEEDS) {
    viewer.setPlayback({ speed, paused: false });
    await seconds(1);
    for (const step of [600, -450]) {
      const target = Math.max(player.manifest.frames.first, Math.min(player.frame + step, last));
      await seekDrawn(player, viewer, target);
      rows.push({ speed, step, ...(await followTime(viewer, player, speed, target, 1500)) });
    }
  }
  return rows;
}

// The effects drawn that show at each frame of [from, to] (explosions, shots
// fired, lightning: viewer.effectCensus), from the ring as it is now.
function liveByFrame(viewer, from, to) {
  const live = [];
  let twice = 0;
  for (let t = from; t <= to; t++) {
    const c = viewer.effectCensus(t);
    live.push(c.live);
    twice = Math.max(twice, c.twice);
  }
  return { live, twice };
}

// How the effects of two passes over the same frames compare.
function compare(first, again, from) {
  const n = Math.min(first.live.length, again.live.length);
  let differing = 0;
  let most = 0;
  for (let i = 0; i < n; i++) {
    if (first.live[i] !== again.live[i]) differing++;
    most = Math.max(most, first.live[i]);
  }
  return { from, frames: n, differing, mostLive: most, mostTwiceAgain: again.twice };
}

// A battle played from a seek, then played again after a seek back to the
// same frame: each frame should show as many effects as the first time
// (twice as many if what was drawn the first time were still there). Then a
// seek back while paused to just after: the effects shown should be those of
// the first pass at that frame.
async function effectsAfterSeekBack(player, viewer, battle) {
  const from = battle - 60;
  viewer.setPlayback({ speed: 1, paused: false });
  await seekDrawn(player, viewer, from);
  await seconds(3);
  const firstEnd = Math.floor(viewer.drawnFrame());
  const first = liveByFrame(viewer, from, firstEnd);
  await seekDrawn(player, viewer, from);
  await seconds(3);
  const againEnd = Math.floor(viewer.drawnFrame());
  const playedAgain = compare(first, liveByFrame(viewer, from, againEnd), from);
  viewer.setPlayback({ speed: 1, paused: true });
  await until(() => player.paused, 5_000);
  const back = Math.min(firstEnd, againEnd) - 10;
  await seekDrawn(player, viewer, back);
  const paused = viewer.effectCensus(back);
  return {
    battle,
    firstEnd,
    againEnd,
    playedAgain,
    pausedJustAfter: {
      frame: back,
      live: paused.live,
      firstPass: first.live[back - from],
      twice: paused.twice,
    },
    epoch: viewer.epoch,
  };
}

// While playing: how many of the samples drew between two frames (alpha strictly between 0 and 1).
async function interpolatingShare(viewer, ms) {
  let between = 0;
  let samples = 0;
  for (let t = 0; t < ms; t += 50, samples++) {
    await seconds(0.05);
    const alpha = viewer.units.alpha(performance.now());
    if (alpha > 0 && alpha < 1) between++;
  }
  return { samples, between };
}

export async function measureDrift(ctx, params) {
  const { player, viewer } = ctx;
  const middle = Math.round((player.manifest.frames.first + player.lastFrame) / 2);
  const battle = Number(params?.get("battle") ?? middle);
  player.setPlayback(1, false, performance.now());
  await seconds(3);
  const drift = await pausedSeeks(player, viewer);
  const playing = await playingSeeks(player, viewer);
  const effects = await effectsAfterSeekBack(player, viewer, battle);
  viewer.setPlayback({ speed: 1, paused: false });
  viewer.frameTimes.reset?.();
  const interpolating = await interpolatingShare(viewer, 3_000);
  return {
    drift,
    playing,
    effects,
    playingAgain: { frame: player.frame, interpolating, ...frameTimes(viewer) },
  };
}
