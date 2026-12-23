// The foam units leave on the water as they move. Tanks and bots that wade: BAR's gadget
// gfx_wade_fx.lua. Ships and hovercraft: their own scripts (scripts/bar_ships_common.h,
// bar_hovercraft_common.h), as the page's table has them. Each ring is laid where the unit was in the frame it is due in and then stays
// (wake-looks.ts), so what shows at a time depends on where units were before it. After a jump in time
// past-wakes.ts plays the frames before it, as far as they are known; before those the wake is laid
// back along the course the unit has in them.
import type { Heightmap } from "../frame/frame-uniforms.ts";
import type { ModelMesh } from "../models/model-mesh.ts";
import type { UnitDefInfo } from "../reader/records.ts";
import { heightAt } from "../terrain/heights.ts";
import type { UnitMirror } from "../units/unit-mirror.ts";
import { type Emitter, UP } from "./particle-systems.ts";
import { hash } from "./random-hash.ts";
import type { ShownSight } from "./sight-watch.ts";
import { WAKE_LOOKS, type WakeEffect, type WakeLook } from "./wake-looks.ts";
import {
  inPicture,
  type PictureView,
  WATER_PARTICLE_CAPACITY,
  type WaterParticles,
} from "./water-particles.ts";

/** When a ship's or a hovercraft's effects are due (write-wake-table.ts has them from its script). */
export type Beat = "steady" | "first" | "second" | "bow" | "rest";

/** Something a unit leaves on the water: BAR's effect, the piece it comes from ("" its middle), when. */
export type Wake = readonly [effect: string, piece: string, beat: Beat];

/** By name, what ships and hovercraft leave; those that leave nothing are in it too: they do not wade. */
export type WakeTable = Readonly<Record<string, readonly Wake[]>>;

/** Effects kept at once; the oldest go first. */
export const WAKE_CAPACITY = 8192;

/** Particles of them drawn at most: the splashes have the rest of the room. */
const WAKE_PARTICLES = WATER_PARTICLE_CAPACITY / 2;

/** Floats per effect laid. */
const FLOATS = 7;
const W = { frame: 0, x: 1, z: 2, look: 3, seed: 4, team: 5, unit: 6 } as const;

const LOOKS: readonly WakeLook[] = Object.values(WAKE_LOOKS);
const lookOf = (effect: string) => Object.keys(WAKE_LOOKS).indexOf(effect);

/** Slower than this (elmos a frame) a unit rests. */
const MOVING = 0.05;
/** The rings of waders, from the smallest footprint to the largest. */
const WADING: readonly WakeEffect[] = [
  "waterwake-tiny",
  "waterwake-small",
  "waterwake-medium",
  "waterwake-large",
  "waterwake-huge",
];
const WADING_PERIOD = 12;
/** A ship bobs once in so many frames, its bow coming down twice, and splashes for so many each time. */
const BOBBING = 72;
const BOW_DOWN = { from: 12, frames: 12 };
/** Ships and hovercraft further than this above the surface are carried, or on land. */
const AFLOAT = 12;
/** Deeper than this below it they are sinking, or submarines. */
const DRAUGHT = 20;
/** Elmos per square of a footprint. */
const SQUARE = 8;

/** Something the units of a definition leave. */
interface Leaves {
  look: number;
  beat: Beat | "wading";
  /** Where the piece is in the model (x, z); its middle until the model is in. */
  x: number;
  z: number;
  /** Deeper than this below the surface the unit is under it. */
  depth: number;
}
/** A place in a unit's model, from above. */
export interface Point {
  readonly x: number;
  readonly z: number;
}
const MIDDLE: Point = { x: 0, z: 0 };
const NOTHING: readonly Leaves[] = [];
const NONE = () => false;

export class Wakes {
  private readonly ring = new Float32Array(WAKE_CAPACITY * FLOATS);
  private written = 0;
  private table: WakeTable | null = null;
  private defs: readonly (UnitDefInfo | undefined)[] = [];
  private leaves: (readonly Leaves[])[] = [];
  /** By definition, once its model is in: where each of its pieces is. */
  private readonly pieces: (ReadonlyMap<string, Point> | undefined)[] = [];
  private readonly heightmap: Heightmap;
  /** Frames read since time last did not follow on. */
  private frames = 0;
  private latest = -1;
  /** Where unit `id` was: x, z. */
  private readonly place = new Float32Array(2);
  private readonly emitter: Emitter = { x: 0, y: 0, z: 0, dir: UP, scale: 1, seed: 0, age: 0 };

  private readonly hasWater: boolean;

  /** hasWater: whether the map's low ground is under water (none leaves anything if not). */
  constructor(heightmap: Heightmap, hasWater = true) {
    this.heightmap = heightmap;
    this.hasWater = hasWater;
  }

