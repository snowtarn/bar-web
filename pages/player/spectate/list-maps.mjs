// Small map pictures for list rows. A row draws once it nears the screen, and each map's picture
// is loaded and shrunk once, then shared by every row on that map.

import { element } from "../../ui/dom.mjs";

const SIZE = 96; // twice the rows' 48 px picture

// Resolves to null when the map has no picture or loading failed.
export function picturesByMap(load, shrink = shrinkPicture) {
  const loaded = new Map();
  return (map) => {
    if (!loaded.has(map))
      loaded.set(
        map,
        load(map)
          .then((picture) => picture && shrink(picture))
          .catch(() => null),
      );
    return loaded.get(map);
  };
}

function shrinkPicture(picture) {
  const source =
    picture.bitmap ?? new ImageData(new Uint8ClampedArray(picture.data), picture.width);
  const resizeHeight = Math.round((SIZE * picture.height) / picture.width);
  return createImageBitmap(source, { resizeWidth: SIZE, resizeHeight, resizeQuality: "medium" });
}

function draw(canvas, bitmap) {
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext("2d").drawImage(bitmap, 0, 0);
}

export function listMaps(load) {
  const pictureOf = picturesByMap(load);
  const shown = async (canvas) => {
    const bitmap = await pictureOf(canvas.dataset.map);
    if (bitmap) draw(canvas, bitmap);
  };
  const observer = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        if (isIntersecting) shown(target);
        if (isIntersecting || !target.isConnected) observer.unobserve(target);
      }
    },
    { rootMargin: "200px" },
  );
  return (map) => {
    const canvas = element("canvas", { className: "list-map", width: 1, height: 1 });
    canvas.dataset.map = map;
    canvas.setAttribute("aria-hidden", "true");
    observer.observe(canvas);
    return canvas;
  };
}
