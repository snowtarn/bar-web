// The selected units' orders as line segments the backends draw: from
// each unit's middle through each target of its queue in order, each segment
// in the colour of the order it leads to (as BAR's queue drawing), with a mark
// at each target: the order's picture (order-pictures.ts; a small ring until it is
// loaded), a circle around an area, the building's footprint for a build. Written every drawn frame (the unit and
// targets that are units move between simulation frames) into an array
// allocated once. With many units each queue is cut shorter (thinned), so the
// segments stay within the capacity.
import { ORDER_COLOURS } from "./command-kinds.ts";
import { OrderPictures } from "./order-pictures.ts";
import type { OrderQueue } from "./order-queue.ts";
import { Target } from "./order-queue.ts";

/** Floats per segment: a (x, y, z), width (pixels), b (x, y, z), dashed (1 or 0), colour (r, g, b, a). */
export const SEGMENT_FLOATS = 12;
export const ORDER_SEGMENTS = 8192;
const CIRCLE_SEGMENTS = 24;
const RING_SEGMENTS = 10;
const MARK_PIXELS = 6; // a ring's radius on screen
const LINE_PIXELS = 2; // BAR's queuedLineWidth
const MARK_LINE_PIXELS = 1.5;
const LIFT = 3; // elmos above a target place, as the engine draws them
const MIN_PER_UNIT = 4; // orders drawn of each queue, however many units

/** What the lines are drawn from: places of units, features and marks, by the frame's rules. */
export interface OrderWorld {
  /** Whose orders are shown (the team view's rule); the unit's middle into out[0..3). */
  ownerAt(id: number, out: Float32Array): boolean;
  /** A target unit's middle, if it is shown as a target. */
  unitAt(id: number, out: Float32Array): boolean;
  /** A feature's place, if it exists. */
  featureAt(id: number, out: Float32Array): boolean;
  /** Half the footprint of unit definition `def` along x and z (facing 0). */
  footprint(def: number, out: Float32Array): void;
  /** The radius in world units of `pixels` on the screen at point p (x, y, z), into p[3]. */
  markRadius(p: Float32Array, pixels: number): void;
  /** Moves point p (x, y, z) down and to the right on the screen, p[3] pixels each. */
  moveOnScreen(p: Float32Array): void;
}

export interface QueueSource {
  readonly size: number;
  idAt(i: number): number;
  queueOf(id: number): OrderQueue | null;
}

export class OrderLines {
  readonly data = new Float32Array(ORDER_SEGMENTS * SEGMENT_FLOATS);
  count = 0;
  /** The orders' pictures, drawn over the lines. */
  readonly pictures = new OrderPictures();
  /** Pixels per CSS pixel (the lines' widths are in CSS pixels). */
  pixelRatio = 1;
  private readonly from = new Float32Array(3);
  private readonly to = new Float32Array(3);
  private readonly half = new Float32Array(2);
  private readonly centre = new Float32Array(4); // a mark's x, y, z, radius
  private readonly ends = new Float32Array(6); // an edge's two ends

  /** This frame's segments for the units of `units` with a queue. */
  build(units: QueueSource, world: OrderWorld): void {
    this.clear();
    const perUnit = Math.max(
      MIN_PER_UNIT,
      Math.floor(ORDER_SEGMENTS / 64 / Math.max(1, units.size)),
    );
    for (let i = 0; i < units.size; i++) {
      const id = units.idAt(i);
      const queue = units.queueOf(id);
      if (queue && world.ownerAt(id, this.from)) this.addQueue(queue, perUnit, world);
    }
  }

  /** Nothing is drawn. */
  clear(): void {
    this.count = 0;
    this.pictures.clear(this.pixelRatio);
  }

  private addQueue(queue: OrderQueue, limit: number, world: OrderWorld): void {
    const n = Math.min(queue.count, limit);
    for (let k = 0; k < n; k++) {
      if (!this.targetOf(queue, k, world)) continue;
      const kind = queue.kind[k] as number;
      this.segment(this.from, this.to, kind, LINE_PIXELS, 1);
      this.mark(queue, k, kind, world);
      this.from.set(this.to);
    }
  }

