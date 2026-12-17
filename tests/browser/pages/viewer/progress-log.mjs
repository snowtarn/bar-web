// The playback's progress for the result: when the first simulation frame was published (ms
// since the page started: the end of loading) and a sample [ms, frame] every intervalMs, from
// which frames per second over any stretch follow (with LuaUI off nothing else measures them).
export function createProgressLog(intervalMs = 1000) {
  const log = { firstFrameMs: null, intervalMs, samples: [] };
  let lastAt = Number.NEGATIVE_INFINITY;
  return {
    log,
    add(frame, at) {
      if (frame <= 0) return;
      log.firstFrameMs ??= Math.round(at);
      if (at - lastAt < intervalMs) return;
      lastAt = at;
      log.samples.push([Math.round(at), frame]);
    },
  };
}