  /** What ships and hovercraft leave; no unit leaves anything before. */
  setTable(table: WakeTable): void {
    this.table = table;
    this.match();
  }

  setDefs(defs: readonly (UnitDefInfo | undefined)[]): void {
    this.defs = defs;
    this.match();
  }

  /** Definition `def`'s model is in: where its pieces are at rest. Whether its units leave anything. */
  modelLoaded(def: number, pieces: ReadonlyMap<string, Point>): boolean {
    this.pieces[def] = pieces;
    const leaves = this.leavesOfDef(this.defs[def], def);
    this.leaves[def] = leaves;
    return leaves.length > 0;
  }

  /** Time did not follow on: what was laid goes. */
  restart(): void {
    this.written = 0;
    this.frames = 0;
    this.latest = -1;
  }

  private match(): void {
    this.leaves = this.defs.map((def, id) => this.leavesOfDef(def, id));
  }

  private leavesOfDef(def: UnitDefInfo | undefined, id: number): readonly Leaves[] {
    return def && this.table ? leavesOf(def, this.table, this.pieces[id]) : NOTHING;
  }

  /** Lays what is due since the frame `mirror` held before; `cloaked` says which units are. */
  advance(mirror: UnitMirror, cloaked: (id: number) => boolean): void {
    if (!this.hasWater || mirror.frame === this.latest) return; // published again, as while paused
    this.latest = mirror.frame;
    this.frames++;
    if (this.frames < 2) return; // no unit's speed is known yet
    for (let i = 0; i < mirror.count; i++) {
      const id = mirror.ids[i] as number;
      const leaves = this.leaves[mirror.def[id] as number] ?? NOTHING;
      for (const leaf of leaves) {
        if (leavesNow(mirror, id, leaf, cloaked)) this.lay(mirror, id, leaf);
      }
    }
  }

  // Lays the effects of `leaf` due in the latest frames; first after a jump, all that would still show. The oldest first.
  private lay(mirror: UnitMirror, id: number, leaf: Leaves): void {
    const span = (LOOKS[leaf.look] as WakeLook).span;
    const back = this.frames === 2 ? span : Math.min(mirror.step, span);
    for (let ago = back - 1; ago >= 0; ago--) {
      const frame = mirror.frame - ago;
      if (!isDue(leaf.beat, frame + id)) continue;
      placeAgo(mirror, id, ago, this.place, leaf);
      this.put(frame, id, mirror.team[id] as number, leaf.look);
    }
  }

  private put(frame: number, id: number, team: number, look: number): void {
    const x = this.place[0] as number;
    const z = this.place[1] as number;
    if (heightAt(this.heightmap, x, z) >= 0) return;
    const at = (this.written % WAKE_CAPACITY) * FLOATS;
    this.written++;
    const { ring } = this;
    ring[at + W.frame] = frame;
    ring[at + W.x] = x;
    ring[at + W.z] = z;
    ring[at + W.look] = look;
    ring[at + W.seed] = hash(frame * 7919 + id * 31 + look) & 0xffffff; // exact as a float
    ring[at + W.team] = team;
    ring[at + W.unit] = id;
  }

  /**
   * Adds what shows of them in `view` at simulation time `time`, as far as `sight` does, to `out`; of
   * other teams' units that hide (`hides`) nothing shows, wherever it was laid.
   */
  build(
    time: number,
    sight: Pick<ShownSight, "sees" | "owns">,
    view: PictureView,
    out: WaterParticles,
    hides: (id: number) => boolean = NONE,
  ): void {
    const { ring, emitter } = this;
    const count = Math.min(this.written, WAKE_CAPACITY);
    // the latest first: if there is no room for all, the oldest are left out
    for (let i = 1; i <= count && out.count < WAKE_PARTICLES; i++) {
      const at = ((this.written - i) % WAKE_CAPACITY) * FLOATS;
      const look = LOOKS[ring[at + W.look] as number] as WakeLook;
      const age = time - (ring[at + W.frame] as number);
      if (!(age >= 0 && age < look.span)) continue;
      const x = ring[at + W.x] as number;
      const z = ring[at + W.z] as number;
      if (!inPicture(view, x, z, look.reach, out.leastPixels)) continue;
      const owned = sight.owns(ring[at + W.team] as number);
      if (!owned && (!sight.sees(x, z) || hides(ring[at + W.unit] as number))) continue;
      emitter.x = x;
      emitter.z = z;
      emitter.seed = ring[at + W.seed] as number;
      emitter.age = age;
      out.emit(look.systems, emitter);
    }
  }
}

