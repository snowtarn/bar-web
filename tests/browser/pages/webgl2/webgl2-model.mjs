// The comparison page's plain parts (webgl2.mjs): which passes are drawn, the
// class pictures compared, a camera copied from one viewer to the other.

/** Every pass the page can switch on beyond the ground (the minimap) and the units. */
export const ALL_PASSES = [
  "ground",
  "features",
  "icons",
  "shots",
  "bars",
  "builds",
  "rings",
  "minimap",
  "fog",
];

/** The passes named in `passes=A-B-...` (null or "all": every one; "none": none). */
export function passesOf(text) {
  if (text === null || text === undefined || text === "all") return new Set(ALL_PASSES);
  if (text === "none" || text === "") return new Set();
  const names = text.split("-");
  const unknown = names.filter((n) => !ALL_PASSES.includes(n));
  if (unknown.length > 0) throw new Error(`unknown passes: ${unknown.join(", ")}`);
  return new Set(names);
}

/**
 * Two class pictures ({data: RGBA, width, height}) compared exactly in their
 * class (red) and team (green): the share of pixels that differ, and the
 * classes of those pixels on each side (red value: pixels).
 */
export function classesAgree(a, b) {
  if (a.width !== b.width || a.height !== b.height) return { sizeMismatch: true };
  const pixels = a.width * a.height;
  let differing = 0;
  const kinds = {};
  for (let i = 0; i < pixels; i++) {
    const p = i * 4;
    if (a.data[p] === b.data[p] && a.data[p + 1] === b.data[p + 1]) continue;
    differing++;
    const key = `${a.data[p]}/${b.data[p]}`;
    kinds[key] = (kinds[key] ?? 0) + 1;
  }
  return { differingShare: Math.round((differing / pixels) * 1e6) / 1e6, differing: kinds };
}

/** Sets camera `to` as camera `from` (an OrbitCamera's target, angles and distance). */
export function sameCamera(from, to) {
  to.target.set(from.target);
  Object.assign(to, { yaw: from.yaw, pitch: from.pitch, distance: from.distance });
}
