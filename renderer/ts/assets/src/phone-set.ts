// The phone texture set: a recording's BC (and TGA, PNG) textures made
// again offline in ASTC and ETC2 (tools/replay/src/textures), stored by content hash
// like every other file, and a manifest (phone-textures.json beside the
// recording's assets.json) mapping each original file's hash to its variants.
// A page picks, per texture, the variant the device can sample and points the
// asset list's entry at it; the loaders then read a KTX2 file (ktx2.ts) where
// the original was.
import { FORMAT_INFO, type TextureFormat } from "./texture.ts";

/** What a texture is for, which decides how it is encoded (tools/replay/src/textures/kinds.ts). */
export type TextureKind =
  | "unit"
  | "tiles"
  | "blend-normals"
  | "splat-distribution"
  | "splat-normals"
  | "specular"
  | "minimap"
  | "decal";

/** full: the original's size (at most 8,192 texels a side); half: its next level down. */
export type TextureSize = "full" | "half";

export interface PhoneVariant {
  format: TextureFormat;
  size: TextureSize;
  width: number;
  height: number;
  /** Array layers (the tile pages); 1 for a plain texture. */
  layers: number;
  levels: number;
  /** In the content store, gzipped as every store file. */
  url: string;
  /** As stored (gzip): what a device downloads. */
  bytes: number;
  /** On the GPU, every level. */
  gpuBytes: number;
  /** Peak signal to noise ratio of level 0 against the original's level of that size, per channel (dB). */
  psnr?: number[];
}

export interface PhoneTexture {
  /** The original's path as the asset list has it (for reading; the key is its hash). */
  path: string;
  kind: TextureKind;
  variants: PhoneVariant[];
}

export interface PhoneSet {
  format: "bar-phone-textures";
  version: 1;
  /** The encoders and their versions the variants were made with. */
  encoders: Record<string, string>;
  /** By the original file's hash as the store names it (asset-set.ts urls: pool md5 or sha256). */
  textures: Record<string, PhoneTexture>;
}

/** What the device samples. */
export interface Support {
  bc: boolean;
  astc: boolean;
  etc2: boolean;
}

/**
 * Which textures a page loads: bc (the originals), decode (the originals,
 * decoded where there is no BC), astc or etc2 (that variant where there is
 * one and the device takes it), auto (BC where the device has it, else ASTC,
 * else ETC2, else decoded).
 */
type TexturePath = "bc" | "decode" | "astc" | "etc2" | "auto" | "phone";

/** The textures that make the ground's look (the tile pages are most of a map's download). */
const GROUND_KINDS: readonly TextureKind[] = [
  "tiles",
  "blend-normals",
  "splat-distribution",
  "splat-normals",
  "specular",
];

export interface Choice {
  path: TexturePath;
  size: TextureSize;
  /** What the ground's textures take instead of `path` and `size`. */
  ground?: { path?: TexturePath; size?: TextureSize };
}

/**
 * The kinds taken at full size whatever the choice: the minimap (a few hundred
 * KB more, and the whole far ground is drawn from it: a half minimap is 24
 * elmos a texel on a 12,288-elmo map) and the craters' atlases (stored at a
 * quarter of BAR's size already: many a scar is 128 texels wide).
 */
const FULL_KINDS: readonly TextureKind[] = ["minimap", "decal"];

/**
 * The path and size of `kind` to load: the ground's textures as the choice's
 * `ground` says, the rest at its path and size, FULL_KINDS at full size.
 */
function choiceFor(kind: TextureKind, choice: Choice): { path: TexturePath; size: TextureSize } {
  const own = GROUND_KINDS.includes(kind) ? choice.ground : undefined;
  const size = FULL_KINDS.includes(kind) ? "full" : (own?.size ?? choice.size);
  return { path: own?.path ?? choice.path, size };
}

/** An entry of a recording's asset list (tools/replay/src/encode/asset-set.ts). */
export interface AssetEntry {
  path: string;
  url: string;
  bytes: number;
  group: string;
  /** Set where the entry points at a phone variant instead of the original. */
  variant?: PhoneVariant;
}

export interface AssetList {
  files: AssetEntry[];
  [key: string]: unknown;
}

/** The hash of a store file from its url (`pool/xx/<md5>.gz`, `sha256/xx/<sha256>.gz`). */
export function originalHash(url: string): string {
  const name = url.slice(url.lastIndexOf("/") + 1);
  return name.replace(/\.gz$/, "");
}

/**
 * The compression families to try, best first, for `path` on a device with
 * `support`: auto only without BC, phone (the phone set even where the
 * device has BC, for a smaller footprint) wherever it has them.
 */
export function families(path: TexturePath, support: Support): ("astc" | "etc2")[] {
  if (path === "astc" || path === "etc2") return support[path] ? [path] : [];
  const taken = path === "phone" || (path === "auto" && !support.bc);
  return taken ? (["astc", "etc2"] as const).filter((f) => support[f]) : [];
}

/** The variant of `texture` to load, or null for the original. */
export function chooseVariant(
  texture: PhoneTexture,
  support: Support,
  choice: Choice,
): PhoneVariant | null {
  const { path, size } = choiceFor(texture.kind, choice);
  for (const family of families(path, support)) {
    const fits = texture.variants.filter((v) => FORMAT_INFO[v.format].compression === family);
    const variant = fits.find((v) => v.size === size) ?? fits[0];
    if (variant) return variant;
  }
  return null;
}

/** The path under which a map's minimap variant is listed (its SMF's path plus this). */
export const MINIMAP_SUFFIX = "#minimap";

// The entry of a chosen variant in place of (or, for a minimap, beside) `entry`.
function variantEntry(entry: AssetEntry, kind: TextureKind, variant: PhoneVariant): AssetEntry {
  const path = kind === "minimap" ? `${entry.path}${MINIMAP_SUFFIX}` : entry.path;
  return { path, url: variant.url, bytes: variant.bytes, group: entry.group, variant };
}

/**
 * The asset list with each texture that has a chosen variant pointing at it
 * (a minimap's variant listed beside its SMF), and the variants chosen by path.
 */
export function withPhoneVariants(
  list: AssetList,
  set: PhoneSet,
  support: Support,
  choice: Choice,
): { list: AssetList; chosen: Map<string, PhoneVariant> } {
  const chosen = new Map<string, PhoneVariant>();
  const files: AssetEntry[] = [];
  for (const entry of list.files) {
    const texture = set.textures[originalHash(entry.url)];
    const variant = texture ? chooseVariant(texture, support, choice) : null;
    if (!texture || !variant) {
      files.push(entry);
      continue;
    }
    const replaced = variantEntry(entry, texture.kind, variant);
    if (texture.kind === "minimap") files.push(entry);
    files.push(replaced);
    chosen.set(replaced.path, variant);
  }
  return { list: { ...list, files }, chosen };
}
