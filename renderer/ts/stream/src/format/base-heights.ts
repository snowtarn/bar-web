// The heightmap in a header's base patches (the block before the first frame): where the
// block's header says it is, its heights, and the patches without it or with other heights.
// A recording with height files (heights.ts) has a header without it.
import { HeaderField } from "../block/block-layout.ts";
import type { Patch } from "../block/block-writer.ts";
import type { TerrainBase } from "../tracks/terrain-track.ts";

/** The heightmap's place in the block: its byte offset and size in vertices. */
export interface HeightmapPlace {
  offset: number;
  width: number;
  height: number;
}

const bytesOf = (h: HeightmapPlace) => h.width * h.height * 4;

/** Where the block's header patch says the heightmap is; null without that patch. */
export function heightmapPlace(base: Patch[]): HeightmapPlace | null {
  const header = base.find((p) => p.offset === 0);
  if (!header || header.bytes.length < HeaderField.bytes) return null;
  const view = new DataView(header.bytes.buffer, header.bytes.byteOffset);
  const word = (field: number) => view.getUint32(field, true);
  return {
    offset: word(HeaderField.heightmapOffset),
    width: word(HeaderField.heightmapWidth),
    height: word(HeaderField.heightmapHeight),
  };
}

// The patch holding all of the heightmap, if one does.
function holderOf(base: Patch[], h: HeightmapPlace): Patch | undefined {
  return base.find(
    (p) => p.offset <= h.offset && h.offset + bytesOf(h) <= p.offset + p.bytes.length,
  );
}

/** The heights in the base patches (as float32 bits); null when they hold none. */
export function baseHeights(base: Patch[]): TerrainBase | null {
  const h = heightmapPlace(base);
  const holder = h && holderOf(base, h);
  if (!h || !holder) return null;
  const at = h.offset - holder.offset;
  const copy = new Uint8Array(bytesOf(h)); // patches may be unaligned views (or Node buffers)
  copy.set(holder.bytes.subarray(at, at + copy.length));
  return { heights: new Uint32Array(copy.buffer), width: h.width, height: h.height };
}

/** The base patches without the heightmap's bytes (a patch around them is cut in two). */
export function withoutHeights(base: Patch[]): Patch[] {
  const h = heightmapPlace(base);
  const holder = h && holderOf(base, h);
  if (!h || !holder) return base;
  const start = h.offset - holder.offset;
  const end = start + bytesOf(h);
  const parts = [
    { offset: holder.offset, bytes: holder.bytes.subarray(0, start) },
    { offset: h.offset + bytesOf(h), bytes: holder.bytes.subarray(end) },
  ].filter((p) => p.bytes.length > 0);
  return base.flatMap((p) => (p === holder ? parts : [p]));
}

/** The base patches with `heights` (one per vertex of the heightmap) as the heightmap's. */
export function withHeights(base: Patch[], heights: Float32Array): Patch[] {
  const h = heightmapPlace(base);
  if (!h) throw new Error("a base without the block's header");
  if (heights.length !== h.width * h.height)
    throw new Error(`${heights.length} heights for a heightmap of ${h.width} x ${h.height}`);
  const bytes = new Uint8Array(heights.buffer, heights.byteOffset, heights.byteLength);
  return [...withoutHeights(base), { offset: h.offset, bytes }];
}
