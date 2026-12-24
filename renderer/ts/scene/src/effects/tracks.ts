// The marks units leave on the ground as they move (a look being tried out, Quality.look; BAR has
// none of its own): two bands behind a vehicle, footprints behind a bot. A mark is laid from where the
// unit laid its last one to where it is, once that is far enough, and fades with its age. So what
// shows at a time depends on where units were before it: after a jump past-wakes.ts lays them again
// from the frames before it, as far as they are known. Drawn by webgpu's ground-contact.wgsl.
import type { Heightmap } from "../frame/frame-uniforms.ts";
import { Discs } from "../overlays/discs.ts";
import { PLATE_FLOATS } from "../overlays/ground-plates.ts";
import type { UnitDefInfo } from "../reader/records.ts";
import { heightAt } from "../terrain/heights.ts";
import { BOX_FLOATS, type DefShapes } from "../units/unit-batches.ts";
import type { UnitMirror } from "../units/unit-mirror.ts";
import type { ShownSight } from "./sight-watch.ts";
import type { WakeTable } from "./wakes.ts";
import { inPicture, type PictureView } from "./water-particles.ts";

/** Marks kept at once; the oldest go first. */
export const TRACK_CAPACITY = 8192;
/** How long a mark shows, in frames: it fades out over this. */
export const TRACK_SPAN = 1200;
/** Smaller than this many pixels a mark is left out. */
const LEAST_PIXELS = 3;
/** The kinds of ground-contact.wgsl after a unit (0) and a building (1). */
const Kind = { bands: 2, feet: 3 } as const;
/** A mark's length over its unit's width, its least and most (elmos); further apart than FAR a unit was moved. */
const LENGTH = { share: 0.9, least: 12, most: 48 } as const;
const FAR = 200;
/** How far above the ground a unit still touches it. */
const TOUCHES = 6;
const LEGS = /leg|foot|feet|thigh|shin|knee|toe/i;

const FLOATS = 9;
const M = { frame: 0, x: 1, z: 2, dirX: 3, dirZ: 4, half: 5, along: 6, def: 7, team: 8 } as const;
/** Per unit: where its last mark ends, how far it had gone there (-1: no mark yet). */
const LAST = 3;

/** What a definition's units leave. */
interface Leaves {
  half: number;
  length: number;
  kind: number;
}

export class Tracks extends Discs {
  private readonly ring = new Float32Array(TRACK_CAPACITY * FLOATS);
  private written = 0;
  private last = new Float32Array(0);
  private defs: readonly (UnitDefInfo | undefined)[] = [];
  private leaves: (Leaves | null)[] = [];
  private readonly legged = new Map<number, boolean>();
  private afloat: WakeTable = {};
  private readonly shapes: DefShapes;
  private readonly heightmap: Heightmap;
  private readonly hasWater: boolean;
  /** Whether units leave any. */
  on = false;

  constructor(shapes: DefShapes, heightmap: Heightmap, hasWater: boolean) {
    super(PLATE_FLOATS, TRACK_CAPACITY);
    this.shapes = shapes;
    this.heightmap = heightmap;
    this.hasWater = hasWater;
  }

  setDefs(defs: readonly (UnitDefInfo | undefined)[]): void {
    this.defs = defs;
    this.match();
  }

  /** The table of wakes names the ships and hovercraft: those leave no marks. */
  setAfloat(table: WakeTable): void {
    this.afloat = table;
    this.match();
  }

  /** Definition `def`'s model is in: whether it has legs, and its box. */
  modelLoaded(def: number, pieceNames: readonly string[]): void {
    this.legged.set(
      def,
      pieceNames.some((name) => LEGS.test(name)),
    );
    this.leaves[def] = this.leavesOf(def);
  }

  /** Time did not follow on: the marks go. */
  restart(): void {
    this.written = 0;
    this.last.fill(-1);
  }

  /** Lays the marks due in the frame `mirror` holds; `cloaked` says which units are. */
  advance(mirror: UnitMirror, cloaked: (id: number) => boolean): void {
    if (!this.on) return;
    for (let i = 0; i < mirror.count; i++) {
      const id = mirror.ids[i] as number;
      const def = mirror.def[id] as number;
      const leaves = this.leaves[def];
      if (!leaves || (mirror.built[id] as number) < 1 || cloaked(id)) continue;
      this.reserveIds(id);
      this.follow(mirror, id, def, leaves);
    }
  }

