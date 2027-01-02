// How far a game is, and how long it still takes: from the speed of the step under way, and
// what the steps after it usually take beside it.

const ENCODE_SHARE = 0.35; // of the time the recording took
const TELL_FROM = 0.05; // of a step: before it the speed says little

const WORTH = {
  download: [0, 0.1],
  load: [0.1, 0.15],
  record: [0.15, 0.75],
  encode: [0.75, 0.97],
  upload: [0.97, 1],
};

// The share of the whole game, 0 to 1, for the bar.
export function wholeShare({ stage, share = 0 }) {
  const [from, to] = WORTH[stage];
  return from + (to - from) * share;
}

// Seconds left of a step, or null.
const restOf = (share, seconds) => (share < TELL_FROM ? null : (seconds * (1 - share)) / share);

// Hears each {stage, share} with the time in ms; answers the seconds left of the game, or null.
export function timeLeft() {
  let stage = null;
  let began = 0;
  let sharedFrom = 0;
  return (progress, now) => {
    const share = progress.share ?? 0;
    if (progress.stage !== stage) {
      stage = progress.stage;
      began = now;
      sharedFrom = share;
    }
    if (stage !== "record" && stage !== "encode") return null;
    const rest = restOf(share - sharedFrom, (now - began) / 1000);
    if (rest === null || stage === "encode") return rest;
    return rest + ENCODE_SHARE * (rest + (now - began) / 1000);
  };
}
