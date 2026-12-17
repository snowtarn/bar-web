// How the water looks, in the engine's own terms (CMapInfo::ReadWater):
// the sea floor's colour under the water (SMFFragProg.glsl, SMF_WATER_ABSORPTION:
// the base colour, less `absorb` for every elmo of depth, at least the minimum
// colour) and the surface over it (BumpWaterFS.glsl, the water BAR draws: a
// little of the surface colour over what is below, the sky reflected by a
// Fresnel term, the sun's highlight).
//
// The surface colour is the map record's. The rest is the map's own when
// given (Viewer.setWaterLook; the harness reads it from the map's
// mapinfo.lua), else the interface's water record, else FALLBACK_WATER.

export type Vec3 = readonly [number, number, number];

export interface SeaFloor {
  absorb: Vec3; // colour lost per elmo of depth
  base: Vec3; // colour at the surface
  min: Vec3; // colour at most depth
}

export interface WaterLook extends SeaFloor {
  surfaceColour: Vec3;
  surfaceAlpha: number;
  ambientFactor: number;
  specularColour: Vec3;
  specularFactor: number;
  specularPower: number;
  fresnelMin: number;
  fresnelMax: number;
  fresnelPower: number;
}

/**
 * The terms for a map whose own are not known:
 * the sea floor's are the per-channel medians of the five maps the project holds
 * (Full Metal Plate, Greenest Fields, Isidis Crack, Pinewood Derby, Supreme
 * Isthmus; the engine's own defaults are black), the surface's those four of
 * them share (BAR's maps mostly copy one water block); the surface colour is the
 * interface's.
 */
export const FALLBACK_WATER: WaterLook = {
  absorb: [0.03, 0.01, 0.0025],
  base: [0.3, 0.7, 0.6],
  min: [0.0, 0.07, 0.01],
  surfaceColour: [0.75, 0.8, 0.85],
  surfaceAlpha: 0.1,
  ambientFactor: 1.0,
  specularColour: [0.5, 0.5, 0.5],
  specularFactor: 1.4,
  specularPower: 40,
  fresnelMin: 0.08,
  fresnelMax: 1.6,
  fresnelPower: 8,
};

/** The look for a map: its surface colour from the interface, its own other terms if known. */
export function waterLook(surfaceColour: Vec3, own: Partial<WaterLook> | null): WaterLook {
  return { ...FALLBACK_WATER, ...(own ?? {}), surfaceColour };
}

/**
 * The terms of a `waterlook` page parameter, in order (the fields of a map's water in its
 * mapinfo.lua).
 */
export const WATER_LOOK_ORDER = [
  ["absorb", 3],
  ["base", 3],
  ["min", 3],
  ["surfaceAlpha", 1],
  ["ambientFactor", 1],
  ["specularColour", 3],
  ["specularFactor", 1],
  ["specularPower", 1],
  ["fresnelMin", 1],
  ["fresnelMax", 1],
  ["fresnelPower", 1],
] as const;

/** The terms a map sets beyond the surface colour (the interface's water record). */
export type MapTerms = Omit<WaterLook, "surfaceColour">;

/** The map's own terms from a parameter's comma-separated numbers (WATER_LOOK_ORDER). */
export function parseWaterLook(text: string): MapTerms {
  const numbers = text.split(",").map(Number);
  const wanted = WATER_LOOK_ORDER.reduce((n, [, size]) => n + size, 0);
  if (numbers.length !== wanted || numbers.some((x) => !Number.isFinite(x))) {
    throw new Error(`waterlook: ${wanted} numbers expected, not "${text}"`);
  }
  const terms: Record<string, number | number[]> = {};
  let at = 0;
  for (const [name, size] of WATER_LOOK_ORDER) {
    terms[name] = size === 1 ? (numbers[at] as number) : numbers.slice(at, at + size);
    at += size;
  }
  return terms as unknown as MapTerms;
}
