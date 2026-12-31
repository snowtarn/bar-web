// The files of what a skirmish shows first, by name and in their order: each side's commander, the
// small previews of its textures, and what the player's commander is likely to build first. They come
// before the map's archive. Asked for once the units are there, each would wait behind the
// megabytes of the map that the host has sent on their way by then.

import { previewName } from "./game-previews.mjs";
import { prefixesOf, prefixOf, texturesOf } from "./sides.mjs";

const COMMANDER = "com";
const BUILT = [
  "mex",
  "win",
  "solar",
  "lab",
  "vp",
  "ap",
  "rad",
  "llt",
  "rl",
  "makr",
  "estor",
  "mstor",
];

const modelOf = (unit) => `objects3d/units/${unit}.s3o`;
const scriptOf = (unit) => `scripts/units/${unit}.cob`;

// What the engine opens as it goes on from a snapshot, which has them not. It stops for each that
// is not there, one after the other.
const OPENED_ON_RESUME = [
  "luaintro/springconfig.lua",
  "luarules/gadgets/include/startbox_utilities.lua",
  "common/lib_spline.lua",
  "common/lib_polygon.lua",
];

// The engine reads a unit's script as the first of its kind is made, and the game stands still until
// it is there: those of what each side makes first.
export function firstOpened(setup) {
  const units = [COMMANDER, ...BUILT];
  const scripts = prefixesOf(setup).flatMap((side) =>
    units.map((unit) => scriptOf(`${side}${unit}`)),
  );
  return [...OPENED_ON_RESUME, ...scripts];
}

// None for a game that tells no sides. A name that a side has not got is no harm.
export function firstModels(setup) {
  const sides = prefixesOf(setup);
  const own = prefixOf(setup.faction);
  return [
    ...sides.map((side) => modelOf(`${side}${COMMANDER}`)),
    ...sides.flatMap(texturesOf).map(previewName),
    ...(own ? BUILT.map((unit) => modelOf(`${own}${unit}`)) : []),
  ];
}
