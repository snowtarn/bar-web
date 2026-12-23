// The scorch mark an explosion leaves on the ground, as BAR's "Decals GL4"
// widget makes it (luaui/Widgets/gfx_decals_gl4.lua): the engine draws none
// of its own. The widget makes a rule per weapon definition when it starts
// (its weaponConfig: textures, radius, how fast it fades and cools) and, for
// each explosion the engine reports (widget:VisibleExplosion), a decal from the
// rule with random variation: none if the explosion is as high above the
// ground as its radius, fainter and cooler the higher it is.
//
// The interface carries a weapon's kind, name and damage radius, not its
// customParams, cegTag or highTrajectory: the widget's rules on
// those (no decal for `nodecal` and anti-air weapons, the artillery,
// raptor acid and fire area looks) are not made here.

import { ShotKind } from "../reader/layout.ts";
import type { WeaponDefInfo } from "../reader/records.ts";
import { hash, unit } from "./random-hash.ts";
import { isParalyser } from "./spark-looks.ts";

/** The crater textures, as the widget names them (in luaui/images/decals_gl4/groundscars/). */
export type CraterTexture = `t_groundcrack_${string}_a`;

const DEFAULT_TEXTURES: CraterTexture[] = [
  "t_groundcrack_17_a",
  "t_groundcrack_21_a",
  "t_groundcrack_10_a",
];

/**
 * The widget's decal lifetimes are divided by lifeTimeMult × 1.5. lifeTimeMult is
 * 0.7 + min(gpuMem / 6000, 2.3) with gpuMem the GPU's memory in MB / 1000, so 0.7
 * on every GPU (unless a player set it in the widget's options).
 */
const LIFETIME = 0.7 * 1.5;

/** The widget's shaderConfig.FADEINTIME: frames a decal takes to appear. */
const FADE_IN = 20;

/** A weapon's decal rule: what the widget's weaponConfig holds for it. Unset: random per decal. */
export interface CraterRule {
  textures: readonly CraterTexture[];
  radius: number;
  radiusVariation: number;
  heatStart?: number;
  heatDecay?: number;
  alpha?: number;
  alphaDecay?: number;
  glowSustain?: number;
  glowAdd?: number;
  radiusToHeatDecay: number;
  fadeIn: number;
  positionVariation: boolean;
  /** How much deeper than high an explosion over water counts (the water's depth times this). */
  waterDepthRatio: number;
}

// The widget's rules by weapon type and name (a name containing the key).
type Override = (r: CraterRule) => void;

const FLAME: Override = (r) => Object.assign(r, { heatDecay: 2.5, glowSustain: 0, glowAdd: 2.5 });

const LIGHTNING: Override = (r) =>
  Object.assign(r, {
    heatStart: 4000,
    heatDecay: 1,
    glowSustain: 10,
    alpha: 0.5,
    fadeIn: 15,
    waterDepthRatio: 5,
  });

const CANNON_NAMES: [string, Override][] = [
  [
    "lrpc",
    (r) =>
      Object.assign(r, {
        textures: ["t_groundcrack_09_a", "t_groundcrack_05_a"],
        radius: r.radius * 1.3,
        radiusVariation: 0.7,
        heatStart: 6000,
        heatDecay: 0.78,
        glowAdd: 2,
      }),
  ],
  [
    "tremor",
    (r) =>
      Object.assign(r, {
        textures: [...DEFAULT_TEXTURES, "t_groundcrack_09_a"],
        radius: r.radius * 0.96,
        radiusVariation: 0.85,
        alphaDecay: 0.0026,
        heatStart: 6000,
        heatDecay: 1.5,
        glowAdd: 2,
      }),
  ],
];

const FOOTSTEP: Override = (r) =>
  Object.assign(r, {
    textures: ["t_groundcrack_10_a"],
    radius: r.radius * 0.7,
    radiusVariation: 0.5,
    alpha: 0.5,
    heatStart: 100,
    heatDecay: 0.7,
    alphaDecay: 0.00055,
  });

function bombRule(r: CraterRule, name: string): void {
  if (name.includes("advbomb"))
    Object.assign(r, {
      alpha: 1.1,
      radius: r.radius * 1.5,
      heatStart: 5500,
      heatDecay: 2,
      alphaDecay: 0.0006,
      radiusVariation: 0.6,
      glowSustain: 35,
      glowAdd: 4,
    });
  else
    Object.assign(r, {
      radius: r.radius * 0.8,
      heatStart: 3500,
      heatDecay: 2.7,
      alphaDecay: 0.003,
      radiusVariation: 0.45,
      glowSustain: 20,
      glowAdd: 1.2,
    });
}

