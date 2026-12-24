// The styles of ordinary and large explosions being tried out (Quality.blasts): for each cause
// (blast-causes.ts) a look. Commanders', reactors' and nuclear explosions are not among them.

import type { BlastCause } from "./blast-causes.ts";
import { type BlastLook, look } from "./blast-looks.ts";
import {
  AFTERGLOW,
  CHIPS,
  CLODS,
  DIRT_JETS,
  DUST,
  FIREBURST,
  FLASH,
  FLASH_CORE,
  FLASH_ON_GROUND,
  HOT_SPOT,
  PUFF,
  SOOT,
  SPARKS,
  WAVE,
  WAVE_DUST,
} from "./blast-parts.ts";
import { FLAME_HIT, LARGE, ORDINARY, ORDINARY_RADIUS, SMALL_HIT } from "./ordinary-blasts.ts";
import type { ParticleSystem } from "./particle-systems.ts";

export type BlastStyle = Readonly<Record<BlastCause, BlastLook>>;

type Systems = readonly ParticleSystem[];

const ordinary = (systems: Systems) => look("ordinary", ORDINARY_RADIUS, systems, 0.8);
const small = (systems: Systems) => look("small", ORDINARY_RADIUS, systems, 0.75);
const large = (systems: Systems) => look("large", 75, systems, 0.75);
/** A death's radius is small beside the unit: 12 elmos a scout's, 48 the largest units'. */
const death = (systems: Systems) => look("death", 40, systems, 0.5);
/** Bullets and beams, of some 6 elmos in radius. */
const tiny = (systems: Systems) => look("tiny", 6, scaled(systems, 0.25), 0.3);

/** So many of each of `systems`, as a share of what they have. */
const share = (systems: Systems, of: number): Systems =>
  systems.map((s) => ({ ...s, count: Math.max(1, Math.round(s.count * of)) }));

const LENGTHS = [
  "size",
  "sizeSpread",
  "growth",
  "speed",
  "speedSpread",
  "gravity",
  "height",
] as const;

const scaled = (systems: Systems, by: number): Systems =>
  systems.map((s) => ({
    ...s,
    ...Object.fromEntries(LENGTHS.map((name) => [name, (s[name] ?? 0) * by])),
  }));

const FLASHES: Systems = [FLASH_ON_GROUND, FLASH, FLASH_CORE];
const SMALL_FLASH: Systems = [{ ...FLASH, life: 2 }];
const FEW_SPARKS: ParticleSystem = { ...SPARKS, count: 5 };

const flame = look("flame", ORDINARY_RADIUS, FLAME_HIT, 0.6);

/** Twice as large as an ordinary one at a radius of 240. */
const burning = (systems: Systems) => look("large", 240 / 2 ** (4 / 3), systems, 0.75);

/** The first look tried out: fire that turns to smoke. */
const FIRE: BlastStyle = {
  shell: ordinary(ORDINARY),
  bullet: small(SMALL_HIT),
  beam: small(SMALL_HIT),
  missile: ordinary(ORDINARY),
  smallMissile: small(SMALL_HIT),
  flame,
  treeFire: small(SMALL_HIT),
  death: ordinary(ORDINARY),
  smallDeath: small(SMALL_HIT),
  large: burning(LARGE),
  largeDeath: burning(LARGE),
};

const DIRT_HIT: Systems = [DUST, DIRT_JETS, CLODS, AFTERGLOW, ...FLASHES, SPARKS];
/** Its dust hangs for longer. */
const LONG_DUST: ParticleSystem = { ...DUST, life: 45, lifeSpread: 45 };
const LARGE_DIRT: Systems = [
  ...share([LONG_DUST, DIRT_JETS, CLODS, SPARKS], 2),
  AFTERGLOW,
  ...FLASHES,
];

/** A bullet kicks up the ground: hundreds of them hit within a second. */
const DIRT_KICK: Systems = [
  { ...DIRT_JETS, count: 2, life: 9, lifeSpread: 6, size: 8, rotSpread: 25 },
  ...SMALL_FLASH,
  { ...SPARKS, count: 1, size: 3 },
];

