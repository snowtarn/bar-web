// The quality candidates that the dump view can turn on one
// at a time over the page's quality (try=skyLight,haze,...): each shot is then
// pictured and benched again with it, so that before and after come from the
// same dump, camera and session.

const ON = (effect) => (q) => ({ ...q, effects: { ...q.effects, [effect]: true } });

const CANDIDATES = {
  skyLight: ON("skyLight"),
  haze: ON("haze"),
  waterSky: ON("waterSky"),
  explosionShapes: ON("explosionShapes"),
  groundSpecular: ON("groundSpecular"),
  normalMaps: ON("normalMaps"), // needs the normal maps loaded (normals=1)
  groundNormals: ON("groundNormals"),
  tileAniso16: (q) => ({ ...q, tileAnisotropy: 16 }),
  modelAniso16: (q) => ({ ...q, modelAnisotropy: 16 }),
  blobShadows: (q) => ({ ...q, blobShadows: true }),
  waterWaves: ON("waterWaves"),
  waterRefraction: ON("waterRefraction"),
  craters: (q) => ({ ...q, craters: true }),
};

// "none,haze,skyLight+haze" -> [[], ["haze"], ["skyLight", "haze"]] ("none": a baseline)
export function parseCandidates(text) {
  if (!text) return [];
  return text.split(",").map((item) => {
    if (item === "none") return [];
    const names = item.split("+");
    for (const name of names)
      if (!Object.hasOwn(CANDIDATES, name)) throw new Error(`try: no candidate named ${name}`);
    return names;
  });
}

// The quality with these candidates on.
export function withCandidates(quality, names) {
  return names.reduce((q, name) => CANDIDATES[name](q), quality);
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