// Paralysing weapons crack the ground without heating it.
function paralyserRule(r: CraterRule, kind: number): void {
  if (kind === ShotKind.Bomb)
    Object.assign(r, {
      textures: ["t_groundcrack_16_a"],
      alpha: 0.44,
      alphaDecay: 0.00015,
      radius: r.radius * 0.75,
      radiusVariation: 1.45,
      heatStart: 100,
      heatDecay: 2.5,
      glowAdd: 4,
    });
  else
    Object.assign(r, {
      textures: ["t_groundcrack_17_a", "t_groundcrack_10_a", "t_groundcrack_10_a"],
      heatStart: 0,
      glowAdd: 0,
    });
}

function dgunRule(r: CraterRule, name: string): void {
  r.textures = ["t_groundcrack_16_a", "t_groundcrack_17_a"];
  if (name.includes("juggernaut_fire"))
    Object.assign(r, { radius: r.radius * 2.4, heatDecay: 0.65, glowSustain: 40, glowAdd: 1.3 });
  else if (name.includes("disintegratorxl"))
    Object.assign(r, {
      textures: ["t_groundcrack_21_a", "t_groundcrack_16_a"],
      alphaDecay: 0.004,
      radius: r.radius * 1.7,
      radiusVariation: 1.65,
      heatDecay: 0.75,
      glowSustain: 30,
      glowAdd: 1.8,
    });
  else Object.assign(r, { radius: r.radius * 2.5, heatDecay: 0.7, glowSustain: 40, glowAdd: 2.5 });
}

// The widget's rules by name after those by type, first match only.
const LATER_NAMES: [string, Override][] = [
  ["vipersabot", (r) => Object.assign(r, { radius: r.radius * 4 })],
  ["corkorg_fire", (r) => Object.assign(r, { alphaDecay: 0.004 })],
  [
    "exp_heavyrocket",
    (r) =>
      Object.assign(r, {
        textures: [...DEFAULT_TEXTURES, "t_groundcrack_09_a"],
        radius: r.radius * 2.1,
        radiusVariation: 0.8,
        alphaDecay: 0.0026,
        heatStart: 6500,
        heatDecay: 0.8,
        glowAdd: 2,
      }),
  ],
  [
    "arm_pidr",
    (r) =>
      Object.assign(r, {
        textures: ["t_groundcrack_21_a"],
        radius: r.radius * 1.8,
        heatStart: 5500,
        heatDecay: 0.66,
        glowSustain: 100,
        glowAdd: 1.5,
      }),
  ],
  [
    "armagmheat",
    (r) =>
      Object.assign(r, {
        textures: ["t_groundcrack_10_a"],
        radius: r.radius * 1.6,
        alpha: 1,
        heatStart: 6500,
        heatDecay: 0.5,
        alphaDecay: 0.002,
        glowAdd: 2.5,
      }),
  ],
  [
    "corkorg_laser",
    (r) =>
      Object.assign(r, {
        textures: ["t_groundcrack_16_a", "t_groundcrack_17_a", "t_groundcrack_10_a"],
        alphaDecay: 0.004,
        radius: r.radius * 1.1,
        radiusVariation: 0.3,
        heatStart: 6800,
        heatDecay: 0.75,
        glowSustain: 45,
        glowAdd: 1.8,
      }),
  ],
];

const BIG: Override = (r) =>
  Object.assign(r, {
    textures: ["t_groundcrack_21_a"],
    heatStart: 5500,
    heatDecay: 0.5,
    glowSustain: 150,
    glowAdd: 1.5,
  });

const JUNO: Override = (r) =>
  Object.assign(r, {
    textures: ["t_groundcrack_10_a"],
    radius: 700,
    alpha: 0.4,
    heatStart: 700,
    heatDecay: 0.5,
    alphaDecay: 0.00005,
  });

// Building explosions that the widget scatters around the building.
const SCATTERED = [
  "nanoboom",
  "nanoselfd",
  "metalmaker",
  "metalmakerselfd",
  "advmetalmaker",
  "advmetalmakerselfd",
  "windboom",
];

