// Where to look for a close-up: the densest spot of a kind of unit (an army: units
// that move; a base: buildings) or of projectiles in flight (a battle), found on
// a grid of square cells.

const BATTLE_CELL = 600; // world units
const FIELD_CELL = 300;

// points: [{x, z}]; returns the middle of the points in the fullest cell and how
// many there are, or null without points.
export function densestCell(points, cell) {
  const cells = new Map();
  for (const p of points) {
    const key = `${Math.floor(p.x / cell)},${Math.floor(p.z / cell)}`;
    const entry = cells.get(key) ?? { count: 0, x: 0, z: 0 };
    entry.count++;
    entry.x += p.x;
    entry.z += p.z;
    cells.set(key, entry);
  }
  let best = null;
  for (const entry of cells.values()) if (!best || entry.count > best.count) best = entry;
  return best && { x: best.x / best.count, z: best.z / best.count, count: best.count };
}

// How high above the ground (or the water surface) a unit may be and still count
// as on the ground: aircraft are above it.
const ON_GROUND = 40;

// The live units as {x, y, z, def, building, onGround, hasModel}, from the viewer.
export function unitPoints(viewer) {
  const { units } = viewer;
  const points = [];
  for (let i = 0; i < units.count; i++) {
    const id = units.id(i);
    const def = units.def(id);
    const [x, y, z] = units.position(id);
    const info = viewer.unitDefs[def];
    points.push({
      x,
      y,
      z,
      def,
      building: info?.building ?? false,
      onGround: y < Math.max(viewer.groundHeight(x, z), 0) + ON_GROUND,
      hasModel: viewer.hasModel(def),
    });
  }
  return points;
}

// The densest spot of the projectiles in flight at `positions` ([x, y, z] each):
// {x, y, z, count} (y: their mean height there), or null if there are none.
export function battleSpot(positions) {
  const points = positions.map(([x, y, z]) => ({ x, y, z }));
  const spot = densestCell(points, BATTLE_CELL);
  if (!spot) return null;
  const near = points.filter((p) => Math.hypot(p.x - spot.x, p.z - spot.z) < BATTLE_CELL);
  return { ...spot, y: near.reduce((sum, p) => sum + p.y, 0) / near.length };
}

// The live features as {x, y, z, def, team}, from the viewer's copy of the
// feature table; with `wrecks`, only those of a team other than Gaia's (wrecks
// of units; the map's own features belong to Gaia).
export function featurePoints(viewer, wrecks = false) {
  const { features } = viewer;
  const gaia = viewer.teams.find((t) => t.gaia)?.id ?? -1;
  const points = [];
  for (let i = 0; i < features.count; i++) {
    const id = features.id(i);
    const team = features.team(id);
    if (wrecks && team === gaia) continue;
    const [x, y, z] = features.position(id);
    points.push({ x, y, z, def: features.def(id), team });
  }
  return points;
}

// The densest spot of wrecks (else of any features): {x, y, z, count}, or null if there are none.
export function fieldSpot(viewer) {
  const wrecks = featurePoints(viewer, true);
  const points = wrecks.length > 0 ? wrecks : featurePoints(viewer);
  const spot = densestCell(points, FIELD_CELL);
  if (!spot) return null;
  const near = points.filter((p) => Math.hypot(p.x - spot.x, p.z - spot.z) < FIELD_CELL);
  return { ...spot, y: near.reduce((sum, p) => sum + p.y, 0) / near.length };
}
