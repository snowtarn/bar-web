// The start boxes per map and number of ally teams. Coordinates run 0..200 over the map. A box is
// a rectangle [x1, z1, x2, z2] or a polygon {poly}. The engine gets only the bounding rectangle,
// the game's start box gadget holds players to the polygon.
// Ref: BYAR-Chobby interface_skirmish.lua, mapStartBoxes.lua, game startbox_utilities.lua

import MAP_DATA from "./maps.json" with { type: "json" };
import { base64Json } from "./scenario.mjs";

const SPAN = 200;

// maps-metadata's two-point poly is a rectangle.
function boxOf({ poly }) {
  if (poly.length === 2) return [poly[0].x, poly[0].y, poly[1].x, poly[1].y];
  return {
    poly: poly.map(({ x, y, strength }) => (strength === undefined ? [x, y] : [x, y, strength])),
  };
}

const arrangementsOf = (set) =>
  Object.fromEntries(
    Object.entries(set).map(([teams, { startboxes, maxPlayersPerStartbox }]) => [
      teams,
      { boxes: startboxes.map(boxOf), perBox: maxPlayersPerStartbox },
    ]),
  );

// Box i is ally team i's.
export const MAP_BOXES = Object.freeze(
  Object.fromEntries(
    MAP_DATA.filter((m) => m.startboxesSet).map((m) => [m.name, arrangementsOf(m.startboxesSet)]),
  ),
);

export const arrangementOf = (mapName, allyTeams) => MAP_BOXES[mapName]?.[allyTeams] ?? null;

// A map the table lacks takes any. Overfull boxes are allowed, for uneven teams.
export function hasBoxesFor(mapName, count) {
  return !(mapName in MAP_BOXES) || arrangementOf(mapName, count) !== null;
}

// Stricter than hasBoxesFor: every team must also fit its box.
export function takesTeams(mapName, sizes) {
  if (!(mapName in MAP_BOXES)) return true;
  const arrangement = arrangementOf(mapName, sizes.length);
  return arrangement !== null && sizes.every((size) => size <= arrangement.perBox);
}

// "8v8", "4 teams of 2" or "8-way free for all". null when the map takes any.
export function mostPlayers(mapName) {
  const entries = Object.entries(MAP_BOXES[mapName] ?? {}).map(([teams, { perBox }]) => ({
    teams: Number(teams),
    perBox,
  }));
  if (entries.length === 0) return null;
  const { teams, perBox } = entries.reduce((a, b) =>
    b.teams * b.perBox > a.teams * a.perBox ? b : a,
  );
  if (teams === 2) return `${perBox}v${perBox}`;
  return perBox === 1 ? `${teams}-way free for all` : `${teams} teams of ${perBox}`;
}

export function capacityText(mapName) {
  const parts = Object.entries(MAP_BOXES[mapName] ?? {}).map(([teams, { perBox }]) =>
    perBox === 1 ? `${teams} teams of 1` : `${teams} teams of up to ${perBox} players`,
  );
  return parts.length > 0 ? parts.join(", or ") : "any teams";
}

const isPolygon = (box) => !Array.isArray(box);

export function boundsOf(box) {
  if (!isPolygon(box)) return box;
  const xs = box.poly.map(([x]) => x);
  const zs = box.poly.map(([, z]) => z);
  return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
}

export function outlineOf(box) {
  if (isPolygon(box)) return box.poly.map(([x, z]) => [x, z]);
  const [x1, z1, x2, z2] = box;
  return [
    [x1, z1],
    [x2, z1],
    [x2, z2],
    [x1, z2],
  ];
}

// The engine knows only rectangles, as fractions of the map.
export function startRectEntries(box) {
  const [x1, z1, x2, z2] = boundsOf(box);
  return [
    `startrectleft=${x1 / SPAN}`,
    `startrecttop=${z1 / SPAN}`,
    `startrectright=${x2 / SPAN}`,
    `startrectbottom=${z2 / SPAN}`,
  ];
}

function modoptionPoly(box) {
  if (!isPolygon(box)) {
    const [x1, y1, x2, y2] = box;
    return [
      { x: x1, y: y1 },
      { x: x2, y: y2 },
    ];
  }
  return box.poly.map(([x, y, strength]) =>
    strength === undefined ? { x, y } : { x, y, strength },
  );
}

// The `mapmetadata_startboxes_set` modoption as base64 JSON. The game's decoder takes it without
// zlib. Ref: game modoption_payload.lua
export function startBoxesModoption({ boxes, perBox }) {
  const arrangement = {
    startboxes: boxes.map((box) => ({ poly: modoptionPoly(box) })),
    maxPlayersPerStartbox: perBox,
  };
  return base64Json({ [boxes.length]: arrangement });
}
