// The page's run as phases for the allocation recorder (browser-test
// --alloc): warm up while playing, then `play` seconds of play (phase "play"),
// then a seek to `seek=F` and `after` seconds (phase "seek"), then `busy` more
// seconds at the seek's place (phase "busy"). The result also has `firstFrameMs` (page start to the
// first picture) and `seekDrawnMs` (seek to the picture of the target frame). The recorder
// learns of each phase through window.allocMark; the page reports what it did
// in each (seconds, frames drawn, simulation frames applied, animation frames),
// so the run can be turned into bytes per second and objects per frame.
import { seconds, until } from "../../../../pages/player/viewer/waits.mjs";

const mark = (name) => window.allocMark?.(name) ?? Promise.resolve();

// Counts animation frames while it runs.
function countTicks() {
  const count = { ticks: 0, stop: false };
  const tick = () => {
    count.ticks++;
    if (!count.stop) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return count;
}

async function phase(name, ctx, run) {
  const { player, viewer } = ctx;
  const ticks = countTicks();
  const from = {
    at: performance.now(),
    drawn: viewer?.framesDrawn ?? 0,
    applied: player.stats.framesApplied,
    ticks: 0,
    decodeMs: decodeMs(player),
  };
  await mark(name);
  const startedAt = performance.now();
  await run();
  const endedAt = performance.now();
  await mark("gap");
  ticks.stop = true;
  return {
    name,
    seconds: (endedAt - startedAt) / 1000,
    framesDrawn: (viewer?.framesDrawn ?? 0) - from.drawn,
    simulationFrames: player.stats.framesApplied - from.applied,
    animationFrames: ticks.ticks,
    decoderMs: decodeMs(player) - from.decodeMs, // the decoder worker's own decoding time
    decoderFetched: { ...(player.stats.decoder?.byKind ?? {}) }, // bytes by kind so far
    sound: ctx.sound?.stats() ?? null, // as at the phase's end
  };
}

// The decoder worker's time spent decoding so far, as it last reported.
const decodeMs = (player) => player.stats.decoder?.decodeMs ?? 0;

// The phase "load" began where the page began (`started`, performance.now()): it ends here.
export async function startLoad() {
  await mark("load");
}

// `prepare` readies the interface (a team view, a unit selected) before the phases.
export async function measureAlloc(ctx, params, prepare) {
  const { player, viewer } = ctx;
  const phases = [
    {
      name: "load",
      seconds: (performance.now() - ctx.started) / 1000,
      framesDrawn: viewer?.framesDrawn ?? 0,
      simulationFrames: player.stats.framesApplied,
      animationFrames: 0,
    },
  ];
  player.setPlayback(Number(params.get("speed") ?? 1), false, performance.now());
  phases.push(
    await phase("warm", ctx, async () => {
      await prepare();
      await seconds(Number(params.get("warm") ?? 5));
      await viewer?.modelsSettled();
    }),
  );
  phases.push(await phase("play", ctx, () => seconds(Number(params.get("play") ?? 30))));
  const target = Number(params.get("seek"));
  let seekDrawnMs = null; // from the seek to the picture of the target frame
  phases.push(
    await phase("seek", ctx, async () => {
      const seekStart = performance.now();
      await player.seek(target, performance.now());
      if (viewer) await until(() => viewer.units.frame >= target, 60_000);
      seekDrawnMs = Math.round(performance.now() - seekStart);
      await seconds(Number(params.get("after") ?? 2));
    }),
  );
  phases.push(await phase("busy", ctx, () => seconds(Number(params.get("busy") ?? 20))));
  await mark("end");
  return {
    draw: viewer !== null,
    firstFrameMs: ctx.firstFrameMs ?? null,
    seekDrawnMs,
    frame: player.frame,
    units: viewer?.units.count ?? null,
    phases,
  };
}
