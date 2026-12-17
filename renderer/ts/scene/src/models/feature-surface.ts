// Which features BAR shades with their second texture and which with its
// fixed surface. BAR's model shader (cus_gl4) sorts features into bins: wrecks
// (names with "_dead" or "_heap", raptor eggs) and a few named PBR features read
// emission, metalness and roughness from tex2 as units do; every other feature
// (trees, rocks, the map's props) is drawn with its "PBR override": emission
// 0.2, metalness 0.1, roughness 0.8 whatever tex2 holds (alpha still from tex2).
// Many tree textures were made for the old engine shader, where tex2's green
// was a reflection strength, so reading them as metalness makes trees shine.
// BAR's list of known trees comes first there (a tree whose name holds "_dead"
// is a tree); without that list a wreck is told by the name ending in "_dead"
// or "_heap", as every unit's wreck is named.

/** A model's surface: read from tex2, or BAR's fixed feature surface. */
export const Surface = { textured: 0, matte: 1 } as const;
export type Surface = (typeof Surface)[keyof typeof Surface];

/** BAR's fixed feature surface: emission, metalness, roughness. */
export const MATTE_SURFACE = [0.2, 0.1, 0.8] as const;

const TEXTURED_FEATURES = [/_dead$/, /_heap$/, /raptor_egg/, /pilha_crystal/];

/** The surface BAR draws feature definition `name` with. */
export function featureSurface(name: string): Surface {
  const lower = name.toLowerCase();
  return TEXTURED_FEATURES.some((pattern) => pattern.test(lower))
    ? Surface.textured
    : Surface.matte;
}
