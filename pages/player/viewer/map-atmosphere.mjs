// The map's sky and horizon colour: the fog colour of its mapinfo.lua atmosphere table, which the
// engine fades distant ground into and BAR's Map Edge Extension fades the map beyond the edges
// into. A map that sets none leaves the renderer's default.
//   fogColourOf(mapinfoText) -> [r, g, b] (0..1) | null

const FOG_COLOUR = /\bfogColor\s*=\s*\{([^}]*)\}/i;

// The text without Lua line comments (a commented-out colour is not the map's).
const withoutComments = (text) => text.replace(/--[^\n]*/g, "");

export function fogColourOf(mapinfoText) {
  const found = FOG_COLOUR.exec(withoutComments(mapinfoText ?? ""));
  if (!found) return null;
  const parts = found[1].split(",").map((part) => Number.parseFloat(part));
  const colour = parts.slice(0, 3);
  const valid = colour.length === 3 && colour.every((c) => Number.isFinite(c) && c >= 0 && c <= 1);
  return valid ? colour : null;
}
