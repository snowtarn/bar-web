// The values an encoder and a decoder hold alike for many entities (unit ids,
// a unit's pieces), a few integer components each, and their prediction: the
// value held plus its last step (things that move or turn keep doing so).
// A value that did not change (or changed by no more than the dead zone) is
// not stored; a changed one is stored as its residual from the prediction. Arrays grow with the largest entity seen.
import { type ArrayPool, UNPOOLED } from "../decode/array-pool.ts";
import { type Quantiser, residual, unresidual } from "./quantise.ts";

const INITIAL_ENTITIES = 256;

export class Predictor {
  readonly components: number;
  private held = new Int32Array(0);
  private step = new Int32Array(0);
  private known = new Uint8Array(0);

  private readonly initial: number;
  private readonly pool: ArrayPool;

  // initialEntities: room before the first growth (the arrays double as needed).
  // pool: where the arrays come from and go back to (growing, release).
  constructor(components: number, initialEntities = INITIAL_ENTITIES, pool = UNPOOLED) {
    this.components = components;
    this.initial = initialEntities;
    this.pool = pool;
  }

  get capacity(): number {
    return this.known.length;
  }

  isKnown(entity: number): boolean {
    return this.known[entity] === 1;
  }

  // The value held (0 for an entity not known).
  value(entity: number, c: number): number {
    return this.held[entity * this.components + c] ?? 0;
  }

  // Whether the component's step is 0 (a value not stored stays as it is).
  isStill(entity: number, c: number): boolean {
    return (this.step[entity * this.components + c] ?? 0) === 0;
  }

  predict(entity: number, c: number): number {
    if (this.known[entity] !== 1) return 0;
    const at = entity * this.components + c;
    return ((this.held[at] as number) + (this.step[at] as number)) | 0;
  }

  // Holds `value` for the component; its step is the change from the value held before.
  hold(entity: number, c: number, value: number): void {
    this.grow(entity);
    const at = entity * this.components + c;
    this.step[at] = this.known[entity] === 1 ? (value - (this.held[at] as number)) | 0 : 0;
    this.held[at] = value;
  }

  // The entity's values are now known (after each of its components was held once).
  markKnown(entity: number): void {
    this.grow(entity);
    this.known[entity] = 1;
  }

  // Stops predicting motion for the entity (its steps to 0).
  still(entity: number): void {
    if (entity >= this.known.length) return;
    this.step.fill(0, entity * this.components, (entity + 1) * this.components);
  }

  forget(entity: number): void {
    if (entity >= this.known.length) return;
    this.known[entity] = 0;
    this.still(entity);
  }

  private grow(entity: number): void {
    if (entity < this.known.length) return;
    let n = Math.max(this.initial, this.known.length);
    while (n <= entity) n *= 2;
    const c = this.components;
    this.held = this.grown(this.held, n * c);
    this.step = this.grown(this.step, n * c);
    this.known = this.grown(this.known, n);
  }

  // Gives the arrays back to the pool; the predictor holds nothing afterwards.
  release(): void {
    for (const a of [this.held, this.step, this.known]) this.pool.give(a);
    this.held = new Int32Array(0);
    this.step = new Int32Array(0);
    this.known = new Uint8Array(0);
  }

  private grown<T extends Int32Array | Uint8Array>(a: T, n: number): T {
    const out = this.pool.take(a.constructor as new (length: number) => T, n);
    out.set(a);
    this.pool.give(a);
    return out;
  }
}

// Encodes one component: null when the value is the one held (or within the
// dead zone of it: the held value stays), else the residual from its
// prediction (the held value plus its last step) to store. A value kept sets
// its step to 0. An entity not known yet holds 0.
export function encodeComponent(
  p: Predictor,
  q: Quantiser,
  entity: number,
  c: number,
  value: number,
  deadZone: number,
): number | null {
  const known = p.isKnown(entity);
  const held = known ? p.value(entity, c) : 0;
  if (Math.abs(residual(q, value, held)) <= (known ? deadZone : 0)) {
    p.hold(entity, c, held);
    return null;
  }
  const r = residual(q, value, p.predict(entity, c));
  p.hold(entity, c, value);
  return r;
}

// Decodes one component from its stored residual, or keeps the value held (null).
export function decodeComponent(
  p: Predictor,
  q: Quantiser,
  entity: number,
  c: number,
  stored: number | null,
): number {
  const held = p.isKnown(entity) ? p.value(entity, c) : 0;
  const value = stored === null ? held : unresidual(q, p.predict(entity, c), stored);
  p.hold(entity, c, value);
  return value;
}
