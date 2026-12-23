// What each texture of a recording is for, and how the phone set encodes it.
// Channels as the shaders read them (docs/renderer.md): a unit's first texture is colour with the team-colour
// mask in alpha, its second emission, metalness, roughness and the alpha test
// (trees' TGA files: colour and the alpha test); tiles, the minimap and the
// blend normals are RGB (BC1, alpha unused); the splat distribution's four
// channels are the four detail textures' weights; the splat detail normals are
// a normal in RGB and, where the map says so, a detail colour in alpha; the
// specular texture is the highlight's colour in RGB and its exponent in alpha;
// the craters' atlases are colour with opacity in alpha, and a normal in RGB
// with the glow in alpha.
import type { TextureFormat, TextureKind } from "../../../../renderer/ts/assets/src/index.ts";
import { DECAL_ATLAS, DECAL_NORMALS } from "../../../../renderer/ts/scene/src/effects/craters.ts";

export interface Plan {
  /** The formats made for the kind, in the order a page prefers them within a family. */
  formats: TextureFormat[];
  /** Alpha is unused (encoded as 1). */
  rgbOnly: boolean;
}

export const PLANS: Record<TextureKind, Plan> = {
  unit: { formats: ["astc-8x8-unorm", "etc2-rgba8unorm"], rgbOnly: false },
  tiles: { formats: ["astc-8x8-unorm", "etc2-rgb8unorm"], rgbOnly: true },
  minimap: { formats: ["astc-8x8-unorm", "etc2-rgb8unorm"], rgbOnly: true },
  "blend-normals": { formats: ["astc-8x8-unorm", "etc2-rgb8unorm"], rgbOnly: true },
  "splat-distribution": { formats: ["astc-8x8-unorm", "etc2-rgba8unorm"], rgbOnly: false },
  "splat-normals": { formats: ["astc-4x4-unorm", "etc2-rgba8unorm"], rgbOnly: false },
  specular: { formats: ["astc-8x8-unorm", "etc2-rgba8unorm"], rgbOnly: false },
  decal: { formats: ["astc-8x8-unorm", "etc2-rgba8unorm"], rgbOnly: false },
};

/** The file names the recording's block gives: its map file and the ground record's textures. */
export interface Names {
  mapFile: string;
  splatDistrTex: string;
  splatDetailNormalTex: string[];
  blendNormalsTex: string;
  specularTex: string;
}

const isImage = (path: string) => /\.(dds|tga|png)$/.test(path);
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The kind of the asset list's file at `path`, or null if the phone set leaves it alone. */
export function kindOf(path: string, names: Names): TextureKind | null {
  if (path.endsWith(".smt")) return "tiles";
  if (same(path, names.mapFile)) return "minimap";
  if (path.startsWith("unittextures/") && isImage(path)) return "unit";
  if (path === DECAL_ATLAS || path === DECAL_NORMALS) return "decal";
  if (!isImage(path)) return null; // a ground file in another format (BMP) the pages cannot read either
  if (same(path, names.splatDistrTex)) return "splat-distribution";
  if (names.splatDetailNormalTex.some((n) => same(path, n))) return "splat-normals";
  if (same(path, names.blendNormalsTex)) return "blend-normals";
  if (same(path, names.specularTex)) return "specular";
  return null;
}
