// Texture previews: a large unit texture's small copy, drawn until the texture itself is in
// (docs/pipeline.md, "Texture previews"). A preview is the DDS file's levels from
// PREVIEW_SIZE down, cut from the file as they are, and stored gzipped beside the content
// store's files at a name made from the original's (previewUrl), so that a page finds it
// from the asset list alone and every recording that uses the texture shares it. The
// publisher makes one for every entry previewUrl names.
import { ddsBytesUpTo } from "./dds.ts";

/** The largest side of a preview's first level. */
export const PREVIEW_SIZE = 512;
/** A texture stored with fewer bytes than this (gzipped) is drawn as it is. */
export const PREVIEW_MIN_BYTES = 256 * 1024;

const PREVIEW_FOLDER = `preview/${PREVIEW_SIZE}/`;

/** An asset list's entry, as far as previews go. */
export interface PreviewSource {
  path: string;
  url: string; // in the content store
  bytes: number; // as stored
  group: string;
}

/** Where the preview of an asset list's entry is in the content store; null: it has none. */
export function previewUrl(entry: PreviewSource): string | null {
  const large = entry.bytes >= PREVIEW_MIN_BYTES;
  const unitDds = entry.group === "models" && entry.path.toLowerCase().endsWith(".dds");
  return large && unitDds ? `${PREVIEW_FOLDER}${entry.url}` : null;
}

/**
 * The preview of a DDS file (its bytes, not gzipped): its levels from PREVIEW_SIZE down; a
 * file that is not a plain 2D DDS texture is its own preview, so that every entry
 * previewUrl names has one.
 */
export function previewOf(dds: Uint8Array): Uint8Array {
  try {
    return ddsBytesUpTo(dds, PREVIEW_SIZE);
  } catch {
    return dds;
  }
}
