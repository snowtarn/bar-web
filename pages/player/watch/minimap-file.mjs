// A map's minimap on its own (tools/replay/src/index writes it beside the
// replay index): the nine BC1 levels of the SMF's 1024 x 1024 minimap, one
// after the other, 699,048 bytes. The first picture needs only this of the
// map; the whole map file is 0.9 to 7 MB. The replay's details file names it.

const MINIMAP_SIZE = 1024;
const MINIMAP_MIPS = 9;
const BC1_BLOCK = 4; // pixels per side of a BC1 block
const BC1_BLOCK_BYTES = 8;

// The levels as the SMF reader gives them (renderer/ts/assets TextureLevel).
export function minimapLevels(bytes) {
  const levels = [];
  let at = 0;
  for (let mip = 0; mip < MINIMAP_MIPS; mip++) {
    const size = MINIMAP_SIZE >> mip;
    const rowsPerImage = Math.ceil(size / BC1_BLOCK);
    const bytesPerRow = rowsPerImage * BC1_BLOCK_BYTES;
    const byteLength = bytesPerRow * rowsPerImage;
    if (at + byteLength > bytes.length)
      throw new Error(`the minimap file ends at ${bytes.length} bytes, in level ${mip}`);
    const data = bytes.subarray(at, at + byteLength);
    levels.push({
      face: 0,
      mip,
      width: size,
      height: size,
      offset: at,
      byteLength,
      bytesPerRow,
      rowsPerImage,
      data,
    });
    at += byteLength;
  }
  if (at !== bytes.length)
    throw new Error(`the minimap file has ${bytes.length - at} bytes too many`);
  return levels;
}

export async function fetchMinimap(url, fetchFn = fetch) {
  const response = await fetchFn(url);
  if (!response.ok) throw new Error(`the map's minimap (${url}): HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}
