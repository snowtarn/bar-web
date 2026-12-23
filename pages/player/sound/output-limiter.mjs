// Keeps the page's sound, music included, under full scale, where the browser would cut the waves
// flat. The engine's OpenAL has a limiter on its output too. Below the threshold nothing changes.

export const THRESHOLD_DB = -4; // the rest up to full scale is for peaks faster than the attack
const RATIO = 20;
const MAKEUP_EXPONENT = 0.6; // of the gain Web Audio's compressor adds by itself

// The compressor raises everything by what it takes from a full-scale sound, to this exponent.
export function makeupGain(threshold = THRESHOLD_DB, ratio = RATIO) {
  const fullScale = 10 ** ((threshold - threshold / ratio) / 20);
  return (1 / fullScale) ** MAKEUP_EXPONENT;
}

// The node to connect to; it leads to the context's destination.
export function outputLimiter(context) {
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = THRESHOLD_DB;
  limiter.knee.value = 0;
  limiter.ratio.value = RATIO;
  limiter.attack.value = 0.001;
  limiter.release.value = 0.1;
  const level = context.createGain();
  level.gain.value = 1 / makeupGain();
  limiter.connect(level);
  level.connect(context.destination);
  return limiter;
}
