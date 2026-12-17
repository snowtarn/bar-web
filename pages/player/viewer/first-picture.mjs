// The moment the viewer first draws the game (a frame drawn after the simulation has
// started), recorded as a phase of the run beside the worker's: the time to first
// picture a visitor waits, measured from the page's start.

const LOOK_MS = 50;

// Adds {phase: "first-picture", atMs} to `phases` once `viewer` has drawn a frame of a
// running game, and calls `onPicture(atMs)`; `now` and `later` are the clock and the timer (tests
// replace them).
export function markFirstPicture(
  phases,
  viewer,
  {
    now = () => performance.now(),
    later = (fn) => setTimeout(fn, LOOK_MS),
    onPicture = () => {},
  } = {},
) {
  const look = () => {
    if (!(viewer.framesDrawn > 0 && viewer.units.frame > 0)) return later(look);
    const atMs = Math.round(now());
    phases.push({ phase: "first-picture", atMs });
    onPicture(atMs);
  };
  look();
}
