// The icon atlas: every icon image the drawn units need, each scaled into
// one square cell of a texture (CELL pixels; ATLAS_CELLS × ATLAS_CELLS cells),
// so all icons are one instanced draw. Images are given once per bitmap path
// (many icon types share one) and scaled here, on the CPU, by averaging the
// source pixels each cell pixel covers, keeping the image's aspect (centred).
//
// Per unit definition it keeps what the icon rule needs (icon-rule.ts): the
// type's size, whether it scales with the unit's radius, whether it is the
// engine's default, the unit's radius (the record's, as the engine's) and the cell
// (-1 while its image is not loaded).

import type { IconTypeInfo, UnitDefInfo } from "../reader/records.ts";
import type { IconShape } from "./icon-rule.ts";

export const CELL = 64;
export const ATLAS_CELLS = 32;
export const ATLAS_SIZE = CELL * ATLAS_CELLS;
/**
 * The atlas's mip levels, down to one pixel a cell: an icon is drawn some ten
 * to forty pixels across, so without them it would be sampled from four texels
 * of 64 and lose its thin outlines, as the engine's own icon atlas (built with
 * its mip levels, CIconHandler::UpdateAtlasData) does not.
 */
export const ATLAS_LEVELS = Math.log2(CELL) + 1;

/** Where icon cell `cell` starts in the atlas, in pixels: [x, y]. */
export function cellOrigin(cell: number): [number, number] {
  return [(cell % ATLAS_CELLS) * CELL, Math.floor(cell / ATLAS_CELLS) * CELL];
}

export interface IconImage {
  width: number;
  height: number;
  data: Uint8Array; // RGBA8, rows top to bottom
}

/** An image scaled into a CELL × CELL RGBA8 cell, its aspect kept, centred. */
export function scaleIntoCell(image: IconImage): Uint8Array {
  const out = new Uint8Array(CELL * CELL * 4);
  const scale = Math.max(image.width, image.height) / CELL;
  const w = image.width / scale;
  const h = image.height / scale;
  const x0 = (CELL - w) / 2;
  const y0 = (CELL - h) / 2;
  for (let y = 0; y < CELL; y++)
    for (let x = 0; x < CELL; x++)
      averageInto(image, out, x, y, (x - x0) * scale, (y - y0) * scale, scale);
  return out;
}

// The average of the source pixels under cell pixel (x, y), which starts at
// source (sx, sy) and is `scale` source pixels across; transparent outside.
function averageInto(
  image: IconImage,
  out: Uint8Array,
  x: number,
  y: number,
  sx: number,
  sy: number,
  scale: number,
): void {
  const sum = [0, 0, 0, 0];
  let n = 0;
  const steps = Math.max(1, Math.ceil(scale));
  for (let j = 0; j < steps; j++)
    for (let i = 0; i < steps; i++) {
      const px = Math.floor(sx + ((i + 0.5) * scale) / steps);
      const py = Math.floor(sy + ((j + 0.5) * scale) / steps);
      n++;
      if (px < 0 || py < 0 || px >= image.width || py >= image.height) continue;
      const at = (py * image.width + px) * 4;
      const a = image.data[at + 3] as number;
      // colour weighted by alpha, so transparent pixels do not darken the edges
      for (let c = 0; c < 3; c++) sum[c] = (sum[c] as number) + (image.data[at + c] as number) * a;
      sum[3] = (sum[3] as number) + a;
    }
  const o = (y * CELL + x) * 4;
  const alpha = sum[3] as number;
  for (let c = 0; c < 3; c++) out[o + c] = alpha > 0 ? Math.round((sum[c] as number) / alpha) : 0;
  out[o + 3] = Math.round(alpha / n);
}

/**
 * A cell's pixels at every mip level, from level 0 (the cell as given, CELL across)
 * down to one pixel: each pixel the mean of the four below it, their colours
 * weighted by their alpha (so that transparent pixels do not darken the edges).
 */