function leavesOf(
  def: UnitDefInfo,
  table: WakeTable,
  pieces: ReadonlyMap<string, Point> | undefined,
): readonly Leaves[] {
  if (def.building || def.canFly) return NOTHING;
  const name = def.name.toLowerCase().replace(/_scav$/, "");
  if (!Object.hasOwn(table, name)) return [wadingRing(def)];
  return (table[name] as readonly Wake[])
    .map(([effect, piece, beat]) => {
      const { x, z } = pieces?.get(piece) ?? MIDDLE;
      return { look: lookOf(effect), beat, x, z, depth: DRAUGHT };
    })
    .filter(({ look }) => look >= 0);
}

/** Where each piece of a model is at rest, seen from above, by its name. */
export function pieceSpots({
  parents,
  offsets,
  pieceNames,
}: Pick<ModelMesh, "parents" | "offsets" | "pieceNames">): ReadonlyMap<string, Point> {
  const spots: Point[] = [];
  parents.forEach((parent, i) => {
    const { x, z } = spots[parent] ?? MIDDLE; // parents come first
    spots.push({ x: x + (offsets[i * 3] as number), z: z + (offsets[i * 3 + 2] as number) });
  });
  return new Map(pieceNames.map((name, i) => [name, spots[i] as Point]));
}

function wadingRing(def: UnitDefInfo): Leaves {
  const squares = Math.max(def.footprintX, def.footprintZ) / SQUARE;
  const size = Math.min(Math.max(Math.round(squares) - 2, 1), WADING.length) - 1;
  return { look: lookOf(WADING[size] as string), beat: "wading", ...MIDDLE, depth: def.height };
}

// Whether unit `id` is where and doing what `leaf` comes from: built, at the surface and moving, or
// resting. A cloaked ship leaves foam, as in BAR, but only its own side is shown it (build).
function leavesNow(
  mirror: UnitMirror,
  id: number,
  { beat, depth }: Leaves,
  cloaked: (id: number) => boolean,
): boolean {
  const y = mirror.current[id * 4 + 1] as number;
  if (y <= -depth || (mirror.built[id] as number) < 1) return false;
  if (y > (beat === "wading" ? 0 : AFLOAT)) return false;
  if (beat === "wading" && cloaked(id)) return false;
  return moves(mirror, id) === (beat !== "rest");
}

/** Whether an effect of `beat` is due in a unit's frame `n`. */
export function isDue(beat: Beat | "wading", n: number): boolean {
  switch (beat) {
    case "wading":
      return n % WADING_PERIOD === 0;
    case "steady":
      return n % 6 === 0;
    case "first":
      return n % 12 === 0;
    case "second":
      return n % 12 === 6;
    case "rest":
      return n % 54 === 0;
    case "bow": {
      const down = (n % (BOBBING / 2)) - BOW_DOWN.from;
      return down >= 0 && down < BOW_DOWN.frames && down % 2 === 0;
    }
  }
}

function moves({ current, previous, step }: UnitMirror, id: number): boolean {
  const at = id * 4;
  const x = (current[at] as number) - (previous[at] as number);
  const z = (current[at + 2] as number) - (previous[at + 2] as number);
  return x * x + z * z > (MOVING * step) ** 2;
}

/**
 * Where `point` of the model of unit `id` was `ago` frames before the latest, at out[0..1] (x, z): on the way between the two
 * frames known, and before them on the arc it moves on now.
 */
export function placeAgo(
  mirror: UnitMirror,
  id: number,
  ago: number,
  out: Float32Array,
  point: Point = MIDDLE,
): void {
  const { current, previous, step } = mirror;
  const at = id * 4;
  const share = ago / step;
  const turned = turnOf(current[at + 3] as number, previous[at + 3] as number) * share;
  // the arc's chord: shorter than the way, and turned half as far as the unit; along the way itself within a step
  const half = ago > step ? (turned - turned / share) / 2 : 0;
  const chord = share * (Math.abs(half) > 1e-3 ? Math.sin(half) / half : 1);
  const x = ((current[at] as number) - (previous[at] as number)) * chord;
  const z = ((current[at + 2] as number) - (previous[at + 2] as number)) * chord;
  const s = Math.sin(half);
  const c = Math.cos(half);
  const heading = (current[at + 3] as number) - turned;
  const right = Math.cos(heading);
  const front = Math.sin(heading);
  out[0] = (current[at] as number) - (x * c - z * s) + point.x * right + point.z * front;
  out[1] = (current[at + 2] as number) - (x * s + z * c) - point.x * front + point.z * right;
}

/** The turn from heading `now` back to `before`, the short way round. */
function turnOf(now: number, before: number): number {
  const turn = (now - before) % (2 * Math.PI);
  return turn > Math.PI ? turn - 2 * Math.PI : turn < -Math.PI ? turn + 2 * Math.PI : turn;
}
