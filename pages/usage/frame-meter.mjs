// How smoothly the page draws: frame times as a histogram of whole milliseconds, so no list of
// frames grows. A gap over MAX_FRAME_MS is the page hidden or the tab asleep, not a frame.

const MAX_FRAME_MS = 1000;
const BINS = 250; // the last bin holds every frame of 249 ms or more

export class FrameMeter {
  constructor() {
    this.bins = new Uint32Array(BINS);
    this.frames = 0;
  }

  add(ms) {
    if (!(ms > 0) || ms > MAX_FRAME_MS) return;
    this.bins[Math.min(BINS - 1, Math.floor(ms))]++;
    this.frames++;
  }

  quantile(share) {
    const wanted = Math.ceil(this.frames * share);
    let seen = 0;
    for (let ms = 0; ms < BINS; ms++) {
      seen += this.bins[ms];
      if (seen >= wanted) return ms;
    }
    return BINS - 1;
  }

  take() {
    if (this.frames === 0) return null;
    const read = {
      frames: this.frames,
      frame_ms: this.quantile(0.5),
      frame_p95: this.quantile(0.95),
    };
    this.bins.fill(0);
    this.frames = 0;
    return read;
  }
}

export function meterFrames(meter, { document, requestAnimationFrame, cancelAnimationFrame }) {
  let last = null;
  let id = 0;
  const frame = (now) => {
    if (document.hidden) last = null;
    else if (last !== null) meter.add(now - last);
    if (!document.hidden) last = now;
    id = requestAnimationFrame(frame);
  };
  id = requestAnimationFrame(frame);
  return () => cancelAnimationFrame(id);
}
