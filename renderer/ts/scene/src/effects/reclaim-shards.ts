// The bits of metal that rise from a unit's wreck while it is reclaimed, as BAR's gadget
// gfx_reclaim_shards.lua throws them: every other frame, one in three times, one from somewhere over
// the wreck (effects/reclaimshards.lua). Which there are follows from the wreck and the frame alone, as
// if it had been reclaimed for a while. They are drawn with the pieces of dying units (shards.ts).
// None in the low preset, nor where the shown team does not see. Nothing is allocated per frame.

import type { BuilderCopy } from "../reader/interface-reader.ts";
import { BUILDER_RECORD_WORDS, BuildAction, BuilderWord, BuildTarget } from "../reader/layout.ts";
import { travelled } from "./particle-systems.ts";
import { hash, unit } from "./random-hash.ts";
import { SHARD_CAPACITY, SHARD_FLOATS, ShardFloat, type ShardInstances } from "./shards.ts";
import type { ShownSight } from "./sight-watch.ts";

const EVERY = 2; // frames
const CHANCE = 1 / 3;
// The effect's particles, but for the size, which is what reads as well as its picture of a shard.
const LIFE = 16;
const LIFE_SPREAD = 12;
const SPEED = 2.5;
const SPEED_SPREAD = 1.7;
const DRAG = 0.9;
const RISE = 0.03;
const SIZE = 2.2;
const SIZE_SPREAD = 1.4;
const SHRINKS = 0.1;
const SPIN = 0.3;

// The time drawn, here so that no call hands on a fraction, which would be allocated.
const now = new Float64Array(1);

/** Adds to `shards` the bits over the wrecks (`ofUnit` by feature id) that `builders` reclaim at `time`. */
export function addReclaimShards(
  shards: ShardInstances,
  builders: BuilderCopy,
  time: number,
  sight: ShownSight,
  ofUnit: (feature: number) => boolean,
): void {
  if (!shards.full || !Number.isFinite(time)) return;
  const { words, floats } = builders;
  now[0] = time;
  const newest = Math.floor(time / EVERY) | 0;
  for (let b = 0; b < builders.count; b++) {
    const at = b * BUILDER_RECORD_WORDS;
    const packed = words[at + BuilderWord.actionTargetCountTeam] as number;
    if ((packed & 0xff) !== BuildAction.Reclaim) continue;
    if (((packed >>> 8) & 0xff) !== BuildTarget.Feature) continue;
    const wreck = words[at + BuilderWord.targetId] as number;
    if (!ofUnit(wreck)) continue;
    const place = at + BuilderWord.target;
    if (!sight.sees(floats[place] as number, floats[place + 2] as number)) continue;
    for (let k = 0; k * EVERY < LIFE + LIFE_SPREAD; k++) addBit(shards, builders, at, newest - k);
  }
}

// The bit thrown in the `turn`th pair of frames from the wreck of the builder record at `at`, if one was.
function addBit(
  shards: ShardInstances,
  { words, floats }: BuilderCopy,
  at: number,
  turn: number,
): void {
  const seed = hash((words[at + BuilderWord.targetId] as number) * 7919 + turn) | 0;
  const age = (now[0] as number) - turn * EVERY;
  const life = LIFE + LIFE_SPREAD * unit(hash(seed + 1));
  if (unit(hash(seed)) > CHANCE || age >= life || shards.count === SHARD_CAPACITY) return;
  const reach = floats[at + BuilderWord.targetRadius] as number;
  const place = at + BuilderWord.target;
  const speed = SPEED + SPEED_SPREAD * unit(hash(seed + 2));
  const lean = (Math.PI / 6) * (1 + unit(hash(seed + 3)));
  const way = 2 * Math.PI * unit(hash(seed + 4));
  const along = travelled(speed, 0, DRAG, age);
  const { data } = shards;
  const to = shards.count++ * SHARD_FLOATS;
  const aside = along * Math.sin(lean);
  data[to] =
    (floats[place] as number) + reach * (unit(hash(seed + 5)) - 0.5) + aside * Math.cos(way);
  data[to + 1] =
    (floats[place + 1] as number) +
    reach * 0.5 +
    along * Math.cos(lean) +
    travelled(0, RISE, DRAG, age);
  data[to + 2] =
    (floats[place + 2] as number) + reach * (unit(hash(seed + 6)) - 0.5) + aside * Math.sin(way);
  data[to + ShardFloat.size] = Math.max(
    SIZE + SIZE_SPREAD * unit(hash(seed + 7)) - SHRINKS * age,
    0,
  );
  data[to + ShardFloat.turn] = age * SPIN;
  data[to + ShardFloat.seed] = unit(hash(seed + 8));
  data[to + ShardFloat.heat] = 0;
}
