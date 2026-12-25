// Texture previews: a large unit texture's small copy, drawn until the texture itself is in
// (docs/pipeline.md, "Texture previews"). A preview is the DDS file's levels from
// PREVIEW_SIZE down, cut from the file as they are (tools/replay publish/previews.ts), and
// stored gzipped beside the content store's files at a name made from the original's
// (previewUrl), so that a page finds it from the asset list alone and every recording that
// uses the texture shares it. The publisher makes one for every entry previewUrl names. This
// module imports nothing, so that the landing page can name previews to fetch ahead.

/** The largest side of a preview's first level. */
export const PREVIEW_SIZE = 512;
/** A texture stored with fewer bytes than this (gzipped) is drawn as it is. */
export const PREVIEW_MIN_BYTES = 256 * 1024;

const PREVIEW_FOLDER = `preview/${PREVIEW_SIZE}/`;

/** Where the preview of the content store's file at `url` is, if it has one. */
export const previewPath = (url: string): string => `${PREVIEW_FOLDER}${url}`;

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
  return large && unitDds ? previewPath(entry.url) : null;
}
