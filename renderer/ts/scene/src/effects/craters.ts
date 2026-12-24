// The scorch marks on the ground (crater-looks.ts makes each from an explosion
// event), kept until they have faded, and written for the GPU as the widget's
// decal instances: the shaders (crater.wgsl, crater.vert/.frag) fade and cool
// each by the simulation time drawn.
//
// Each mark scales the ground under it (crater.wgsl), so many on one spot would multiply to
// black. So each knows its crowd, how many other marks lie on it, and the shaders draw it the
// thinner the larger that is: together they darken the ground up to a limit, in whatever order
// they came.
//
// As the engine tells the widget of an explosion, a mark is drawn if the shown team
// saw the explosion or made it, also once it has lost sight of the place, and otherwise not at all.

import type { Heightmap } from "../frame/frame-uniforms.ts";
import { put } from "../math/put.ts";
import { EVENT_RECORD_WORDS, EventType, EventWord, NO_ALLY_TEAM } from "../reader/layout.ts";
import type { WeaponDefInfo } from "../reader/records.ts";
import type { EventCopy } from "../reader/shot-copies.ts";
import { heightAt } from "../terrain/heights.ts";
import {
  type Crater,
  type CraterRule,
  type CraterTexture,
  craterLife,
  craterOf,
  craterRule,
} from "./crater-looks.ts";
import type { ShownSight } from "./sight-watch.ts";

/**
 * Floats per crater: x, z, radius, rotation; the texture's rectangle in the
 * atlas (u0, u1, v0, v1); born, alpha start, alpha decay, max alpha; heat
 * start, heat decay, glow sustain, glow add; fade-in frames, its crowd:
 * from, to, since (the frame it starts to change, over the fade-in).
 */
export const CRATER_FLOATS = 20;

/** The most craters kept: the oldest go first. */
export const MAX_CRATERS = 2048;

/**
 * How many go at a time, faded ones (which show nothing) or the oldest of too many, as all that
 * follow then move up in `data` and are uploaded again.
 */
export const CRATERS_DROPPED_AT_ONCE = 32;

/** A texture's rectangle in the decal atlas: u0, u1, v0, v1 (the widget's atlas table). */
export type AtlasRect = readonly [number, number, number, number];

interface Kept {
  crater: Crater;
  team: number; // whose explosion made it
  /** The views it was shown in: it stays in them. */
  seenBy: Set<number>;
  crowd: Crowd;
  /** It counts in the crowds of the view shown. */
  counted: boolean;
}

/**
 * The other marks shown on a mark, each as its alpha times the share of the mark it covers:
 * from `from` to `to` over the mark's fade-in, starting in frame `since`.
 */
interface Crowd {
  from: number;
  to: number;
  since: number;
}

export class Craters {
  /** The craters drawn, CRATER_FLOATS each. */
  readonly data = new Float32Array(MAX_CRATERS * CRATER_FLOATS);
  /** How many of `data` are drawn. */
  count = 0;
  /** Bumped whenever `data` changed. */
  builds = 0;
  private firstChanged = 0; // the first crater in `data` that the last build wrote
  private readonly heightmap: Heightmap;
  private rules: (CraterRule | null)[] = [];
  private atlas: ReadonlyMap<string, AtlasRect> = new Map();
  private kept: Kept[] = [];
  private readonly drawn: Kept[] = []; // those in `data`, in its order
  private written = 0; // how many of `kept`, from the first on, `data` is up to date with
  private rewriting = false; // `data` is to be written from the start
  private view = NO_ALLY_TEAM; // whose craters are drawn

  constructor(heightmap: Heightmap) {
    this.heightmap = heightmap;
  }

  /** The weapons' rules (on a map with void water if `voidWater`). */
  setWeapons(defs: readonly (WeaponDefInfo | undefined)[], voidWater: boolean): void {
    this.rules = defs.map((d) => (d?.present ? craterRule(d, voidWater) : null));
  }

  /** The atlas's rectangles by texture name; craters are drawn once it is set. */
  setAtlas(rects: ReadonlyMap<string, AtlasRect>): void {
    this.atlas = rects;
    this.writeAnew();
  }

  /** Time did not follow on: the craters go. */
  restart(): void {
    this.kept = [];
    this.writeAnew();
  }

  /**
   * Another view is shown: of the craters made meanwhile, those count as seen that are the team's
   * or in its sight now, besides those it was shown before.
   */
  lookAgain(sight: ShownSight): void {
    this.view = sight.allyTeam;
    for (const k of this.kept) {
      look(k, sight);
      leaveAlone(k);
    }
    this.writeAnew();
  }

