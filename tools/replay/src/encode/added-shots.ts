// Projectiles added to a block by hand, for a test fixture: the
// conformance suite's dump is a 1v1 in which no weapon with a model ever fires,
// so its projectile view gets a few projectiles of real weapon definitions of
// the game (by name), each as one keyframe at the block's frame, appended
// after the slots in use. Nothing else of the block changes.

import {
  NO_UNIT,
  ProjectileFlags,
  ProjectileRecord,
  ProjectileTableHeader,
  WeaponDefRecord,
} from "../../../../renderer/ts/scene/src/reader/render-interface.generated.ts";
import { HeaderField } from "../../../../renderer/ts/stream/src/block/block-layout.ts";
import { cString, tableAt } from "./block-tables.ts";

export interface AddedShot {
  weapon: string; // the weapon definition's name, e.g. armrock_arm_bot_rocket
  team: number;
  position: [number, number, number];
  velocity: [number, number, number]; // elmos per frame
}

const COMPLETE = 2; // an even sequence: the record is written whole
const FIRST_ID = 1_000_000; // projectile ids the engine has not used in the fixture
const AGE = 5; // frames since each was made

// The id and kind of the weapon definition named `name`.
function weaponNamed(block: Uint8Array, name: string): { id: number; kind: number } {
  const view = new DataView(block.buffer, block.byteOffset, block.byteLength);
  const table = tableAt(view, view.getUint32(HeaderField.weaponDefsOffset, true));
  for (let id = 0; id < table.count; id++) {
    const at = table.recordAt(id);
    const field = block.subarray(at + WeaponDefRecord.name, at + WeaponDefRecord.name + 32);
    if (cString(field) === name)
      return { id, kind: view.getUint32(at + WeaponDefRecord.kind, true) };
  }
  throw new Error(`no weapon definition named ${name}`);
}

/** Appends `shots` to the block's projectile table, keyframed at `frame`. */
export function addShots(block: Uint8Array, frame: number, shots: readonly AddedShot[]): void {
  const view = new DataView(block.buffer, block.byteOffset, block.byteLength);
  const table = view.getUint32(HeaderField.projectilesOffset, true);
  const H = ProjectileTableHeader;
  const used = view.getUint32(table + H.slotsInUse, true);
  if (used + shots.length > view.getUint32(table + H.capacity, true))
    throw new Error("no room in the projectile table");
  const recordBytes = view.getUint32(table + H.recordBytes, true);
  const records = table + view.getUint32(table + H.recordsOffset, true);
  shots.forEach((shot, i) => {
    writeShot(block, records + (used + i) * recordBytes, frame, FIRST_ID + i, shot);
  });
  view.setUint32(table + H.slotsInUse, used + shots.length, true);
  view.setUint32(
    table + H.liveCount,
    view.getUint32(table + H.liveCount, true) + shots.length,
    true,
  );
}

function writeShot(
  block: Uint8Array,
  at: number,
  frame: number,
  id: number,
  shot: AddedShot,
): void {
  const view = new DataView(block.buffer, block.byteOffset, block.byteLength);
  const R = ProjectileRecord;
  const weapon = weaponNamed(block, shot.weapon);
  block.fill(0, at, at + R.bytes);
  view.setUint32(at + R.sequence, COMPLETE, true);
  view.setInt32(at + R.frame, frame, true);
  view.setUint32(at + R.id, id, true);
  view.setUint8(at + R.kind, weapon.kind);
  view.setUint8(at + R.team, shot.team);
  view.setUint16(at + R.weaponDefId, weapon.id, true);
  for (let k = 0; k < 3; k++) {
    view.setFloat32(at + R.position + 4 * k, shot.position[k] as number, true);
    view.setFloat32(at + R.velocity + 4 * k, shot.velocity[k] as number, true);
  }
  view.setUint32(at + R.ownerId, NO_UNIT, true);
  view.setInt32(at + R.createdFrame, frame - AGE, true);
  view.setUint32(at + R.flags, ProjectileFlags.Live, true);
}
