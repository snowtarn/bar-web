// Placing the start (start-placing.mjs), the plain-data parts: the phase, the player's box, the
// box's outline on the ground and the panel's words, from the "startboxes" answer
// (start-boxes-model.mjs readStartAnswer).

import { colourName } from "./colour-name.mjs";

// Waiting: for the player's turn in a start draft (BAR's server games, luaui-draft.mjs).
export const Phase = Object.freeze({
  Waiting: "waiting",
  Choosing: "choosing",
  Placed: "placed",
  Ready: "ready",
});

// null when there is nothing to place: the game runs, or a replay.
export function phaseOf(answer) {
  if (!answer.placing) return null;
  if (answer.ready) return Phase.Ready;
  if (answer.draft?.canPlace === false) return Phase.Waiting;
  return myStart(answer) ? Phase.Placed : Phase.Choosing;
}

export const myStart = (answer) => answer.starts.find((s) => s.team === answer.team);

// undefined on a map without boxes: anywhere is allowed.
export const ownBox = (answer) => answer.boxes.find((b) => b.allyTeam === answer.allyTeam);

// Not on the edge: BAR game_initial_spawn.lua refuses a spot within an elmo of it.
export function insideBox(box, x, z) {
  if (!box) return true;
  const inRect = x > box.xmin + 1 && x < box.xmax - 1 && z > box.zmin + 1 && z < box.zmax - 1;
  return inRect && (!box.outline || insidePolygon(box.outline, x, z));
}

function insidePolygon(corners, x, z) {
  let inside = false;
  corners.forEach(([ax, az], i) => {
    const [bx, bz] = corners[(i + 1) % corners.length];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  });
  return inside;
}

// outlines: [x, z] fractions of the map by ally team (setup.mjs startOutlines). The game's own
// outline wins: it may have shuffled the boxes between the ally teams.
export function withOutline(box, outlines, map) {
  const outline = outlines?.[box.allyTeam];
  if (box.outline || !outline || outline.length <= 4) return box; // a rectangle: the engine's own
  return { ...box, outline: outline.map(([x, z]) => [x * map.width, z * map.height]) };
}

export function boxView(box) {
  return {
    x: (box.xmin + box.xmax) / 2,
    z: (box.zmin + box.zmax) / 2,
    half: Math.max(box.xmax - box.xmin, box.zmax - box.zmin) / 2,
  };
}

// Points at most `step` elmos apart, so that an outline on hilly ground follows it; a
// rectangle goes clockwise from its top left; the first point is not repeated.
export function boxRing(box, step) {
  const side = (from, to) => {
    const count = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / step));
    return Array.from({ length: count }, (_, i) => [
      from[0] + ((to[0] - from[0]) * i) / count,
      from[1] + ((to[1] - from[1]) * i) / count,
    ]);
  };
  const corners = box.outline ?? [
    [box.xmin, box.zmin],
    [box.xmax, box.zmin],
    [box.xmax, box.zmax],
    [box.xmin, box.zmax],
  ];
  return corners.flatMap((corner, i) => side(corner, corners[(i + 1) % corners.length]));
}

export const PANEL = Object.freeze({
  [Phase.Waiting]: {
    title: "Wait for your turn",
    help: "Your team places in turns. Waiting for your team to join the game.",
    button: "Ready",
    enabled: false,
  },
  [Phase.Choosing]: {
    title: "Place your commander",
    help: "Click inside your start box, or press Ready and the game picks a spot.",
    button: "Ready",
    enabled: true,
    minor: true, // the click on the map comes first
  },
  [Phase.Placed]: {
    title: "Commander placed",
    help: "Click to move your commander. Press Ready to start the game.",
    button: "Ready",
    enabled: true,
  },
  [Phase.Ready]: {
    title: "Ready",
    help: "Waiting for the game to start.",
    button: "Ready",
    enabled: false,
  },
});

export const OUTSIDE_HINT = "That is outside your start box. Click inside it.";
export const BUILD_LATER_HINT = "You can build once the game has started.";
export const NOT_YET_HINT = "It is not your turn to place yet.";

// On a touch screen the words say tap where they say click.
const forTouch = (text, touch) =>
  touch ? text.replace(/\bClick/g, "Tap").replace(/\bclick/g, "tap") : text;

// Where to click, in the few words a phone's slim card has room for.
export function whereToPlace(box, touch) {
  if (!box) return forTouch("Click on the map", touch);
  const colour = box.color && colourName(box.color);
  return forTouch(colour ? `Click in the ${colour} box` : "Click in your start box", touch);
}

const waitingHelp = (turn) => `Your team places in turns. ${turn} places before you.`;

export function panelWords(phase, touch, turn = null) {
  const words = PANEL[phase];
  const help = phase === Phase.Waiting && turn ? waitingHelp(turn) : words.help;
  return { ...words, title: forTouch(words.title, touch), help: forTouch(help, touch) };
}

export const outsideHint = (touch) => forTouch(OUTSIDE_HINT, touch);