  /** Takes the explosions among the latest read's events of `epoch`, seen or not as `sight` has it. */
  takeEvents(copy: EventCopy, epoch: number, sight: ShownSight): void {
    for (let i = 0; i < copy.count; i++) {
      const at = i * EVENT_RECORD_WORDS;
      if (copy.words[at + EventWord.epoch] !== epoch) continue;
      const packed = copy.words[at + EventWord.typeKindWeapon] as number;
      if ((packed & 0xff) !== EventType.Explosion) continue;
      const rule = this.rules[packed >>> 16];
      if (rule) this.take(rule, copy, at, sight);
    }
  }

  /** Drops craters faded by simulation frame `frame` and writes what is new into `data`. */
  update(frame: number): void {
    this.dropFaded(frame);
    if (this.written < this.kept.length || this.rewriting) this.write();
  }

  /** The first crater that changed in `data` since its build `builds`. */
  changedSince(builds: number): number {
    return builds === this.builds - 1 ? this.firstChanged : 0;
  }

  private dropFaded(frame: number): void {
    const { kept } = this;
    let faded = 0;
    for (const k of kept) if (isFaded(k, frame)) faded++;
    if (faded === 0 || (faded < CRATERS_DROPPED_AT_ONCE && faded < kept.length)) return;
    this.kept = kept.filter((k) => !isFaded(k, frame));
    for (const k of kept) if (isFaded(k, frame)) this.uncount(k, frame);
    this.writeAnew();
  }

  private dropOldest(frame: number): void {
    if (this.kept.length <= MAX_CRATERS) return;
    const over = this.kept.length - MAX_CRATERS + CRATERS_DROPPED_AT_ONCE;
    for (const k of this.kept.splice(0, over)) this.uncount(k, frame);
    this.writeAnew();
  }

  private writeAnew(): void {
    this.written = 0;
    this.rewriting = true;
  }

  private take(rule: CraterRule, copy: EventCopy, at: number, sight: ShownSight): void {
    const x = copy.floats[at + EventWord.position] as number;
    const y = copy.floats[at + EventWord.position + 1] as number;
    const z = copy.floats[at + EventWord.position + 2] as number;
    const frame = (copy.words[at + EventWord.frame] as number) | 0;
    const ground = heightAt(this.heightmap, x, z);
    const crater = craterOf(rule, { x, y, z, ground, frame });
    if (!crater || this.has(crater)) return; // published again, or read again from another dump
    const team = (copy.words[at + EventWord.teamFlagsDuration] as number) & 0xff;
    const crowd = { from: 0, to: 0, since: 0 };
    const kept: Kept = { crater, team, seenBy: new Set(), crowd, counted: false };
    look(kept, sight);
    this.kept.push(kept);
    this.dropOldest(frame);
  }

  private has(c: Crater): boolean {
    return this.kept.some(({ crater: k }) => k.born === c.born && k.x === c.x && k.z === c.z);
  }

  // Adds the craters kept since the last build to `data`, or writes all anew.
  private write(): void {
    const { kept } = this;
    if (this.rewriting) this.count = 0;
    const before = this.count;
    this.firstChanged = before;
    for (; this.written < kept.length; this.written++) this.append(kept[this.written] as Kept);
    if (!this.rewriting && this.count === before) return; // none is shown
    this.rewriting = false;
    this.builds++;
  }

  private append(k: Kept): void {
    const rect = this.atlas.get(k.crater.texture);
    if (!rect || !k.seenBy.has(this.view)) return;
    if (!k.counted) this.countIn(k);
    const at = this.count * CRATER_FLOATS;
    this.drawn[this.count++] = k;
    writeCrater(this.data, at, k.crater, rect);
    writeCrowd(this.data, at, k.crowd);
  }

  // Counts a new mark in the crowds of those it lies on, all in `data` before it, and them in its own.
  private countIn(k: Kept): void {
    const { crater } = k;
    for (let slot = 0; slot < this.count; slot++) {
      const at = slot * CRATER_FLOATS;
      if (!reaches(this.data, at, crater)) continue;
      const other = this.drawn[slot] as Kept;
      const depth = overlapDepth(crater, other.crater);
      k.crowd.to += weightOn(crater, other.crater, depth);
      changeCrowd(other, weightOn(other.crater, crater, depth), crater.born);
      writeCrowd(this.data, at, other.crowd);
      this.firstChanged = Math.min(this.firstChanged, slot);
    }
    k.crowd.from = k.crowd.to;
    k.counted = true;
  }

  // Takes a mark that goes out of the crowds of those that stay (`data` is written anew after it).
  private uncount({ crater, counted }: Kept, frame: number): void {
    if (!counted) return;
    for (const other of this.kept) {
      if (!other.counted) continue;
      const depth = overlapDepth(crater, other.crater);
      if (depth > 0) changeCrowd(other, -weightOn(other.crater, crater, depth), frame);
    }
  }
}

const isFaded = ({ crater }: Kept, frame: number) => crater.born + craterLife(crater) <= frame;