/** The widget's decal rule for weapon `def` (on a map with void water if `voidWater`). */
export function craterRule(def: WeaponDefInfo, voidWater: boolean): CraterRule {
  const name = def.name.toLowerCase();
  const r: CraterRule = {
    textures: DEFAULT_TEXTURES,
    radius: def.areaOfEffect * 1.4,
    radiusVariation: 0.3,
    radiusToHeatDecay: def.areaOfEffect / 2250,
    fadeIn: FADE_IN,
    positionVariation: SCATTERED.includes(name),
    waterDepthRatio: voidWater ? 1 : 2.5,
  };
  if (isParalyser(def)) paralyserRule(r, def.kind);
  else byType(r, def.kind, name);
  if (r.radius > 500) BIG(r);
  if (name.includes("juno")) JUNO(r);
  else LATER_NAMES.find(([key]) => name.includes(key))?.[1](r);
  return r;
}

// The widget's rules by type, in its order (a footstep's name is looked at after
// the cannon and flame rules).
function byType(r: CraterRule, kind: number, name: string): void {
  if (kind === ShotKind.Cannon) CANNON_NAMES.find(([key]) => name.includes(key))?.[1](r);
  else if (kind === ShotKind.Flame) FLAME(r);
  else if (name.includes("footstep")) FOOTSTEP(r);
  else if (kind === ShotKind.Lightning) LIGHTNING(r);
  else if (kind === ShotKind.Bomb) bombRule(r, name);
  else if (kind === ShotKind.Fireball) dgunRule(r, name);
}

/** A decal on the ground: the widget's instance attributes (AddDecal). */
export interface Crater {
  x: number;
  z: number;
  radius: number;
  rotation: number;
  texture: CraterTexture;
  /** Simulation frame it was made in. */
  born: number;
  alphaStart: number;
  /** Alpha lost per frame. */
  alphaDecay: number;
  maxAlpha: number;
  heatStart: number;
  heatDecay: number;
  /** Frames the heat stays at its start. */
  glowSustain: number;
  glowAdd: number;
  fadeIn: number;
}

/** Where and when an explosion was: its centre and the ground's height under it. */
export interface Blast {
  x: number;
  y: number;
  z: number;
  ground: number;
  frame: number;
}

/**
 * The decal an explosion leaves by `rule` (widget:VisibleExplosion), or null if it
 * was too high above the ground. Its randomness is a hash of the explosion, so it
 * is the same each time the explosion is read.
 */
export function craterOf(rule: CraterRule, blast: Blast): Crater | null {
  const random = randomOf(blast);
  const radius = rule.radius * (1 + (random() - 0.5) * rule.radiusVariation);
  const g = blast.ground;
  const height = blast.y - (g >= 0 ? g : g * rule.waterDepthRatio);
  if (height >= radius) return null;
  const texture = rule.textures[Math.floor(random() * rule.textures.length)] as CraterTexture;
  const heightMult = 1 - height / radius;
  const heatStart = (rule.heatStart ?? (random() * 0.2 + 0.9) * 4900) * (g < 0 ? 0.75 : 1);
  const heatDecay = rule.heatDecay ?? random() * 0.4 + 2 - rule.radiusToHeatDecay;
  const alpha = rule.alpha ?? (random() + 1.5) * heightMult * heightMult;
  const alphaDecay = rule.alphaDecay ?? (random() * 0.3 + 0.2) / (4 * radius);
  const glowSustain = rule.glowSustain ?? random() * 20;
  const glowAdd = rule.glowAdd ?? random() * 2;
  const shift = rule.positionVariation ? radius * 0.2 : 0;
  return {
    x: blast.x + (random() - 0.5) * shift,
    z: blast.z + (random() - 0.5) * shift,
    rotation: random() * 6.28,
    radius,
    texture,
    born: blast.frame,
    heatStart: heatStart * heightMult,
    heatDecay: heatDecay * (2 - heightMult),
    alphaStart: (random() * 0.38 + 0.72) * alpha,
    alphaDecay: alphaDecay / LIFETIME,
    maxAlpha: random() * 0.2 + 0.8,
    glowSustain,
    glowAdd,
    fadeIn: rule.fadeIn,
  };
}

/** The frames a decal lasts: until its alpha is gone. */
export function craterLife(c: Crater): number {
  return c.alphaDecay > 0 ? c.alphaStart / c.alphaDecay : Number.POSITIVE_INFINITY;
}

// Numbers in [0, 1) from a hash of the explosion.
function randomOf(b: Blast): () => number {
  let state = hash(b.frame * 7919 + Math.round(b.x) * 31 + Math.round(b.z) * 131);
  return () => {
    state = hash(state + 0x9e3779b9);
    return unit(state);
  };
}
