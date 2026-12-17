import assert from "node:assert/strict";
import { test } from "node:test";
import {
  EventRecord,
  EventType,
  TableHeader,
  WeaponDefRecord,
  WeaponFlags,
} from "../../../../renderer/ts/scene/src/reader/render-interface.generated.ts";
import { HeaderField } from "../../../../renderer/ts/stream/src/block/block-layout.ts";
import { countShots, projectileModels } from "./projectile-use.ts";

// Event records (in words) of the given types, each naming `weapon`.
function events(...list: [type: number, weapon: number][]): Uint32Array {
  const words = new Uint32Array((list.length * EventRecord.bytes) / 4);
  list.forEach(([type, weapon], i) => {
    words[(i * EventRecord.bytes + EventRecord.type) / 4] = type | (weapon << 16);
  });
  return words;
}

// A block of only a header and a weapon table whose weapons name these models ("": none).
function blockWithWeapons(models: string[]): Uint8Array {
  const table = 256;
  const records = table + TableHeader.bytes;
  const block = new Uint8Array(records + models.length * WeaponDefRecord.bytes);
  const view = new DataView(block.buffer);
  view.setUint32(HeaderField.weaponDefsOffset, table, true);
  view.setUint32(table + TableHeader.count, models.length, true);
  view.setUint32(table + TableHeader.recordBytes, WeaponDefRecord.bytes, true);
  view.setUint32(table + TableHeader.recordsOffset, TableHeader.bytes, true);
  models.forEach((model, id) => {
    const at = records + id * WeaponDefRecord.bytes;
    const flags = WeaponFlags.Present | (model ? WeaponFlags.Model : 0);
    view.setUint32(at + WeaponDefRecord.flags, flags, true);
    block.set(new TextEncoder().encode(model), at + WeaponDefRecord.model);
  });
  return block;
}

test("only WeaponFired events count, by their weapon", () => {
  const shots = new Map<number, number>();
  countShots(events([EventType.WeaponFired, 2], [EventType.Explosion, 2]), shots);
  countShots(events([EventType.WeaponFired, 2], [EventType.WeaponFired, 0]), shots);
  assert.deepEqual(
    [...shots],
    [
      [2, 2],
      [0, 1],
    ],
  );
});

test("the models of the weapons fired, each once, lower case", () => {
  const block = blockWithWeapons(["", "CorMissile.s3o", "cormissile.s3o", "bomb.s3o"]);
  const shots = new Map([
    [0, 5], // no model
    [1, 1],
    [2, 3],
    [9, 1], // not in the table
  ]);
  assert.deepEqual(projectileModels(block, shots), ["cormissile.s3o"]);
});
