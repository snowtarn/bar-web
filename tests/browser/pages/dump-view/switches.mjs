// The viewer's drawing switches that the dump view can turn off one at a time
// to see what each costs (without=icons,ground,...).

export const SWITCHES = {
  pieces: { get: (v) => v.showPieces, set: (v, on) => (v.showPieces = on) },
  shots: { get: (v) => v.showShots, set: (v, on) => (v.showShots = on) },
  features: { get: (v) => v.showFeatures, set: (v, on) => (v.showFeatures = on) },
  bars: { get: (v) => v.showBars, set: (v, on) => (v.showBars = on) },
  icons: { get: (v) => v.showIcons, set: (v, on) => (v.showIcons = on) },
  builds: { get: (v) => v.showBuilds, set: (v, on) => (v.showBuilds = on) },
  ground: { get: (v) => v.showGround, set: (v, on) => (v.showGround = on) },
  craters: { get: (v) => v.showCraters, set: (v, on) => (v.showCraters = on) },
  edge: { get: (v) => v.showMapEdge, set: (v, on) => (v.showMapEdge = on) },
};

// "none,icons,all" -> [[], ["icons"], [every switch]] ("none": nothing off, a baseline)
export function parseWithout(text) {
  if (!text) return [];
  return text.split(",").map((name) => {
    if (name === "all") return Object.keys(SWITCHES);
    if (name === "none") return [];
    if (!(name in SWITCHES)) throw new Error(`without: no switch named ${name}`);
    return [name];
  });
}

// Runs `work` with the named switches off, then restores them.
export async function withSwitchedOff(viewer, names, work) {
  const before = names.map((name) => SWITCHES[name].get(viewer));
  for (const name of names) SWITCHES[name].set(viewer, false);
  try {
    return await work();
  } finally {
    names.forEach((name, i) => {
      SWITCHES[name].set(viewer, before[i]);
    });
  }
}
