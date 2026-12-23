// The conformance suite's fixed camera path: views of a dumped frame, given
// relative to the map (target as a fraction of its size, distance as a fraction
// of its width) or to a unit (the frame's unit at `unit`), so the same path
// works on any map; `unit: "posed"` is the unit with the most pieces turned,
// `unit: "battle"` the densest spot of projectiles in
// flight, `unit: "field"` the densest spot of wrecks (else of features),
// `unit: "damaged"` the finished unit with the least health, close enough that
// its health bar is seen: the bar is thin, so the view has a tolerance of its
// own, a tenth of the others' share of differing pixels (without the
// bar 0.14 % of its pixels differ); `unit: "projectile"` the first
// projectile whose weapon names a model (the dump has a rocket, a missile and a
// starburst rocket added: cbb8-shots.json), small on screen too, so with the
// same tolerance (without the model 0.15 % of its pixels differ at distance 90).
// Angles in radians, as OrbitCamera takes them. The viewer keeps its camera's target on the
// ground; `aloft: true` leaves it at the height of the view's subject, a projectile in flight.
export const CAMERA_PATH = [
  { name: "overview", target: [0.5, 0.5], yaw: 0, pitch: 1.0, distance: 1.25 },
  { name: "oblique", target: [0.5, 0.5], yaw: 0.8, pitch: 0.55, distance: 0.7 },
  { name: "low", target: [0.3, 0.7], yaw: -1.2, pitch: 0.25, distance: 0.35 },
  { name: "unit", unit: 0, yaw: 2.0, pitch: 0.8, distance: 400 },
  { name: "model", unit: 0, yaw: 0.6, pitch: 0.5, distance: 120 },
  { name: "pieces", unit: "posed", yaw: -0.7, pitch: 0.45, distance: 110 },
  { name: "battle", unit: "battle", yaw: 1.1, pitch: 0.6, distance: 300, aloft: true },
  { name: "field", unit: "field", yaw: -2.2, pitch: 0.7, distance: 220 },
  {
    name: "projectile",
    unit: "projectile",
    yaw: 0.9,
    pitch: 0.35,
    distance: 60,
    aloft: true,
    tolerance: { meanDifference: 1.5, differingShare: 0.0005 },
  },
  // the units of cbb8-orders.json selected, their orders drawn, around the one
  // with the longest queue; thin lines, so with the damaged view's tolerance
  {
    name: "orders",
    unit: "orders",
    yaw: 0.4,
    pitch: 1.0,
    distance: 700,
    tolerance: { meanDifference: 1.5, differingShare: 0.0005 },
  },
  {
    name: "damaged",
    unit: "damaged",
    yaw: 0.3,
    pitch: 1.0,
    distance: 100,
    tolerance: { meanDifference: 1.5, differingShare: 0.0005 },
  },
  // the "low" view again with the ground's specular texture off (the last view: the
  // page then draws the ground again without the texture, with the lighting's exponent)
  { name: "ground-plain", target: [0.3, 0.7], yaw: -1.2, pitch: 0.25, distance: 0.35, plain: true },
];
// Where the camera of `view` looks from, on a map of width x height world units,
// with unitAt(i) giving a unit's position [x, y, z].
export function cameraFor(view, { width, height }, unitAt) {
  if (view.unit !== undefined) {
    return { target: unitAt(view.unit), yaw: view.yaw, pitch: view.pitch, distance: view.distance };
  }
  const target = [view.target[0] * width, 0, view.target[1] * height];
  return { target, yaw: view.yaw, pitch: view.pitch, distance: view.distance * width };
}
