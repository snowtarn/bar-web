// BAR's grid build menu among the drawn panels.

export const BUILD_MENU = "gui_gridmenu.lua";

// Whether a building's picture lies at a point in CSS pixels. `pictures` are the panels'
// (barui.mjs picturesOf).
export function buildingAt(pictures, [x, y]) {
  return pictures.some(
    ({ panel, texture, rect: [left, top, right, bottom] }) =>
      panel === BUILD_MENU &&
      /^unitpics\//i.test(texture) &&
      x >= left &&
      x <= right &&
      y >= top &&
      y <= bottom,
  );
}
