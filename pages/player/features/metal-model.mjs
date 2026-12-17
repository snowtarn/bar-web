// The map's metal spots: in a skirmish BAR's resource spot finder's, in a replay found in the
// SMF metal map as BAR's finder does (BAR api_resource_spot_finder.lua GetSpotsMetal).
// Rings and values follow BAR gui_metalspots.lua.

export const SQUARE = 16; // elmos per metal map square (Game.metalMapSquareSize)
const SPOT_MAX_VALUE = 15; // gui_metalspots.lua: a spot of more is a metal map, not drawn
const SPOT_MAX_SCALE = 4;

// Squares with metal that touch, diagonally too, form one spot.
function groupFrom(start, size) {
  const { width, height, map } = size;
  const squares = [start];
  const seen = new Set([start]);
  for (let at = 0; at < squares.length; at++) {
    const [x, z] = [squares[at] % width, Math.floor(squares[at] / width)];
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        const [nx, nz] = [x + dx, z + dz];
        const next = nz * width + nx;
        if (nx < 1 || nz < 1 || nx > width - 2 || nz > height - 2) continue; // BAR leaves the edge squares out
        if (map[next] === 0 || seen.has(next)) continue;
        seen.add(next);
        squares.push(next);
      }
  }
  return squares;
}

// A loop, not a spread: a metal map's group can have more squares than a call takes arguments.
function extentOf(squares, width) {
  let [minX, maxX, minZ, maxZ] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const s of squares) {
    const x = (s % width) + 0.5;
    const z = Math.floor(s / width) + 0.5;
    [minX, maxX] = [Math.min(minX, x), Math.max(maxX, x)];
    [minZ, maxZ] = [Math.min(minZ, z), Math.max(maxZ, z)];
  }
  return [minX, maxX, minZ, maxZ];
}

function spotOf(squares, size, maxMetal) {
  const [minX, maxX, minZ, maxZ] = extentOf(squares, size.width);
  const bytes = squares.reduce((sum, s) => sum + size.map[s], 0);
  return {
    x: ((minX + maxX) / 2) * SQUARE,
    z: ((minZ + maxZ) / 2) * SQUARE,
    spanX: (maxX - minX) * SQUARE,
    spanZ: (maxZ - minZ) * SQUARE,
    worth: bytes * maxMetal,
  };
}

// None when a group is larger than an extractor could cover: BAR then takes it for a metal map.
export function findSpots(size, { maxMetal, extractorRadius }) {
  const taken = new Set();
  const spots = [];
  for (let z = 1; z < size.height - 1; z++)
    for (let x = 1; x < size.width - 1; x++) {
      const start = z * size.width + x;
      if (size.map[start] === 0 || taken.has(start)) continue;
      const squares = groupFrom(start, size);
      for (const s of squares) taken.add(s);
      const spot = spotOf(squares, size, maxMetal);
      if (Math.max(spot.spanX, spot.spanZ) > extractorRadius * 6) return [];
      spots.push(spot);
    }
  return spots;
}

// (BAR gui_metalspots.lua CalcSpotScale)
export function spotScale(spot) {
  return 0.77 + (spot.spanX * spot.spanZ) / 10000;
}

// Thousands to one decimal (BAR gui_metalspots.lua valueToText).
export function spotValue(spot) {
  return (Math.round((spot.worth / 1000) * 10) / 10).toFixed(1);
}

// The skirmish data source's answer in this model's shape.
export function spotsOf(answer) {
  if (answer.isMetalMap) return [];
  return answer.spots.map((s) => ({
    x: s.x,
    z: s.z,
    spanX: s.maxX - s.minX,
    spanZ: s.maxZ - s.minZ,
    worth: s.worth,
  }));
}

// (BAR gui_metalspots.lua IsSpotOccupied)
export function occupiedSpots(drawn, points) {
  return drawn.map((spot) =>
    points.some((p) => (p.x - spot.x) ** 2 + (p.z - spot.z) ** 2 <= spot.radius ** 2),
  );
}

export function drawnSpots(spots, extractorRadius) {
  return spots
    .filter((s) => Number(spotValue(s)) > 0.001 && Number(spotValue(s)) < SPOT_MAX_VALUE)
    .filter((s) => spotScale(s) < SPOT_MAX_SCALE)
    .map((s) => ({
      x: s.x,
      z: s.z,
      radius: extractorRadius * 1.2 * spotScale(s),
      text: spotValue(s),
    }));
}

// The render interface carries neither number, so they come from mapinfo.lua; engine defaults else.
export function metalInfoOf(mapinfoText) {
  const number = (name, fallback) => {
    const found = new RegExp(`\\b${name}\\s*=\\s*(-?[\\d.]+)`, "i").exec(mapinfoText ?? "");
    return found ? Number(found[1]) : fallback;
  };
  return { maxMetal: number("maxMetal", 0.02), extractorRadius: number("extractorRadius", 500) };
}
