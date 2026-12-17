// Range rings of one look merged as BAR draws them: each ring faint, the outline of their union
// strong (BAR gui_attackrange_gl4.lua, gui_defenserange_gl4.lua). BAR uses a stencil; here the
// outline is each ring's arcs that no other ring covers. A lone ring is only the outline.

const FULL = 2 * Math.PI;
const INNER_ALPHA = 0.16; // of the ring's alpha (BAR: 0.12 against 0.75)
const CROWD = 6; // from this many rings the faint ones dim further
const INNER_WIDTH = 1.25;

function bearing(a, b) {
  const angle = Math.atan2(b.z - a.z, b.x - a.x);
  return angle < 0 ? angle + FULL : angle;
}

// [from, to] may run past 2 pi. Of two equal circles the later is inside, so one stacked ring stays.
function insideArc(a, b, aFirst) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const reach = a.r + b.r;
  if (dx * dx + dz * dz >= reach * reach) return null; // the common case in a spread group
  const d = Math.hypot(dx, dz);
  if (d + a.r <= b.r && !(d + b.r <= a.r && aFirst)) return "all";
  if (d + b.r <= a.r) return null;
  const half = Math.acos(
    Math.max(-1, Math.min(1, (a.r * a.r + d * d - b.r * b.r) / (2 * a.r * d))),
  );
  const middle = bearing(a, b);
  return [middle - half, middle + half];
}

// Covered arcs lie within [-pi, 3 pi).
function uncovered(covered) {
  const parts = covered
    .flatMap(([from, to]) => {
      const start = from < 0 ? from + FULL : from;
      const end = start + (to - from);
      return end > FULL
        ? [
            [start, FULL],
            [0, end - FULL],
          ]
        : [[start, end]];
    })
    .sort((a, b) => a[0] - b[0]);
  const free = [];
  let at = 0;
  for (const [from, to] of parts) {
    if (from > at) free.push([at, from]);
    at = Math.max(at, to);
  }
  if (at < FULL) free.push([at, FULL]);
  return free;
}

function outlineOf(circles, i) {
  const covered = [];
  for (let j = 0; j < circles.length; j++) {
    if (j === i) continue;
    const arc = insideArc(circles[i], circles[j], i < j);
    if (arc === "all") return [];
    if (arc) covered.push(arc);
  }
  return uncovered(covered);
}

// The more rings, the fainter, so a crowd's rings do not hide its units (as BAR does).
function inner(ring, count) {
  const [r, g, b, a] = ring.colour;
  const dim = Math.max(1, count / CROWD);
  return { ...ring, width: INNER_WIDTH, colour: [r, g, b, (a * INNER_ALPHA) / dim] };
}

// BAR's attack range widget keeps the outline 2500 elmos farther than the faint rings.
function outlineFade({ fade, look }) {
  const offset = look?.outlineFadeOffset ?? 0;
  return fade && offset ? fade.map((distance) => distance + offset) : fade;
}

function mergeGroup(rings, positionOf) {
  const circles = rings.map((ring) => ({ ...positionOf(ring), r: ring.radius }));
  const merged = rings.flatMap((ring, i) =>
    outlineOf(circles, i).map((arc) => ({ ...ring, arc, fade: outlineFade(ring) })),
  );
  return rings.length > 1 ? [...merged, ...rings.map((ring) => inner(ring, rings.length))] : merged;
}

// Sensors have no look: they group by colour.
export function mergeRings(rings, positionOf) {
  const groups = new Map();
  for (const ring of rings) {
    const key = ring.look ?? ring.colour;
    groups.set(key, [...(groups.get(key) ?? []), ring]);
  }
  return [...groups.values()].flatMap((group) => mergeGroup(group, positionOf));
}
