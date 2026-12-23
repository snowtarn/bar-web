// The fire of burning trees (felled-trees.ts), as BAR's gadget gfx_fire_gl4.lua
// draws it: every simulation frame a burning tree gives off some flames,
// smoke and embers along its length, which climb it as the fire takes hold and
// go down with it as it falls. The numbers are the gadget's.

import { FALL_FRAMES, type FelledTree, type FelledTrees, leanAt } from "./felled-trees.ts";
import {
  Die,
  FireFloat,
  type FireParticles,
  type FireSource,
  How,
  Ring,
} from "./fire-particles.ts";

/** Smoke goes on this long after the flames. */
const SMOKE_TAIL = 150;
/** Frames the flames take to go once they fade. */
const FADING = 150;
/** Where the canopy is, as a share of the height: BAR's trees are one piece, and it takes its middle. */
const CANOPY = 0.5;

const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), hi);

/** What a tree of a size gives off (the gadget's spawnTreeFire). */
export interface TreeFireLook {
  height: number;
  canopy: number; // radii of the canopy's and the trunk's flames
  trunk: number;
  scale: number; // of sizes, lives and speeds
  flameScale: number;
  /** Particles a frame. */
  smoke: number;
  flames: number;
  embers: number;
}

// Small trees burn less than in proportion: below a volume, factors on
// radius, scale, flame scale and the rates (smoke, flame, ember).
const SMALL = [
  { below: 0.1, radius: 0.72, scale: 0.48, flames: 0.42, rates: [0.72, 0.18, 0.14] },
  { below: 0.18, radius: 0.82, scale: 0.62, flames: 0.56, rates: [0.82, 0.32, 0.28] },
  { below: 0.28, radius: 0.9, scale: 0.78, flames: 0.76, rates: [0.92, 0.6, 0.55] },
] as const;
const FULL = { radius: 1, scale: 1, flames: 1, rates: [1, 1, 1] } as const;

/** The fire of a tree `height` high whose crown reaches `radius` from its trunk. */
export function treeFireLook(height: number, radius: number): TreeFireLook {
  const h = clamp(height, 4, 220);
  const r = clamp(radius, 2, 80);
  const volume = Math.max(clamp(h / 60, 0.22, 1) * clamp(r / 22, 0.22, 1) ** 2, 0.03);
  const visual = Math.cbrt(volume);
  const small = SMALL.find((s) => volume < s.below) ?? FULL;
  const canopy = r * 0.72 * (1 - 0.18 * visual) * small.radius;
  return {
    height: h,
    canopy,
    trunk: Math.max(2, 0.18 * canopy),
    scale: (0.16 + 0.84 * visual) * small.scale,
    flameScale: 0.4 * (0.52 + 1.38 * visual) * small.flames,
    smoke: 0.5 * (0.42 + 0.98 * visual) * small.rates[0],
    flames: 1.55 * (0.04 + 2.16 * volume) * small.rates[1],
    embers: 0.42 * (0.03 + 1.37 * volume) * small.rates[2],
  };
}

/** How strongly a tree burns at a frame: what its look's rates and sizes are times. */
interface Strength {
  /** 1, then down to 0 over the second half of the burning. */
  size: number;
  /** 1, then down to 0 once the fire fades. */
  fade: number;
  /** The smoke's: with the flames, then 1 falling to 0.2 after them. */
  smoke: number;
  smokeAlpha: number;
}

/** A tree's strength at frame `f` into `out`. */
export function strengthAt(tree: FelledTree, f: number, out: Strength): void {
  const half = (tree.ends - tree.burns) / 2;
  out.size = 1 - clamp((f - tree.burns - half) / Math.max(half, 1), 0, 1);
  out.fade = 1 - clamp((f - tree.fades) / FADING, 0, 1);
  const after = Math.max(f - tree.ends, 0) / SMOKE_TAIL;
  const fading = f > tree.fades ? 0.35 + 0.65 * out.fade : 1;
  out.smokeAlpha = Math.max(1 - 0.8 * after, 0.2);
  out.smoke = after > 0 ? 1 : (0.35 + 0.65 * out.size) * fading;
}

/** A tree's height (its model's) and how far its crown reaches from the trunk. */
export type TreeSize = (def: number) => { height: number; radius: number };

export class TreeFires implements FireSource {
  private readonly trees: FelledTrees;
  private readonly sizeOf: TreeSize;
  private looks: (TreeFireLook | undefined)[] = [];
  private readonly strength: Strength = { size: 1, fade: 1, smoke: 1, smokeAlpha: 1 };

  constructor(trees: FelledTrees, sizeOf: TreeSize) {
    this.trees = trees;
    this.sizeOf = sizeOf;
  }

  /** A definition's model came: its fire is as large as that. */
  sizesChanged(): void {
    this.looks = [];
  }

  want(f: number, particles: FireParticles): void {
    for (let i = 0; i < this.trees.count; i++) {
      const tree = this.trees.at(i);
      if (!gives(tree, f)) continue;
      const look = this.lookOf(tree.def);
      particles.want(Ring.treeSmoke, look.smoke);
      if (f > tree.ends) continue;
      particles.want(Ring.treeFlame, look.flames);
      particles.want(Ring.ember, look.embers);
    }
  }

  lay(f: number, particles: FireParticles): void {
    for (let i = 0; i < this.trees.count; i++) {
      const tree = this.trees.at(i);
      if (gives(tree, f)) this.burn(tree, f, particles);
    }
  }

