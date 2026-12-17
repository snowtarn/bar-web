// Plasma shields as BAR's shield effects gadget shows them (BAR gfx_unit_shield_effects.lua): a
// sphere tinted from full charge's pale yellow to empty's brown, with a rim, and a flash when a
// hit takes charge away.

const FULL = [0.99, 0.99, 0.9]; // the gadget's colormap1, at full charge
const EMPTY = [0.6, 0.3, 0.09]; // and at none
export const FLASH_MS = 600;
const HIT_MIN = 0.003; // a drop in charge, as a fraction of the capacity, that is a hit (not noise)
const DIRECTIONS = 16;

export function shieldColour(charge) {
  return FULL.map((full, i) => (EMPTY[i] ?? 0) + charge * (full - (EMPTY[i] ?? 0)));
}

// A shield whose charge fell since the last answer is hit now.
export function noteHits(seen, shields, now) {
  const next = new Map();
  for (const { id, charge } of shields) {
    const before = seen.get(id);
    const hit = before && before.charge - charge > HIT_MIN;
    next.set(id, { charge, hitAt: hit ? now : (before?.hitAt ?? Number.NEGATIVE_INFINITY) });
  }
  return next;
}

export function flashOf(hitAt, now) {
  return Math.max(0, 1 - (now - hitAt) / FLASH_MS);
}

// The longest the radius reaches on the screen, over the directions round the centre.
export function screenRadius(project, [x, y, z], radius) {
  const middle = project([x, y, z]);
  if (!middle) return null;
  let longest = 0;
  for (let i = 0; i < DIRECTIONS; i++) {
    const angle = (2 * Math.PI * i) / DIRECTIONS;
    const edge = project([x + radius * Math.cos(angle), y, z + radius * Math.sin(angle)]);
    if (edge) longest = Math.max(longest, Math.hypot(edge[0] - middle[0], edge[1] - middle[1]));
  }
  return longest > 0 ? longest : null;
}

// 0 if the sphere does not reach the ground.
export function groundRadius(radius, height) {
  return height >= radius ? 0 : Math.sqrt(radius * radius - height * height);
}
