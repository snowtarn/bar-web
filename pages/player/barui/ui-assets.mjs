// Loads the textures and fonts BAR's drawn widgets name, each once, from the game's archives.
// Lookups return null until loaded.

import { bcDecoder, readDds } from "../../../renderer/ts/assets/dist/index.js";
import { levelRgba, pictureLevel } from "../ui/unit-picture.mjs";

const PICTURE_PX = 128; // the mip level of a DDS read is at least this wide

// Strips BAR's texture options such as ":l:" or ":lr128,128:".
export function texturePath(name) {
  return name.replace(/^:[^:]*:/, "").replace(/\\/g, "/");
}

const isDds = (path) => /\.dds$/i.test(path);

async function imageOf(bytes, path) {
  if (isDds(path)) {
    const dds = readDds(bytes);
    const rgba = levelRgba(dds.format, pictureLevel(dds, PICTURE_PX), bcDecoder);
    return rgba && new ImageData(rgba.data, rgba.width, rgba.height);
  }
  return createImageBitmap(new Blob([bytes]));
}

const familyOf = (file) => `bar-ui-${file.replace(/[^a-z0-9]/gi, "-")}`;

async function fontFaceOf(bytes, file) {
  const face = new FontFace(familyOf(file), bytes);
  await face.load();
  document.fonts.add(face);
  return face.family;
}

function cache(read, load, onReady) {
  const entries = new Map();
  const start = (key, path) => {
    entries.set(key, null);
    read(path)
      .then((bytes) => (bytes ? load(bytes, path) : null))
      .then((value) => {
        if (!value) return;
        entries.set(key, value);
        onReady();
      })
      .catch((e) => console.warn(`[barui] ${path}: ${e?.message ?? e}`));
  };
  return (key, path) => {
    if (!entries.has(key)) start(key, path);
    return entries.get(key);
  };
}

export function createUiAssets(read, onReady) {
  const textures = cache(read, imageOf, onReady);
  const fonts = cache(read, fontFaceOf, onReady);
  return {
    texture: (name) => textures(name, texturePath(name).toLowerCase()),
    font: (file) => fonts(file, file.toLowerCase()),
  };
}
