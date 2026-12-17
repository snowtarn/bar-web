// The WebGL2 frame's draw passes by name, in drawing order (backend/backend.ts draw),
// so that a page can leave some out: on a device without a GPU timer, the
// frame time with and without a pass is how its cost is measured.

export const PASSES = [
  "ground",
  "edge",
  "sky",
  "craters",
  "features",
  "featureShapes",
  "rings",
  "ranges",
  "blobs",
  "units",
  "projectileModels",
  "unitShapes",
  "water",
  "ghosts",
  "shots",
  "clouds",
  "builds",
  "orders",
  "icons",
  "bars",
  "minimap",
] as const;

export type PassName = (typeof PASSES)[number];

/** The passes in a comma-separated list (null or "": none); throws on a name that is not a pass. */
export function passSet(list: string | null): ReadonlySet<PassName> {
  const names = (list ?? "")
    .split(",")
    .map((name) => name.trim())
    .filter((name) => name !== "");
  return new Set(names.map(passName));
}

function passName(name: string): PassName {
  const pass = PASSES.find((p) => p === name);
  if (!pass) throw new Error(`${name} is not a pass (${PASSES.join(", ")})`);
  return pass;
}
