// The viewport's shape for the usage events: portrait or landscape by its aspect (a narrow
// window on a computer counts as portrait too), and its width as a size class with Material's
// window breakpoints, so a phone held either way and a tablet can be told apart.

const MEDIUM_PX = 600;
const EXPANDED_PX = 840;

export const ORIENTATIONS = ["portrait", "landscape"];
export const WIDTHS = ["compact", "medium", "expanded"];

export function widthClass(width) {
  if (width < MEDIUM_PX) return "compact";
  return width < EXPANDED_PX ? "medium" : "expanded";
}

export function viewportOf({ innerWidth, innerHeight }) {
  return {
    orientation: innerHeight > innerWidth ? "portrait" : "landscape",
    width: widthClass(innerWidth),
  };
}
