// The ground levelled under buildings. The engine's builders level a building's footprint before
// they build, but report the change of the heightmap only if a unit's slow update (every half
// second) falls into the levelling, which is mostly over sooner. So the interface, a recording and
// the engine's own picture keep the slope, and it cuts through the building's foot. Here the
// renderer's copy of the heights gets the ground the simulation has: the footprint at the
// building's height, and the squares around it sloping to the ground beyond (CBuilder::Update).
// The simulation leaves the slope under vehicle plants too, where it covers the pad they build on;
// they are drawn on level ground as the other plants are.
// What is carried levels nothing: neither a building on its way through the air nor the hats and
// shoulder pieces that commanders wear, which the game defines as buildings.
import type { Heightmap } from "../frame/frame-uniforms.ts";
import { type Growable, grown } from "../frame/growth.ts";
import type { UnitDefInfo } from "../reader/records.ts";
import type { UnitMirror } from "../units/unit-mirror.ts";
import { heightAt } from "./heights.ts";
import { boundsOf, grownRect, type TerrainCopy, type TerrainRect } from "./terrain-copy.ts";

/** Squares around a footprint that slope to the ground beyond (the engine's TERRA_SMOOTHING_RADIUS). */
const BORDER = 3;
/** More squares than from a building's middle to the end of its slope, or of a neighbour's. */
const REACH = 32;
/** Changes are noted by blocks of this many vertices a side: neighbours are uploaded once. */
const NOTED = 32;
/** A building further than this (elmos) over or under the ground does not stand on it. */
const FARTHEST = 32;
/** The same over the sea floor: it floats. */
const FLOATING = 8;

/** Walls, mines and what else is made to follow the slope it stands on (levelGround in BAR's unit files). */
const FOLLOWS_GROUND =
  /^(arm|cor|leg)(claw|maw|drag|dtr|eyes|vision|fort|forti|fmg|[lmr]wall|mine\d|sd|scav.*)(_scav)?$|^(raptor|loot|scav|meteor|nuketest)/;

/** What other units wear. */
const WORN = /_(hat|necklace|(left|right)shoulder|wings)(_|$)/;

export function levelsGround({ building, name }: UnitDefInfo): boolean {
  return building && !FOLLOWS_GROUND.test(name) && !WORN.test(name);
}

/** A footprint in heightmap vertices, and its building's height. */
interface Place extends TerrainRect {
  y: number;
}

/** Whether a unit is elsewhere than in the frame before. */
function moves({ previous, current }: UnitMirror, id: number): boolean {
  const at = id * 4;
  return [at, at + 1, at + 2].some((i) => previous[i] !== current[i]);
}

const NOWHERE: readonly Place[] = [];

type Triple = [number, number, number];

/** Whether the shown team sees a place (elmos) now, or knows its ground. */
type Sight = (x: number, z: number) => boolean;

export class LevelledGround implements Growable {
  private readonly terrain: TerrainCopy;
  private readonly map: Heightmap; // the same heights
  private defs: readonly (UnitDefInfo | undefined)[] = [];
  private levels: readonly boolean[] = []; // by definition
  private places = new Float32Array(0); // by unit id: x, y, z where its ground is level (NaN: nowhere)
  private readonly noted = new Set<number>(); // blocks that may differ from the interface's

  constructor(terrain: TerrainCopy, map: Heightmap) {
    this.terrain = terrain;
    this.map = map;
  }

  setDefs(defs: readonly (UnitDefInfo | undefined)[]): void {
    this.defs = defs;
    this.levels = defs.map((def) => def !== undefined && levelsGround(def));
  }

  reserve(slots: number): void {
    this.places = grown(this.places, slots, 3, Number.NaN);
  }

  /** Forgets every place; the rectangles of the copy that are to be as the interface has them again. */
  restart(): TerrainRect[] {
    this.places.fill(Number.NaN);
    const rects = [...this.noted].map((block) => this.blockRect(block));
    this.noted.clear();
    return rects;
  }

  /**
   * Levels the ground under the buildings that came into sight or moved, and again where
   * `rewritten` (the rectangles just copied from the interface; null: any) took it away.
   */
  update(mirror: UnitMirror, sight: Sight, rewritten: readonly TerrainRect[] | null): void {
    const unchanged = rewritten?.length === 0;
    if (!unchanged && this.isWhole(rewritten)) this.places.fill(Number.NaN);
    const added = this.newPlaces(mirror, sight);
    if (unchanged && added.length === 0) return;
    for (const place of added) this.slopeAround(place);
    this.levelIn(boundsOf([...added, ...(rewritten ?? [this.terrain.all])]), mirror);
    this.note(added);
  }

  private newPlaces(mirror: UnitMirror, sight: Sight): readonly Place[] {
    let added: Place[] | null = null; // made when there is one: this runs every frame
    for (let i = 0; i < mirror.count; i++) {
      const id = mirror.ids[i] as number;
      if (!this.levels[mirror.def[id] as number] || this.isLevel(mirror, id)) continue;
      if (!this.stands(mirror, id, sight)) continue;
      this.places.set(mirror.current.subarray(id * 4, id * 4 + 3), id * 3);
      added ??= [];
      added.push(this.placeOf(mirror, id));
    }
    return added ?? NOWHERE;
  }

