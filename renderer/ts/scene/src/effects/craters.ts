// The scorch marks on the ground (crater-looks.ts makes each from an explosion
// event), kept until they have faded, and written for the GPU as the widget's
// decal instances: the shaders (crater.wgsl, crater.vert/.frag) fade and cool
// each by the simulation time drawn.

import type { Heightmap } from "../frame/frame-uniforms.ts";
import { EVENT_RECORD_WORDS, EventType, EventWord } from "../reader/layout.ts";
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

/**
 * Floats per crater: x, z, radius, rotation; the texture's rectangle in the
 * atlas (u0, u1, v0, v1); born, alpha start, alpha decay, max alpha; heat
 * start, heat decay, glow sustain, glow add; fade-in frames, three unused.
 */
export const CRATER_FLOATS = 20;

/** The most craters kept: the oldest go first. */
export const MAX_CRATERS = 2048;

/** A texture's rectangle in the decal atlas: u0, u1, v0, v1 (the widget's atlas table). */
export type AtlasRect = readonly [number, number, number, number];

export class Craters {
  /** The craters drawn, CRATER_FLOATS each. */
  readonly data = new Float32Array(MAX_CRATERS * CRATER_FLOATS);
  /** How many of `data` are drawn. */
  count = 0;
  /** Bumped whenever `data` changed. */
  builds = 0;
  private readonly heightmap: Heightmap;
  private rules: (CraterRule | null)[] = [];
  private atlas: ReadonlyMap<string, AtlasRect> = new Map();
  private kept: Crater[] = [];
  private changed = false;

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
    this.changed = true;
  }

  /** Time did not follow on: the craters go. */
  restart(): void {
    this.kept = [];
    this.changed = true;
  }

  /** Takes the explosions among the latest read's events of `epoch`. */
  takeEvents(copy: EventCopy, epoch: number): void {
    for (let i = 0; i < copy.count; i++) {
      const at = i * EVENT_RECORD_WORDS;
      if (copy.words[at + EventWord.epoch] !== epoch) continue;
      const packed = copy.words[at + EventWord.typeKindWeapon] as number;
      if ((packed & 0xff) !== EventType.Explosion) continue;
      const rule = this.rules[packed >>> 16];
      if (rule) this.take(rule, copy, at);
    }
  }

  /** Drops the craters faded by simulation frame `frame` and writes `data` if anything changed. */
  update(frame: number): void {
    const { kept } = this;
    let live = 0;
    for (const c of kept) if (c.born + craterLife(c) > frame) kept[live++] = c;
    if (live !== kept.length) {
      kept.length = live;
      this.changed = true;
    }
    if (this.changed) this.write();
  }

  private take(rule: CraterRule, copy: EventCopy, at: number): void {
    const x = copy.floats[at + EventWord.position] as number;
    const y = copy.floats[at + EventWord.position + 1] as number;
    const z = copy.floats[at + EventWord.position + 2] as number;
    const frame = (copy.words[at + EventWord.frame] as number) | 0;
    const ground = heightAt(this.heightmap, x, z);
    const crater = craterOf(rule, { x, y, z, ground, frame });
    if (!crater || this.has(crater)) return; // published again, or read again from another dump
    this.kept.push(crater);
    if (this.kept.length > MAX_CRATERS) this.kept.shift();
    this.changed = true;
  }

  private has(c: Crater): boolean {
    return this.kept.some((k) => k.born === c.born && k.x === c.x && k.z === c.z);
  }

  private write(): void {
    this.changed = false;
    this.builds++;
    this.count = 0;
    for (const c of this.kept) {
      const rect = this.atlas.get(c.texture);
      if (rect) writeCrater(this.data, this.count++ * CRATER_FLOATS, c, rect);
    }
  }
}

function writeCrater(out: Float32Array, at: number, c: Crater, rect: AtlasRect): void {
  out.set(
    [
      c.x,
      c.z,
      c.radius,
      c.rotation,
      ...rect,
      c.born,
      c.alphaStart,
      c.alphaDecay,
      c.maxAlpha,
      c.heatStart,
      c.heatDecay,
      c.glowSustain,
      c.glowAdd,
      c.fadeIn,
      0,
      0,
      0,
    ],
    at,
  );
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