  // A mark from the unit's last one to where it is, if that is far enough.
  private follow(mirror: UnitMirror, id: number, def: number, { length }: Leaves): void {
    const { last } = this;
    const x = mirror.current[id * 4] as number;
    const z = mirror.current[id * 4 + 2] as number;
    const at = id * LAST;
    const along = last[at + 2] as number;
    const dx = x - (last[at] as number);
    const dz = z - (last[at + 1] as number);
    const gone = Math.hypot(dx, dz);
    if (along >= 0 && gone < length) return;
    const touches = this.touches(x, mirror.current[id * 4 + 1] as number, z);
    if (along >= 0 && gone < FAR && touches)
      this.lay([
        mirror.frame,
        x - dx / 2,
        z - dz / 2,
        dx / gone,
        dz / gone,
        gone / 2,
        along,
        def,
        mirror.team[id] as number,
      ]);
    last[at] = x;
    last[at + 1] = z;
    last[at + 2] = touches ? Math.max(along, 0) + (gone < FAR ? gone : 0) : -1;
  }

  private touches(x: number, y: number, z: number): boolean {
    const ground = heightAt(this.heightmap, x, z);
    return Math.abs(y - ground) < TOUCHES && !(this.hasWater && ground < 0);
  }

  private lay(mark: readonly number[]): void {
    this.ring.set(mark, (this.written % TRACK_CAPACITY) * FLOATS);
    this.written++;
  }

  /** Writes the marks that show in `view` at simulation time `time`, as far as `sight` does. */
  build(time: number, sight: Pick<ShownSight, "sees" | "owns">, view: PictureView): void {
    this.count = 0;
    if (!this.on) return;
    const { ring } = this;
    const kept = Math.min(this.written, TRACK_CAPACITY);
    for (let i = 1; i <= kept; i++) {
      const at = ((this.written - i) % TRACK_CAPACITY) * FLOATS;
      const age = time - (ring[at + M.frame] as number);
      if (age >= TRACK_SPAN) return; // the rest are older
      const x = ring[at + M.x] as number;
      const z = ring[at + M.z] as number;
      const leaves = this.leaves[ring[at + M.def] as number];
      if (age < 0 || !leaves || !inPicture(view, x, z, ring[at + M.half] as number, LEAST_PIXELS))
        continue;
      if (sight.owns(ring[at + M.team] as number) || sight.sees(x, z))
        this.put(at, leaves, 1 - age / TRACK_SPAN);
    }
  }

  // As a plate (ground-plates.ts): its z axis along the way, its x axis across it.
  private put(at: number, { half, kind }: Leaves, strength: number): void {
    const { data, ring } = this;
    const o = this.count * PLATE_FLOATS;
    this.count++;
    const x = ring[at + M.x] as number;
    const z = ring[at + M.z] as number;
    data[o] = x;
    data[o + 1] = heightAt(this.heightmap, x, z);
    data[o + 2] = z;
    data[o + 3] = strength;
    data[o + 4] = ring[at + M.dirZ] as number;
    data[o + 5] = -(ring[at + M.dirX] as number);
    data[o + 6] = half;
    data[o + 7] = ring[at + M.half] as number;
    data[o + 8] = half;
    data[o + 9] = ring[at + M.half] as number;
    data[o + 10] = ring[at + M.along] as number;
    data[o + 11] = kind;
  }

  private reserveIds(id: number): void {
    const { last } = this;
    if (last.length > id * LAST) return;
    this.last = new Float32Array(Math.max(1024, id * 2) * LAST).fill(-1);
    this.last.set(last);
  }

  private match(): void {
    this.leaves = this.defs.map((_, def) => this.leavesOf(def));
  }

  private leavesOf(id: number): Leaves | null {
    const def = this.defs[id];
    if (!def || def.building || def.canFly || this.shapes.hasBox[id] !== 1) return null;
    if (Object.hasOwn(this.afloat, def.name.toLowerCase().replace(/_scav$/, ""))) return null;
    const half = (this.shapes.box[id * BOX_FLOATS + 3] as number) * 0.8;
    const length = Math.min(Math.max(half * 2 * LENGTH.share, LENGTH.least), LENGTH.most);
    return { half, length, kind: this.legged.get(id) ? Kind.feet : Kind.bands };
  }
}