  private isLevel({ current }: UnitMirror, id: number): boolean {
    const { places } = this;
    return (
      places[id * 3] === current[id * 4] &&
      places[id * 3 + 1] === current[id * 4 + 1] &&
      places[id * 3 + 2] === current[id * 4 + 2]
    );
  }

  // The footprint of a building, which faces along one of the axes.
  private placeOf(mirror: UnitMirror, id: number): Place {
    const [x, y, z] = mirror.current.subarray(id * 4, id * 4 + 3) as unknown as Triple;
    const [, turnY, turnZ] = mirror.currentTurn.subarray(id * 4, id * 4 + 3) as unknown as Triple;
    const { footprintX, footprintZ } = this.defs[mirror.def[id] as number] as UnitDefInfo;
    const { squareSize } = this.map;
    const aside = Math.abs(1 - 2 * (turnY * turnY + turnZ * turnZ)) < 0.5;
    const [sizeX, sizeZ] = aside ? [footprintZ, footprintX] : [footprintX, footprintZ];
    const x1 = Math.round((x - sizeX / 2) / squareSize);
    const z1 = Math.round((z - sizeZ / 2) / squareSize);
    const x2 = x1 + Math.round(sizeX / squareSize);
    const z2 = z1 + Math.round(sizeZ / squareSize);
    return { ...grownRect({ x1, z1, x2, z2 }, 0, this.terrain.width, this.terrain.height), y };
  }

  // Whether building `id` is seen, and neither floats nor is carried through the air.
  private stands(mirror: UnitMirror, id: number, sight: Sight): boolean {
    if (moves(mirror, id)) return false;
    const { current } = mirror;
    const x = current[id * 4] as number;
    const z = current[id * 4 + 2] as number;
    const ground = heightAt(this.map, x, z);
    const off = Math.abs((current[id * 4 + 1] as number) - ground);
    return off <= (ground < 0 ? FLOATING : FARTHEST) && sight(x, z);
  }

  // Levels every place again that may reach into `area`, over its neighbours' slopes too.
  private levelIn(area: TerrainRect, mirror: UnitMirror): void {
    const { current } = mirror;
    const { squareSize } = this.map;
    const near = (v: number, from: number, to: number): boolean =>
      v / squareSize >= from - REACH && v / squareSize <= to + REACH;
    for (let i = 0; i < mirror.count; i++) {
      const id = mirror.ids[i] as number;
      if (!near(current[id * 4] as number, area.x1, area.x2)) continue;
      if (!near(current[id * 4 + 2] as number, area.z1, area.z2)) continue;
      if (this.isLevel(mirror, id)) this.level(this.placeOf(mirror, id));
    }
  }

  private level({ x1, z1, x2, z2, y }: Place): void {
    const { heights, width } = this.terrain;
    for (let z = z1; z <= z2; z++) heights.fill(y, z * width + x1, z * width + x2 + 1);
  }

  // From the footprint's edge to the ground BORDER squares out, as the engine's SmoothBorders.
  private slopeAround({ x1, z1, x2, z2, y }: Place): void {
    const { heights, width, height } = this.terrain;
    const slope = (from: number, stride: number): void => {
      const beyond = heights[from + BORDER * stride] as number;
      for (let k = 1; k < BORDER; k++) heights[from + k * stride] = y + ((beyond - y) * k) / BORDER;
    };
    for (let z = z1; z <= z2; z++) {
      if (x1 >= BORDER) slope(z * width + x1, -1);
      if (x2 + BORDER < width) slope(z * width + x2, 1);
    }
    for (let x = x1; x <= x2; x++) {
      if (z1 >= BORDER) slope(z1 * width + x, -width);
      if (z2 + BORDER < height) slope(z2 * width + x, width);
    }
  }

  // Tells the copy's readers of the changes around `places`, by blocks.
  private note(places: readonly Place[]): void {
    const { width, height } = this.terrain;
    const blocks = new Set<number>();
    for (const place of places) {
      const { x1, z1, x2, z2 } = grownRect(place, BORDER, width, height);
      for (let j = Math.floor(z1 / NOTED); j * NOTED <= z2; j++)
        for (let i = Math.floor(x1 / NOTED); i * NOTED <= x2; i++) blocks.add(j * this.columns + i);
    }
    for (const block of blocks) {
      this.noted.add(block);
      this.terrain.changed(this.blockRect(block));
    }
  }

  private get columns(): number {
    return Math.ceil(this.terrain.width / NOTED);
  }

  private blockRect(block: number): TerrainRect {
    const x1 = (block % this.columns) * NOTED;
    const z1 = Math.floor(block / this.columns) * NOTED;
    const rect = { x1, z1, x2: x1 + NOTED - 1, z2: z1 + NOTED - 1 };
    return grownRect(rect, 0, this.terrain.width, this.terrain.height);
  }

  private isWhole(rects: readonly TerrainRect[] | null): boolean {
    const { x2, z2 } = this.terrain.all;
    return rects?.some((r) => r.x1 === 0 && r.z1 === 0 && r.x2 === x2 && r.z2 === z2) ?? true;
  }
}
