// The numbers a recording stores for kinds of things are the format's (docs/recorded-stream-7.md).
// The reader passes them on as they are, so it is wrong once the interface has others.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BuildAction,
  BuildTarget,
  DetailsFlags,
  DetailsStatus,
  EventType,
  FeatureFlags,
  GameEventKind,
  GridBits,
  PieceFlags,
  PlayerFlags,
  ProjectileFlags,
  ShotKind,
  SoundChannel,
  SoundEventFlags,
  TeamStateFlags,
  TeamStatisticsFlags,
  ViewFlags,
} from "../../../scene/dist/interface.js";

const FORMAT: [string, Record<string, number>, number[]][] = [
  ["kind of a weapon", ShotKind, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]],
  ["type of an event", EventType, [0, 1, 2, 3, 4, 5]],
  ["kind of a sound", SoundChannel, [1, 2, 3, 4]],
  ["flags of a shot", ProjectileFlags, [1, 2]],
  ["flags of a feature", FeatureFlags, [1]],
  ["flags of a piece", PieceFlags, [1, 2]],
  ["flags of a sound", SoundEventFlags, [1, 2]],
  ["builder.action", BuildAction, [1, 2, 3, 4, 5, 6]],
  ["builder.targetType", BuildTarget, [0, 1, 2]],
  ["team.flags", TeamStateFlags, [1, 2]],
  ["statistics.flags", TeamStatisticsFlags, [1]],
  ["player.flags", PlayerFlags, [1, 2, 4, 8, 16, 0x80000000]],
  ["mark.kind", GameEventKind, [1, 2, 3, 4, 5, 6]],
  ["seen.flags", ViewFlags, [1, 2, 4, 8, 16]],
  ["grid.cells", GridBits, [1, 2, 4, 8]],
  ["detail.flags", DetailsFlags, [1, 2, 4, 8, 16]],
  ["detail.status", DetailsStatus, [0, 1, 2]],
];

for (const [name, numbers, stored] of FORMAT)
  test(`the interface has the format's numbers: ${name}`, () => {
    assert.deepEqual(Object.values(numbers).slice(0, stored.length), stored);
  });
