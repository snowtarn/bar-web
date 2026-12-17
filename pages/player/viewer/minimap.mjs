// The renderer's map texture from the SMF minimap's BC1 levels: as they are, or
// decoded (decode: one BC1 level to an RGBA level) for a device without BC.
export function minimapTexture(levels, useBc, decode) {
  if (useBc) return { format: "bc1-rgba-unorm", levels };
  return { format: "rgba8unorm", levels: levels.map((level) => decode(level)) };
}