export function cellLevels(pixels: Uint8Array): Uint8Array[] {
  const levels = [pixels];
  for (let side = CELL / 2; side >= 1; side /= 2)
    levels.push(halved(levels[levels.length - 1] as Uint8Array, side));
  return levels;
}

// The level below `above` (2·side across), `side` across.
function halved(above: Uint8Array, side: number): Uint8Array {
  const out = new Uint8Array(side * side * 4);
  const width = side * 2;
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (const [dx, dy] of QUAD) {
        const at = ((2 * y + dy) * width + 2 * x + dx) * 4;
        const w = above[at + 3] as number;
        r += (above[at] as number) * w;
        g += (above[at + 1] as number) * w;
        b += (above[at + 2] as number) * w;
        a += w;
      }
      const o = (y * side + x) * 4;
      if (a > 0) out.set([Math.round(r / a), Math.round(g / a), Math.round(b / a)], o);
      out[o + 3] = Math.round(a / 4);
    }
  return out;
}

const QUAD = [
  [0, 0],
  [1, 0],
  [0, 1],
  [1, 1],
] as const;

export class IconAtlas {
  /** Per unit definition id: its icon's cell, -1 while not loaded. */
  cell = new Int32Array(0);
  /** Per unit definition id: its icon type's shape (null: none). */
  shapes: (IconShape | null)[] = [];
  private types: IconTypeInfo[] = [];
  private typeOfDef = new Int32Array(0);
  private readonly cellOfBitmap = new Map<string, number>();
  private nextCell = 0;

  /** The tables: which type each definition has, and what each type looks like. */
  setTables(types: readonly IconTypeInfo[], defs: readonly UnitDefInfo[]): void {
    this.types = [...types];
    this.typeOfDef = Int32Array.from(defs, (d) =>
      d.present && d.iconType < types.length ? d.iconType : -1,
    );
    this.shapes = defs.map((d, def) => {
      const type = this.types[this.typeOfDef[def] as number];
      if (!type) return null;
      const isDefault = this.typeOfDef[def] === 0;
      return { size: type.size, radiusAdjust: type.radiusAdjust, isDefault, radius: d.radius };
    });
    this.cell = Int32Array.from(
      defs,
      (_, def) => this.cellOfBitmap.get(this.bitmapOf(def) ?? "") ?? -1,
    );
  }

  /** The image path of a definition's icon type, or null. */
  bitmapOf(def: number): string | null {
    const type = this.types[this.typeOfDef[def] ?? -1];
    return type && type.bitmap !== "" ? type.bitmap : null;
  }

  /** The engine's default icon type's image (radar contacts of unknown type), or null. */
  get defaultBitmap(): string | null {
    const bitmap = this.types[0]?.bitmap ?? "";
    return bitmap === "" ? null : bitmap;
  }

  /** Its cell, -1 while not loaded. */
  get defaultCell(): number {
    const bitmap = this.defaultBitmap;
    return bitmap === null ? -1 : (this.cellOfBitmap.get(bitmap) ?? -1);
  }

  /** Images in the atlas. */
  get loaded(): number {
    return this.nextCell;
  }

  /** The cell of a picture, -1 while it is not loaded. */
  cellOf(bitmap: string): number {
    return this.cellOfBitmap.get(bitmap) ?? -1;
  }

  /** Whether the image of `bitmap` is in the atlas already. */
  has(bitmap: string): boolean {
    return this.cellOfBitmap.has(bitmap);
  }

  /**
   * Takes the image of `bitmap`; returns its cell and its pixels scaled into it
   * (for the texture), or null if the atlas is full.
   */
  add(bitmap: string, image: IconImage): { cell: number; pixels: Uint8Array } | null {
    const known = this.cellOfBitmap.get(bitmap);
    if (known !== undefined) return null;
    if (this.nextCell >= ATLAS_CELLS * ATLAS_CELLS) return null;
    const cell = this.nextCell++;
    this.cellOfBitmap.set(bitmap, cell);
    for (let def = 0; def < this.cell.length; def++)
      if (this.bitmapOf(def) === bitmap) this.cell[def] = cell;
    return { cell, pixels: scaleIntoCell(image) };
  }
}
