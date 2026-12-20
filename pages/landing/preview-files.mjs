// The texture previews of a replay (renderer/ts/assets previews.ts), named from its asset list,
// for the landing page to fetch ahead: the watch page draws its first picture with them.

import { previewUrl } from "../../renderer/ts/assets/dist/previews.js";

// What a preview takes, for the fetch-ahead's byte cap: a 512-texel BC3 texture with its levels
// is 350 KB, about 130 KB gzipped (BC1 half that).
export const PREVIEW_BYTES = 130_000;

// `list`: the recording's assets.json; `store`: the content store its files are fetched from.
export function previewFiles(list, store) {
  return list.files
    .map(previewUrl)
    .filter((url) => url !== null)
    .map((url) => ({ url: new URL(url, store).href, bytes: PREVIEW_BYTES }));
}
