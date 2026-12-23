// Where the phone's bar ends. On a phone held upright BAR's build menu spans the screen, so the
// bar stops above it and leaves its last column to the finger.

import { BUILD_MENU } from "../barui/build-menu.mjs";

const GAP = 10; // CSS pixels, with the menu's frame

// The bottom edge of the bar in CSS pixels; null: the whole height is free. `column` is the bar's
// {left, right}, `pictures` the panels' (barui.mjs picturesOf).
export function barEnd(pictures, { left, right }) {
  const under = pictures.filter(
    ({ panel, rect: [x0, , x1] }) => panel === BUILD_MENU && x0 < right && x1 > left,
  );
  return under.length === 0 ? null : Math.min(...under.map(({ rect }) => rect[1])) - GAP;
}