/** Blast and dirt: every hit throws up the ground, nothing burns. */
const DIRT: BlastStyle = {
  shell: ordinary(DIRT_HIT),
  bullet: tiny(DIRT_KICK),
  beam: tiny(DIRT_KICK),
  missile: ordinary(DIRT_HIT),
  smallMissile: small(share(DIRT_HIT, 0.6)),
  flame,
  treeFire: flame,
  death: death(DIRT_HIT),
  smallDeath: death(share(DIRT_HIT, 0.6)),
  large: large(LARGE_DIRT),
  largeDeath: large(LARGE_DIRT),
};

const SPARK_HIT: Systems = [...FLASHES, SPARKS];
const SPARK_KICK: Systems = [...SMALL_FLASH, { ...SPARKS, count: 2, size: 3 }];
const WAVE_HIT: Systems = [WAVE, WAVE_DUST, ...SPARK_HIT];

/** Shock wave: a ring of dust from shells, deaths and larger, a flash and sparks from the rest. */
const SHOCK: BlastStyle = {
  shell: ordinary(WAVE_HIT),
  bullet: tiny(SPARK_KICK),
  beam: tiny(SPARK_KICK),
  missile: ordinary(SPARK_HIT),
  smallMissile: small(SPARK_HIT),
  flame,
  treeFire: flame,
  death: death(WAVE_HIT),
  smallDeath: death(SPARK_HIT),
  large: large(WAVE_HIT),
  largeDeath: large(WAVE_HIT),
};

/** A laser burns a spot that glows in its colour. Its beam hits anew each frame, so each has little. */
const LASER_HIT: Systems = [
  HOT_SPOT,
  { ...FLASH, life: 2, size: 30, growth: 0 },
  { ...SPARKS, count: 2, size: 3, tinted: true },
];
const MISSILE_HIT: Systems = [PUFF, AFTERGLOW, ...FLASHES, FEW_SPARKS];

/** By weapon: shells throw dirt, lasers burn a spot, missiles puff. */
const WEAPON: BlastStyle = {
  ...DIRT,
  beam: tiny(LASER_HIT),
  missile: ordinary(MISSILE_HIT),
  smallMissile: small(share(MISSILE_HIT, 0.7)),
};

const WRECK: Systems = [SOOT, FIREBURST, CHIPS, ...FLASHES, { ...SPARKS, count: 26, life: 12 }];
const LARGE_WRECK: Systems = [
  ...share([SOOT, { ...FIREBURST, life: 14, lifeSpread: 14 }, CHIPS], 2),
  ...FLASHES,
  { ...SPARKS, count: 50, life: 16 },
];

/** Wreckage: only deaths burn, briefly, in sparks and pieces of metal. */
const WRECKAGE: BlastStyle = {
  ...SHOCK,
  shell: ordinary(SPARK_HIT),
  death: death(WRECK),
  smallDeath: death(share(WRECK, 0.6)),
  large: large(SPARK_HIT),
  largeDeath: large(LARGE_WRECK),
};

/** The three together, with the shock wave for large ones. */
const TOGETHER: BlastStyle = {
  ...WEAPON,
  death: death([...share([DUST], 0.5), ...WRECK]),
  smallDeath: WRECKAGE.smallDeath,
  large: large([WAVE, WAVE_DUST, ...LARGE_DIRT]),
  largeDeath: large([WAVE, WAVE_DUST, LONG_DUST, DIRT_JETS, CLODS, ...LARGE_WRECK]),
};

export const BLAST_STYLES = {
  fire: FIRE,
  dirt: DIRT,
  shock: SHOCK,
  weapon: WEAPON,
  wreckage: WRECKAGE,
  together: TOGETHER,
} satisfies Record<string, BlastStyle>;
export type BlastStyleName = keyof typeof BLAST_STYLES;