// Notes the crater as seen in the view shown, if it is.
function look({ crater, team, seenBy }: Kept, sight: ShownSight): void {
  if (sight.owns(team) || sight.sees(crater.x, crater.z)) seenBy.add(sight.allyTeam);
}

function leaveAlone(k: Kept): void {
  k.crowd.from = 0;
  k.crowd.to = 0;
  k.counted = false;
}

function changeCrowd({ crater, crowd }: Kept, by: number, frame: number): void {
  crowd.from = crowdAt(crowd, crater.fadeIn, frame);
  crowd.to = Math.max(crowd.to + by, 0);
  crowd.since = frame;
}

// A mark's crowd in `frame`, as the shaders work it out.
function crowdAt({ from, to, since }: Crowd, fadeIn: number, frame: number): number {
  return from + (to - from) * Math.min(Math.max((frame - since) / fadeIn, 0), 1);
}

// Whether the mark at `at` in `data` may lie on `c`: a quick look before the marks themselves.
function reaches(data: Float32Array, at: number, c: Crater): boolean {
  const reach = ((data[at + 2] as number) + c.radius) / 2;
  return (
    Math.abs((data[at] as number) - c.x) < reach && Math.abs((data[at + 1] as number) - c.z) < reach
  );
}

// How deep the smaller of two marks is in the larger: 0 beside it, 1 all in it. A crater's
// radius is the side of its square, so twice that of the disc it marks.
function overlapDepth(a: Crater, b: Crater): number {
  const reach = (a.radius + b.radius) / 2;
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  const squared = dx * dx + dz * dz;
  if (squared >= reach * reach) return 0;
  return Math.min((reach - Math.sqrt(squared)) / Math.min(a.radius, b.radius), 1);
}

// What `other` counts in the crowd of `mark`: its alpha by about the share of the mark it covers.
function weightOn(mark: Crater, other: Crater, depth: number): number {
  const size = Math.min(other.radius / mark.radius, 1);
  return Math.min(other.alphaStart, other.maxAlpha) * depth * size * size;
}

function writeCrater(out: Float32Array, at: number, c: Crater, rect: AtlasRect): void {
  put(out, at, c.x, c.z, c.radius, c.rotation);
  put(out, at + 4, rect[0], rect[1], rect[2], rect[3]);
  put(out, at + 8, c.born, c.alphaStart, c.alphaDecay, c.maxAlpha);
  put(out, at + 12, c.heatStart, c.heatDecay, c.glowSustain, c.glowAdd);
  out[at + 16] = c.fadeIn;
}

function writeCrowd(out: Float32Array, at: number, crowd: Crowd): void {
  out[at + 17] = crowd.from;
  out[at + 18] = crowd.to;
  out[at + 19] = crowd.since;
}

/** The atlas files (colour; normals, whose alpha is where a scar glows) and the table of rectangles, in the game. */
export const DECAL_ATLAS = "luaui/images/decals_gl4/decalsgl4_atlas_diffuse.dds";
export const DECAL_NORMALS = "luaui/images/decals_gl4/decalsgl4_atlas_normal.dds";
export const DECAL_ATLAS_TABLE = "luaui/images/decals_gl4/decalsgl4_atlas_diffuse.lua";

const GROUND_SCARS = "luaui/images/decals_gl4/groundscars/";

/**
 * The crater textures' rectangles from the atlas table (a Lua file:
 * `["path"] = {u0, u1, v0, v1, width, height},` with the atlas's `width`), each
 * moved in by 8 of its 512 texels as the widget pads them. The rectangles are
 * in the image's own rows (first row at v 0), as the atlas is uploaded here.
 */
export function atlasRects(table: string): Map<CraterTexture, AtlasRect> {
  const atlasWidth = Number(/\bwidth\s*=\s*(\d+)/.exec(table)?.[1] ?? 4096);
  const atlasHeight = Number(/\bheight\s*=\s*(\d+)/.exec(table)?.[1] ?? 4096);
  const rects = new Map<CraterTexture, AtlasRect>();
  const entry = /\["([^"]+)"\]\s*=\s*\{([^}]*)\}/g;
  for (const [, path, list] of table.matchAll(entry)) {
    const lower = (path as string).toLowerCase();
    if (!lower.startsWith(GROUND_SCARS)) continue;
    const [u0, u1, v0, v1, w, h] = (list as string).split(",").map(Number) as number[];
    const px = ((8 / 512) * (w as number)) / atlasWidth;
    const py = ((8 / 512) * (h as number)) / atlasHeight;
    const name = lower.slice(GROUND_SCARS.length).replace(/\.\w+$/, "") as CraterTexture;
    rects.set(name, [
      (u0 as number) + px,
      (u1 as number) - px,
      (v0 as number) + py,
      (v1 as number) - py,
    ]);
  }
  return rects;
}
