// The projectile models a recording shows: its WeaponFired events counted
// by weapon (every projectile's creation is one), and the models those weapons
// name in the recording's weapon definition table (the block's, as recorded).

import {
  EventRecord,
  EventType,
  WeaponDefRecord,
  WeaponFlags,
} from "../../../../renderer/ts/scene/src/reader/render-interface.generated.ts";
import { HeaderField } from "../../../../renderer/ts/stream/src/block/block-layout.ts";
import { cString, headerTable } from "./block-tables.ts";

const EVENT_WORDS = EventRecord.bytes / 4;
const TYPE_WORD = EventRecord.type / 4; // type | kind << 8 | weapon << 16

// Adds the WeaponFired events among `events` (event records, in words) to `shots`, by weapon id.
export function countShots(events: Uint32Array, shots: Map<number, number>): void {
  for (let at = 0; at + EVENT_WORDS <= events.length; at += EVENT_WORDS) {
    const word = events[at + TYPE_WORD] as number;
    if ((word & 0xff) !== EventType.WeaponFired) continue;
    const weapon = word >>> 16;
    shots.set(weapon, (shots.get(weapon) ?? 0) + 1);
  }
}

// The models (lower case, as the definitions name them) of the weapons fired, sorted.
export function projectileModels(block: Uint8Array, shots: Map<number, number>): string[] {
  const view = new DataView(block.buffer, block.byteOffset, block.byteLength);
  const table = headerTable(view, HeaderField.weaponDefsOffset);
  if (!table) return [];
  const models = new Set<string>();
  for (const id of shots.keys()) {
    if (id >= table.count) continue;
    const at = table.recordAt(id);
    if ((view.getUint32(at + WeaponDefRecord.flags, true) & WeaponFlags.Model) === 0) continue;
    const name = cString(
      block.subarray(
        at + WeaponDefRecord.model,
        at + WeaponDefRecord.model + WeaponDefRecord.modelBytes,
      ),
    );
    if (name) models.add(name.toLowerCase());
  }
  return [...models].sort();
}
