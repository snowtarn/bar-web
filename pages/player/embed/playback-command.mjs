// The messages `play`, `pause` and `speed`. A request is taken a picture later. Until then the speed
// and pause are the ones before, so a request that changes one of them keeps the other of the
// request just made.

const TAKEN_MS = 1000;

/** `now()`: {speed, paused} as they are; `set` asks for them. Gives the function that changes one. */
export function playbackOf({ now, set }, clock = () => performance.now()) {
  let last = { at: Number.NEGATIVE_INFINITY };
  return (change) => {
    const at = clock();
    last = { ...(at - last.at < TAKEN_MS ? last : now()), ...change, at };
    set({ speed: last.speed, paused: last.paused });
  };
}
