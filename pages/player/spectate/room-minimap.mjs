// The room's map with the autohost's start boxes. The picture is the data host's thumbnail, else
// the 256 px level of the map's .minimap file, else a plain grid. Thumbnails are fetched and
// decoded here because the page's policy lets it fetch from the data host but not show its images.

import { decodeBc1 } from "../../../renderer/ts/assets/dist/index.js";
import { element } from "../../ui/dom.mjs";
import { mapFileName } from "../data/replay-info.mjs";
import { mapLabel, thumbAddresses } from "../skirmish/maps.mjs";
import { LIVE_CONTENT } from "./relay-client.mjs";
import { teamColour } from "./room-teams.mjs";

const LEVEL_PX = 256;
// The 256 px level follows the 1024 px and the 512 px ones (BC1: half a byte a texel).
const LEVEL_AT = (1024 * 1024) / 2 + (512 * 512) / 2;
const LEVEL_BYTES = (LEVEL_PX * LEVEL_PX) / 2;
const SPAN = 200; // ADDSTARTRECT spans 0 to 200 over the map

export const minimapUrl = (map, base = LIVE_CONTENT) =>
  `${base}maps/${mapFileName(map).replace(/\.sd7$/, "")}.minimap`;

export function levelPicture(bytes) {
  const level = bytes.subarray(0, LEVEL_BYTES);
  if (level.byteLength < LEVEL_BYTES) return null;
  const { width, height, data } = decodeBc1({ width: LEVEL_PX, height: LEVEL_PX, data: level });
  return { width, height, data };
}

// A server that ignores the range gives the whole file, from which the level is cut.
export async function loadPicture(map, fetchPage = globalThis.fetch.bind(globalThis)) {
  try {
    const range = `bytes=${LEVEL_AT}-${LEVEL_AT + LEVEL_BYTES - 1}`;
    const answer = await fetchPage(minimapUrl(map), { headers: { range } });
    if (!answer.ok) return null;
    const bytes = new Uint8Array(await answer.arrayBuffer());
    return levelPicture(answer.status === 206 ? bytes : bytes.subarray(LEVEL_AT));
  } catch {
    return null;
  }
}

async function loadThumb(map, thumbs, fetchPage, decode) {
  for (const address of thumbAddresses(thumbs, { name: map })) {
    const thumb = await thumbFrom(address, fetchPage, decode);
    if (thumb) return thumb;
  }
  return null;
}

async function thumbFrom(address, fetchPage, decode) {
  try {
    const answer = await fetchPage(address);
    if (!answer.ok) return null;
    const bitmap = await decode(await answer.blob());
    return { width: bitmap.width, height: bitmap.height, bitmap };
  } catch {
    return null;
  }
}

export async function pictureOf(map, options = {}) {
  const {
    thumbs,
    fetchPage = globalThis.fetch.bind(globalThis),
    decode = (blob) => createImageBitmap(blob),
  } = options;
  const thumb = thumbs ? await loadThumb(map, thumbs, fetchPage, decode) : null;
  return thumb ?? (await loadPicture(map, fetchPage));
}

function paint(canvas, picture) {
  canvas.width = picture.width;
  canvas.height = picture.height;
  const context = canvas.getContext("2d");
  if (picture.bitmap) return context.drawImage(picture.bitmap, 0, 0);
  const image = new ImageData(new Uint8ClampedArray(picture.data), picture.width, picture.height);
  context.putImageData(image, 0, 0);
}

function boxElement(rect) {
  const box = element("div", { className: "box", textContent: String(rect.ally + 1) });
  const colour = teamColour(rect.ally);
  Object.assign(box.style, {
    left: `${(rect.left / SPAN) * 100}%`,
    top: `${(rect.top / SPAN) * 100}%`,
    width: `${((rect.right - rect.left) / SPAN) * 100}%`,
    height: `${((rect.bottom - rect.top) / SPAN) * 100}%`,
    borderColor: colour,
    background: `${colour}33`,
    color: colour,
  });
  return box;
}

export function mountMinimap(container, load = loadPicture) {
  const canvas = element("canvas", { className: "picture", hidden: true });
  const stand = element("div", { className: "stand" });
  const boxes = element("div", { className: "boxes" });
  const caption = element("p", { className: "map-name" });
  container.replaceChildren(
    element("div", { className: "minimap", ariaLabel: "The map and its start boxes" }, [
      stand,
      canvas,
      boxes,
    ]),
    caption,
  );
  let loaded = null;

  const showPicture = (map) => {
    if (loaded === map) return;
    loaded = map;
    canvas.hidden = true;
    load(map).then((picture) => {
      if (loaded !== map || !picture) return;
      paint(canvas, picture);
      canvas.hidden = false;
    });
  };

  const update = (map, rects) => {
    showPicture(map);
    caption.textContent = mapLabel(map);
    boxes.replaceChildren(...rects.map(boxElement));
  };
  return { update };
}
