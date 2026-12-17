// A unit's build picture: BAR's unitpics/*.dds (mostly bgra8unorm) as RGBA pixels for a canvas.

export function pictureLevel(dds, size) {
  const face = dds.levels.filter((l) => (l.face ?? 0) === 0);
  const big = face.filter((l) => l.width >= size);
  return big.length > 0 ? big[big.length - 1] : face[0];
}

export function levelRgba(format, level, bcDecoder) {
  if (format === "rgba8unorm")
    return { width: level.width, height: level.height, data: new Uint8ClampedArray(level.data) };
  if (format === "bgra8unorm") return swapRedBlue(level);
  const decode = bcDecoder(format);
  if (!decode) return null;
  const rgba = decode(level);
  return { width: rgba.width, height: rgba.height, data: new Uint8ClampedArray(rgba.data) };
}

function swapRedBlue({ width, height, data }) {
  const out = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < out.length; i += 4) {
    out[i] = data[i + 2];
    out[i + 1] = data[i + 1];
    out[i + 2] = data[i];
    out[i + 3] = data[i + 3];
  }
  return { width, height, data: out };
}
