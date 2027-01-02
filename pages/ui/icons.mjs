// Small line icons for the interface's controls, drawn as inline SVG
// in the text colour, so they look the same on every system (no emoji font).

export const PATHS = {
  wind: "M2 7h8a2.5 2.5 0 1 0-2.5-2.5M1 10h15a2.5 2.5 0 1 0-2.5-2.5M3 13h8a2.5 2.5 0 1 1-2.5 2.5",
  commander: "M7 8V4l3-2 3 2v4l-3 2zM7 6h6M5 9l-3 2v5h4v-4l4 2 4-2v4h4v-5l-3-2M8 16l2 2 2-2",
  chat: "M3 4h14v9H8l-4 3v-3H3z",
  eye: "M1.5 10s3-5.5 8.5-5.5S18.5 10 18.5 10s-3 5.5-8.5 5.5S1.5 10 1.5 10zM10 7.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5z",
  close: "M5 5l10 10M15 5L5 15",
  // three lines: the phone skirmish's menu
  menu: "M3 5h14M3 10h14M3 15h14",
  down: "M5 8l5 5l5-5",
  up: "M5 12l5-5l5 5",
  left: "M12 5l-5 5l5 5",
  right: "M8 5l5 5l-5 5",
  camera: "M3 6h3l2-2h4l2 2h3v10H3zM10 8.5a3 3 0 1 0 0 6a3 3 0 1 0 0-6z",
  players:
    "M7 9a2.5 2.5 0 1 0 0-5a2.5 2.5 0 1 0 0 5zM2 16c0-3 2.2-5 5-5s5 2 5 5M14 9a2 2 0 1 0 0-4M13.5 11c2.5 0 4.5 2 4.5 5",
  map: "M2 5l5-2l6 2l5-2v12l-5 2l-6-2l-5 2zM7 3v12M13 5v12",
  unit: "M10 2l7 4v8l-7 4l-7-4V6z",
  // sharing: three joined dots
  share:
    "M14.5 2.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5zM5.5 7.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5zM14.5 12.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5zM7.7 8.9l4.6-2.3M7.7 11.1l4.6 2.3",
  // a flag: what happened in the game
  flag: "M5 17.5v-15h10l-2.5 3.5l2.5 3.5H5",
  home: "M3 10l7-6l7 6M5 8.5V16h3.5v-4.5h3V16H15V8.5",
  // a funnel: the landing page's filters
  filter: "M3 4h14l-5.5 6.5V16l-3-1.5v-4z",
  // bars shortening beside a downward arrow: the landing page's order
  sort: "M3 5h8M3 10h6M3 15h4M15 4v12M12 13l3 3l3-3",
  // a speaker with sound waves, and crossed out
  sound: "M3 8h3l4-3.5v11L6 12H3zM13 7.5a3.5 3.5 0 0 1 0 5M15.5 5a7 7 0 0 1 0 10",
  muted: "M3 8h3l4-3.5v11L6 12H3zM13 8l4 4M17 8l-4 4",
  // playback: a triangle to play, two bars to pause
  play: "M6.5 4.5v11l9-5.5z",
  pause: "M7 4.5v11M13 4.5v11",
  // skipping on: a triangle against a bar
  ahead: "M5 4.5v11l8-5.5zM15.5 4.5v11",
  // full screen: four corners pointing out; leaving it: pointing in
  fullscreen: "M3 7.5V3h4.5M12.5 3H17v4.5M17 12.5V17h-4.5M7.5 17H3v-4.5",
  "fullscreen-exit": "M7.5 3v4.5H3M17 7.5h-4.5V3M12.5 17v-4.5H17M3 12.5h4.5V17",
};

const NS = "http://www.w3.org/2000/svg";

export function icon(name, size = 16) {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 20 20");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("icon");
  const path = document.createElementNS(NS, "path");
  path.setAttribute("d", PATHS[name] ?? "");
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1.6");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  svg.append(path);
  return svg;
}
