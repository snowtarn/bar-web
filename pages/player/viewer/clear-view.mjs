// Looks at a place where it can be seen: on a phone held upright BAR's build menu and unit card
// fill the lower part of the screen in a skirmish, so the place goes to the free part above them.

const CLEAR_MIDDLE = 0.25; // of the screen's height from the top: the free part's middle
const CLEAR_ROOM = 1.3; // the free part is smaller, so more of the map is shown

export const heldUpright = (env = globalThis) =>
  env.matchMedia?.("(orientation: portrait) and (pointer: coarse)").matches === true;

// How far below a place the camera looks for the place to be at CLEAR_MIDDLE, in elmos.
export function clearShift({ distance, fovY, pitch }) {
  const height = 2 * distance * Math.tan(fovY / 2);
  return ((0.5 - CLEAR_MIDDLE) * height) / Math.sin(pitch);
}

/** viewer.focus, with the place in the free part of the screen. */
export function focusClear(viewer, [x, y, z], half, upright = heldUpright()) {
  viewer.focus(x, y, z, upright ? half * CLEAR_ROOM : half);
  if (upright) viewer.camera.target[2] += clearShift(viewer.camera);
}
