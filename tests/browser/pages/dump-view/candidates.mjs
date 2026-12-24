// The quality candidates that the dump view can turn on one
// at a time over the page's quality (try=skyLight,haze,...): each shot is then
// pictured and benched again with it, so that before and after come from the
// same dump, camera and session.

import { BLAST_STYLES } from "../../../../renderer/ts/scene/dist/index.js";

const ON = (effect) => (q) => ({ ...q, effects: { ...q.effects, [effect]: true } });
const SHADOW_MAP = (shadowMapSize) => (q) => ({ ...q, shadows: "map", shadowMapSize });

// "blasts-dirt": explosions in that style (blast-styles.ts), over a quality that has them.
const BLASTS = Object.fromEntries(
  Object.keys(BLAST_STYLES).map((style) => [`blasts-${style}`, (q) => ({ ...q, blasts: style })]),
);

const CANDIDATES = {
  ...BLASTS,
  skyLight: ON("skyLight"),
  haze: ON("haze"),
  waterSky: ON("waterSky"),
  explosionShapes: ON("explosionShapes"),
  groundSpecular: ON("groundSpecular"),
  normalMaps: ON("normalMaps"), // needs the normal maps loaded (normals=1)
  groundNormals: ON("groundNormals"),
  tileAniso16: (q) => ({ ...q, tileAnisotropy: 16 }),
  modelAniso16: (q) => ({ ...q, modelAnisotropy: 16 }),
  noShadows: (q) => ({ ...q, shadows: "none" }),
  shadowShapes: (q) => ({ ...q, shadows: "shapes" }),
  shadowMap1024: SHADOW_MAP(1024),
  shadowMap2048: SHADOW_MAP(2048),
  shadowMap4096: SHADOW_MAP(4096),
  waterWaves: ON("waterWaves"),
  waterRefraction: ON("waterRefraction"),
  craters: (q) => ({ ...q, craters: true }),
  lights: (q) => ({ ...q, lightMapSize: 512 }),
  lights1024: (q) => ({ ...q, lightMapSize: 1024 }),
  noGroundShade: (q) => ({ ...q, groundShade: false }),
  classes: (q) => q, // the picture of what each pixel is and whose (dump-view.mjs tryCandidates)
  noLights: (q) => ({ ...q, lightMapSize: 0 }),
};

// "look5": the looks being tried out whose bits are 1 and 4 (Quality.look).
const LOOK = /^look(\d+)$/;
// "levels2": models with levels of detail off by at most 2 pixels ("levels0": as their own model).
const LEVELS = /^levels(\d+(\.\d+)?)$/;
const known = (name) => Object.hasOwn(CANDIDATES, name) || LOOK.test(name) || LEVELS.test(name);

function candidate(name) {
  const levels = LEVELS.exec(name);
  if (levels) return (q) => ({ ...q, levelErrorPixels: Number(levels[1]) });
  return CANDIDATES[name] ?? ((q) => ({ ...q, look: Number(LOOK.exec(name)[1]) }));
}

// "none,haze,skyLight+haze" -> [[], ["haze"], ["skyLight", "haze"]] ("none": a baseline)
export function parseCandidates(text) {
  if (!text) return [];
  return text.split(",").map((item) => {
    if (item === "none") return [];
    const names = item.split("+");
    for (const name of names) if (!known(name)) throw new Error(`try: no candidate named ${name}`);
    return names;
  });
}

// The quality with these candidates on.
export function withCandidates(quality, names) {
  return names.reduce((q, name) => candidate(name)(q), quality);
}

// Runs `work` with the candidates on, then restores the viewer's quality.
export async function withCandidatesOn(viewer, names, work) {
  const before = viewer.quality;
  viewer.setQuality(withCandidates(before, names));
  try {
    return await work();
  } finally {
    viewer.setQuality(before);
  }
}
