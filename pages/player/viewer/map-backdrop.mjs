// What the page shows until the game's first picture: the map's thumbnail behind the canvas
// (the render interface publishes the map only with the first frame). It is fetched and drawn on
// a canvas of its own: the page's policy allows images from its own origin only.

import { allowedAddress } from "../../shared/own-address.mjs";
import { loadingPicture } from "../skirmish/maps.mjs";

// A live battle's map from `thumbs` by the name the online page handed over, else the index entry's thumbnail.
export function backdropAddress({ handover, thumbs, info, index, origins }) {
  if (handover) return loadingPicture(thumbs, { net: { online: { game: handover } } });
  return thumbAddress(info?.thumb, index, origins);
}

// The thumbnail's address by the site's address rule; null when there is none or it is refused.
export function thumbAddress(thumb, index, origins) {
  if (!thumb) return null;
  try {
    return allowedAddress(thumb, index, { origins, what: "the thumbnail" });
  } catch {
    return null;
  }
}

function drawCover(canvas, bitmap) {
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
}

export async function firstFound(addresses, fetchFn = fetch) {
  let last = new Error("no address");
  for (const address of addresses) {
    const response = await fetchFn(address).catch((e) => e);
    if (response?.ok) return response.blob();
    last = response instanceof Error ? response : new Error(`HTTP ${response.status}`);
  }
  throw last;
}

// Puts the picture (the first address that has it) behind `canvas`; returns its remover. A picture that cannot be had leaves the page as it was.
export function showMapBackdrop(canvas, address, fetchFn = fetch) {
  const backdrop = document.createElement("canvas");
  backdrop.className = "map-backdrop";
  canvas.before(backdrop);
  firstFound([address].flat(), fetchFn)
    .then((blob) => createImageBitmap(blob))
    .then((bitmap) => drawCover(backdrop, bitmap))
    .catch((e) => console.warn(`[viewer] the map's thumbnail was not shown: ${e?.message ?? e}`));
  return () => backdrop.remove();
}