  // A tree's particles of frame f.
  private burn(tree: FelledTree, f: number, particles: FireParticles): void {
    const look = this.lookOf(tree.def);
    const { strength } = this;
    strengthAt(tree, f, strength);
    particles.seed(tree.id * 7919 + tree.felled * 31 + f * 104729);
    particles.how[How.rate] = look.smoke * strength.smoke * strength.smokeAlpha;
    const smoke = particles.count(Ring.treeSmoke);
    for (let n = 0; n < smoke; n++) this.makeSmoke(tree, look, f, particles);
    if (f > tree.ends) return;
    particles.how[How.rate] = look.flames * strength.fade;
    const flames = particles.count(Ring.treeFlame);
    for (let n = 0; n < flames; n++) this.makeFlame(tree, look, f, particles);
    const glow = strength.fade * (0.2 + 0.8 * strength.size);
    particles.how[How.rate] = look.embers * glow;
    const embers = particles.count(Ring.ember);
    for (let n = 0; n < embers; n++) this.makeEmber(tree, look, f, particles);
  }

  private makeFlame(tree: FelledTree, look: TreeFireLook, f: number, to: FireParticles): void {
    const at = to.make(Ring.treeFlame, f);
    const { how } = to;
    const { size, fade } = this.strength;
    const near = (to.dice[Die.where] as number) < 0.75; // most near the middle of its length
    const along = near ? clamp(0.5 + to.spread() * 0.38, 0, 1) : (to.dice[Die.along] as number);
    const radius = flameRadius(look, along);
    const middle = 0.55 + 0.95 * (1 - Math.abs(2 * along - 1));
    const scaled = look.scale * look.flameScale * size * (0.35 + 0.65 * fade) * middle;
    how[How.rise] = look.scale;
    how[How.size] = scaled;
    how[How.life] = look.scale;
    how[How.alpha] = 1;
    to.flame(at);
    how[How.along] = along;
    how[How.radius] = radius;
    how[How.lift] = (to.dice[Die.lift] as number) * radius * 0.3;
    how[How.drift] = 0.4;
    placeOn(tree, look, f, to);
    to.place(at);
  }

  private makeSmoke(tree: FelledTree, look: TreeFireLook, f: number, to: FireParticles): void {
    const at = to.make(Ring.treeSmoke, f);
    const { how } = to;
    const { smoke, smokeAlpha } = this.strength;
    const along = CANOPY + (to.dice[Die.along] as number) * (1 - CANOPY) * 0.8 + 0.1;
    how[How.size] = look.scale * 1.206 * smoke;
    how[How.life] = look.scale;
    how[How.alpha] = 0.67 * smokeAlpha;
    to.smoke(at);
    how[How.along] = along;
    how[How.radius] = look.canopy;
    how[How.lift] = look.canopy * 0.4;
    how[How.drift] = 0.15;
    placeOn(tree, look, f, to);
    to.place(at);
  }

  private makeEmber(tree: FelledTree, look: TreeFireLook, f: number, to: FireParticles): void {
    const at = to.make(Ring.ember, f);
    const { data, dice, how } = to;
    const { trunk, canopy, scale } = look;
    const along = clamp(CANOPY + to.spread() * 0.5, 0, 1);
    data[at + FireFloat.velocity + 1] = 1.8 + 3 * (dice[Die.rise] as number);
    data[at + FireFloat.size] =
      (1.2 + 1.6 * (dice[Die.size] as number)) * scale * (0.2 + 0.8 * this.strength.size);
    data[at + FireFloat.life] = (16 + 26 * (dice[Die.life] as number)) * scale;
    data[at + FireFloat.colour] = 1.5;
    data[at + FireFloat.colour + 1] = 1.5 * (0.62 + 0.3 * (dice[Die.green] as number));
    data[at + FireFloat.colour + 2] = 1.5 * (0.14 + 0.24 * (dice[Die.blue] as number));
    data[at + FireFloat.alpha] = 0.9;
    const radius = 0.8 * (trunk + (canopy - trunk) * Math.min(1, along / CANOPY));
    how[How.along] = along;
    how[How.radius] = radius;
    how[How.lift] = 0;
    how[How.drift] = 0.5;
    placeOn(tree, look, f, to);
    to.place(at);
  }

  private lookOf(def: number): TreeFireLook {
    let look = this.looks[def];
    if (!look) {
      const { height, radius } = this.sizeOf(def);
      look = treeFireLook(height, radius);
      this.looks[def] = look;
    }
    return look;
  }
}

// How far from the trunk's axis flames start at a share `along` of the height: widest in the canopy.
function flameRadius({ trunk, canopy }: TreeFireLook, along: number): number {
  if (along < CANOPY) return trunk + (canopy - trunk) * (along / CANOPY);
  return canopy * (1 - (0.75 * (along - CANOPY)) / (1 - CANOPY));
}

// Finds the point a particle starts about: `along` the height the fire has climbed by
// frame f, on the tree's axis, and `lift` above that.
function placeOn(tree: FelledTree, look: TreeFireLook, f: number, { how }: FireParticles): void {
  const climbed = clamp((f - tree.burns) / FALL_FRAMES, 0, 1);
  const up = (how[How.along] as number) * look.height * (0.18 + 0.82 * climbed);
  const lean = leanAt(tree, f);
  const across = up * Math.sin(lean);
  how[How.x] = tree.x + tree.leanX * across;
  how[How.y] = tree.y + up * Math.cos(lean) + (how[How.lift] as number);
  how[How.z] = tree.z + tree.leanZ * across;
}

// Whether a tree gives off anything at frame f.
function gives(tree: FelledTree, f: number): boolean {
  return f >= tree.burns && f <= tree.ends + SMOKE_TAIL;
}
