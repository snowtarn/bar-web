// Turns wheel deltas into the engine's whole notches, positive when turned up.
// A gesture's first touchpad step counts as a notch at once so LuaUI hears it from the start.

const PER_NOTCH = [100, 3, 1]; // a notch in pixels, lines and pages (WheelEvent.deltaMode)

export function createWheelNotches() {
  let rest = 0;
  let first = false;
  return {
    start() {
      rest = 0;
      first = true;
    },
    take(deltaY, deltaMode = 0) {
      rest += -deltaY / (PER_NOTCH[deltaMode] ?? PER_NOTCH[0]);
      let notches = Math.trunc(rest) || 0; // not -0
      if (first && notches === 0 && rest !== 0) notches = Math.sign(rest);
      if (rest !== 0) first = false;
      rest -= notches;
      return notches;
    },
  };
}
