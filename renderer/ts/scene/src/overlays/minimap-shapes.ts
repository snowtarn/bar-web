// Shapes on the minimap, as plain data the backends draw between the map and the unit dots: a
// disc or a box in world coordinates with a fill and an outline. The page says which shapes there
// are (radar and jammer coverage, start boxes, pings: each of its own features); each frame this
// writes where they are, a shape of a unit following the unit.

import type { UnitMirror } from "../units/unit-mirror.ts";
import type { Visibility } from "../units/unit-visibility.ts";
import { placeOf } from "./unit-place.ts";

/**
 * Floats per shape: x, z, half width, half depth (elmos); fill r, g, b, a; outline r, g, b, a;
 * kind (ShapeKind), outline width (CSS pixels), 0, 0.
 */
export const SHAPE_FLOATS = 16;
export const ShapeKind = { Disc: 0, Box: 1 } as const;

type Colour = readonly [number, number, number, number];

/** One shape the page asks for. A disc has radius `rx` (`rz` is the same). */
export interface MinimapShape {
  /** The unit it follows (x and z are then added to its place), or -1 for the fixed place. */
  unit: number;
  kind: (typeof ShapeKind)[keyof typeof ShapeKind];
  x: number;
  z: number;
  /** Half width, or the disc's radius. */
  rx: number;
  /** Half depth (a box). */
  rz: number;
  fill: Colour;
  outline: Colour;
  /** Outline width in CSS pixels. */
  width: number;
}

export class MinimapShapes {
  data = new Float32Array(0);
  count = 0;
  private asked: readonly MinimapShape[] = [];
  private readonly place = new Float32Array(4);

  /** These are the shapes from now on. */
  set(shapes: readonly MinimapShape[]): void {
    this.asked = shapes;
    if (this.data.length < shapes.length * SHAPE_FLOATS)
      this.data = new Float32Array(shapes.length * SHAPE_FLOATS * 2);
  }

  /** Writes the shapes that are in view: a unit's only while it is alive and seen. */
  write(mirror: UnitMirror, visibility: Visibility, alpha: number): void {
    let n = 0;
    for (const shape of this.asked) {
      if (!placeOf(shape, mirror, visibility, alpha, this.place)) continue;
      this.put(n++, shape);
    }
    this.count = n;
  }

  private put(n: number, shape: MinimapShape): void {
    const at = n * SHAPE_FLOATS;
    const d = this.data;
    const followed = shape.unit >= 0;
    d[at] = followed ? (this.place[0] as number) + shape.x : shape.x;
    d[at + 1] = followed ? (this.place[2] as number) + shape.z : shape.z;
    d[at + 2] = shape.rx;
    d[at + 3] = shape.kind === ShapeKind.Disc ? shape.rx : shape.rz;
    d.set(shape.fill, at + 4);
    d.set(shape.outline, at + 8);
    d[at + 12] = shape.kind;
    d[at + 13] = shape.width;
    d[at + 14] = 0;
    d[at + 15] = 0;
  }
}