  // Order k's target into `to`; false if it is not shown.
  private targetOf(queue: OrderQueue, k: number, world: OrderWorld): boolean {
    const target = queue.target[k] as number;
    if (target === Target.Unit) return world.unitAt(queue.ref[k] as number, this.to);
    if (target === Target.Feature) return world.featureAt(queue.ref[k] as number, this.to);
    const p = queue.place;
    this.to[0] = p[k * 4] as number;
    this.to[1] = (p[k * 4 + 1] as number) + LIFT;
    this.to[2] = p[k * 4 + 2] as number;
    return true;
  }

  // Values pass through typed arrays, not as arguments: a number passed to a
  // call V8 does not inline is put on the heap.
  private mark(queue: OrderQueue, k: number, kind: number, world: OrderWorld): void {
    const target = queue.target[k] as number;
    const c = this.centre;
    c.set(this.to);
    if (target === Target.Build) {
      this.footprint(queue, k, kind, world);
      return;
    }
    if (target === Target.Area) {
      c[3] = queue.place[k * 4 + 3] as number;
      this.circle(kind, CIRCLE_SEGMENTS);
    }
    if (this.pictures.add(kind, c, world.moveOnScreen)) return;
    if (target === Target.Area) return;
    world.markRadius(c, MARK_PIXELS);
    this.circle(kind, RING_SEGMENTS);
  }

  private footprint(queue: OrderQueue, k: number, kind: number, world: OrderWorld): void {
    world.footprint(queue.ref[k] as number, this.half);
    const turned = ((queue.facing[k] as number) & 1) === 1;
    const c = this.centre;
    const hx = (turned ? this.half[1] : this.half[0]) as number;
    const hz = (turned ? this.half[0] : this.half[1]) as number;
    for (let side = 0; side < 4; side++) {
      const e = this.ends;
      e[0] = (c[0] as number) + (side === 1 || side === 2 ? hx : -hx);
      e[2] = (c[2] as number) + (side >= 2 ? hz : -hz);
      e[3] = (c[0] as number) + (side === 0 || side === 1 ? hx : -hx);
      e[5] = (c[2] as number) + (side === 0 || side === 3 ? -hz : hz);
      e[1] = c[1] as number;
      e[4] = c[1] as number;
      this.edge(kind);
    }
  }

  // A circle of `segments` edges around this.centre (x, y, z, radius).
  private circle(kind: number, segments: number): void {
    const c = this.centre;
    const e = this.ends;
    for (let s = 0; s < segments; s++) {
      const a = (s / segments) * 2 * Math.PI;
      const b = ((s + 1) / segments) * 2 * Math.PI;
      e[0] = (c[0] as number) + Math.cos(a) * (c[3] as number);
      e[1] = c[1] as number;
      e[2] = (c[2] as number) + Math.sin(a) * (c[3] as number);
      e[3] = (c[0] as number) + Math.cos(b) * (c[3] as number);
      e[4] = c[1] as number;
      e[5] = (c[2] as number) + Math.sin(b) * (c[3] as number);
      this.edge(kind);
    }
  }

  // The edge in this.ends, solid and thin.
  private edge(kind: number): void {
    if (this.count >= ORDER_SEGMENTS) return;
    const o = this.count++ * SEGMENT_FLOATS;
    const d = this.data;
    const e = this.ends;
    for (let k = 0; k < 3; k++) {
      d[o + k] = e[k] as number;
      d[o + 4 + k] = e[3 + k] as number;
    }
    d[o + 3] = MARK_LINE_PIXELS * this.pixelRatio;
    d[o + 7] = 0;
    this.colour(o, kind);
  }

  private segment(
    a: Float32Array,
    b: Float32Array,
    kind: number,
    pixels: number,
    dashed: number,
  ): void {
    if (this.count >= ORDER_SEGMENTS) return;
    const o = this.count++ * SEGMENT_FLOATS;
    const d = this.data;
    for (let k = 0; k < 3; k++) {
      d[o + k] = a[k] as number;
      d[o + 4 + k] = b[k] as number;
    }
    d[o + 3] = pixels * this.pixelRatio;
    d[o + 7] = dashed;
    this.colour(o, kind);
  }

  private colour(o: number, kind: number): void {
    for (let c = 0; c < 4; c++) this.data[o + 8 + c] = ORDER_COLOURS[kind * 4 + c] as number;
  }
}
