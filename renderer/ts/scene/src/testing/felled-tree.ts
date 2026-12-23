// Test support: a felling as the interface tells it, written into copies of
// the event ring and the feature table.
import { FeatureCopy } from "../reader/feature-copies.ts";
import {
  EVENT_RECORD_WORDS,
  EventType,
  EventWord,
  FEATURE_RECORD_WORDS,
  FeatureEventFlags,
  FeatureFlags,
  FeatureWord,
  ShotKind,
} from "../reader/layout.ts";
import { packOrientation } from "../reader/orientation.ts";
import type { WeaponDefInfo } from "../reader/records.ts";
import { EventCopy } from "../reader/shot-copies.ts";

export const EPOCH = 1;
export const TREE_DEF = 3;
export const TREE_AT = [500, 20, 700] as const;
export const Weapon = { cannon: 0, treeFire: 1, harmless: 2 } as const;

function weapon(id: number, name: string, harmless = false): WeaponDefInfo {
  return {
    id,
    present: true,
    harmless,
    nuclear: false,
    paralyser: false,
    damage: 0,
    kind: ShotKind.Cannon,
    colour: [1, 1, 1],
    size: 2,
    thickness: 1,
    areaOfEffect: 8,
    range: 600,
    name,
    model: "",
  };
}

export const WEAPONS = [
  weapon(Weapon.cannon, "cannon"),
  weapon(Weapon.treeFire, "treefire_medium"),
  weapon(Weapon.harmless, "footstep", true),
];

/** A read: its events, and the feature table after it. */
export class Read {
  readonly events = new EventCopy(32);
  readonly features = new FeatureCopy(16);

  /** A tree of TREE_DEF gone at TREE_AT (id 1), and the same made again (id 2). */
  felling(frame: number): this {
    this.feature(frame, 1, FeatureEventFlags.Removed);
    this.feature(frame, 2, FeatureEventFlags.Created);
    return this.tree(2, frame, 0);
  }

  feature(
    frame: number,
    id: number,
    flags: number,
    def = TREE_DEF,
    place: readonly number[] = TREE_AT,
  ): this {
    const at = this.event(frame, EventType.Feature, def, place);
    this.events.words[at + EventWord.unitId] = id;
    this.events.words[at + EventWord.teamFlagsDuration] = flags << 8;
    return this;
  }

  /** An explosion of damage radius 20, `away` from the tree's foot along x. */
  explosion(frame: number, away: number, weapon: number = Weapon.cannon): this {
    const [x, y, z] = TREE_AT;
    const at = this.event(frame, EventType.Explosion, weapon, [x + away, y, z]);
    this.events.floats[at + EventWord.radius] = 20;
    return this;
  }

  /** Feature `id` in the table: a tree at TREE_AT (`sunk` below it), leaning towards +x by `slope`. */
  tree(id: number, frame: number, slope: number, sunk = 0): this {
    const w = id * FEATURE_RECORD_WORDS;
    const { words, floats } = this.features;
    const half = Math.atan(slope) / 2;
    const [xy, zw] = packOrientation([0, 0, -Math.sin(half), Math.cos(half)]);
    words[w + FeatureWord.frame] = frame;
    words[w + FeatureWord.defTeamFlags] = (TREE_DEF | (FeatureFlags.Live << 24)) >>> 0;
    floats.set([TREE_AT[0], TREE_AT[1] - sunk, TREE_AT[2]], w + FeatureWord.position);
    words[w + FeatureWord.orientationXY] = xy;
    words[w + FeatureWord.orientationZW] = zw;
    return this;
  }

  private event(frame: number, type: number, def: number, at: readonly number[]): number {
    const w = this.events.count++ * EVENT_RECORD_WORDS;
    this.events.words[w + EventWord.frame] = frame;
    this.events.words[w + EventWord.typeKindWeapon] = (type | (def << 16)) >>> 0;
    this.events.words[w + EventWord.epoch] = EPOCH;
    this.events.floats.set(at, w + EventWord.position);
    return w;
  }
}
