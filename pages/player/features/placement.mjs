// Building placement from the data source's "placement" answer: where the engine's GUI would put
// the chosen building, each place tested by the engine. The page draws these, it computes none.
// `snap` is the pointer's own place when BAR snaps an extractor to a spot, else null.

const SQUARE = 8; // elmos (engine SQUARE_SIZE)

const dragText = (def, from, to) =>
  [def, from[0], from[2], to[0], to[2]].map((v) => Math.round(v)).join(" ");

export const placementRequest = (def, from, to) => `placement ${dragText(def, from, to)}`;

export const extractorRequest = (def, ground) =>
  `extractor ${[def, ground[0], ground[2]].map((v) => Math.round(v)).join(" ")}`;

export function placementOf(text) {
  const { def, facing, xsize, zsize, builds, snap = null } = JSON.parse(text);
  return {
    def,
    snap,
    facing,
    xsize,
    zsize,
    builds: builds.map(([x, y, z, buildFacing, test]) => ({ x, y, z, facing: buildFacing, test })),
  };
}

export const buildable = (build) => build.test > 0;

// East and west facings swap x and z.
function halfSizes(build, xsize, zsize) {
  const [x, z] = build.facing % 2 === 1 ? [zsize, xsize] : [xsize, zsize];
  return [(x * SQUARE) / 2, (z * SQUARE) / 2];
}

export function footprintCorners(build, xsize, zsize) {
  const [hx, hz] = halfSizes(build, xsize, zsize);
  return [
    [build.x - hx, build.z - hz],
    [build.x + hx, build.z - hz],
    [build.x + hx, build.z + hz],
    [build.x - hx, build.z + hz],
  ];
}

// The engine's facings: 0 south (+z), 1 east (+x), 2 north (-z), 3 west (-x).
const FRONTS = [
  [0, 1],
  [1, 0],
  [0, -1],
  [-1, 0],
];

export function facingMark(build, xsize, zsize) {
  const [hx, hz] = halfSizes(build, xsize, zsize);
  const [fx, fz] = FRONTS[build.facing % 4];
  const reach = fx !== 0 ? hx : hz; // the centre to the front edge
  const across = Math.min(hx, hz) * 0.5;
  const tip = [build.x + fx * reach, build.z + fz * reach];
  const base = [build.x + fx * reach * 0.4, build.z + fz * reach * 0.4];
  return [
    [base[0] - fz * across, base[1] + fx * across],
    tip,
    [base[0] + fz * across, base[1] - fx * across],
  ];
}
