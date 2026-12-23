// What the block says beyond what its layout version always had (RAW_ADDITIONS in
// engine/recorder/RecorderBlockDiff.h): which units are stunned or cloaked, the weapons' damage
// and which paralyse, which explosions all players see, the wind. Format 6 has no place for
// them, so its encoder sets them back to 0: a replay then gives the same recording as before.
import {
  EventRecord,
  EventRingHeader,
  EventType,
  Flags,
  FrameSlotHeader,
  Header,
  TableHeader,
  TeamStateHeader,
  UnitRecord,
  WeaponDefRecord,
  WeaponFlags,
} from "../../../../renderer/ts/scene/dist/interface.js";
import type { Patch, RawFrame } from "./raw.ts";

const UNIT_STATES = Flags.Stunned | Flags.Cloaked;

/** Where the parts of the block with additions are. */
interface Places {
  slots: number;
  slotsEnd: number;
  weapons: number;
  teamStates: number;
  events: number; // the ring's header
  eventsEnd: number;
}

const viewOf = ({ bytes }: Patch) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

function placesOf(header: DataView, ringOf: (offset: number) => DataView): Places {
  const at = (field: number) => header.getUint32(field, true);
  const events = at(Header.eventsOffset);
  const ring = ringOf(events);
  const records =
    ring.getUint32(EventRingHeader.capacity, true) *
    ring.getUint32(EventRingHeader.recordBytes, true);
  return {
    slots: at(Header.frameSlotOffset),
    slotsEnd: at(Header.frameSlotOffset) + at(Header.frameSlotCount) * at(Header.frameSlotBytes),
    weapons: at(Header.weaponDefsOffset),
    teamStates: at(Header.teamStatesOffset),
    events,
    eventsEnd: events + ring.getUint32(EventRingHeader.recordsOffset, true) + records,
  };
}

function clearUnits(slot: DataView): void {
  const end = slot.getUint32(FrameSlotHeader.recordsOffset, true);
  for (let at = end + UnitRecord.flags; at < slot.byteLength; at += UnitRecord.bytes)
    slot.setUint8(at, slot.getUint8(at) & ~UNIT_STATES);
}

function clearWeapons(table: DataView): void {
  const first = table.getUint32(TableHeader.recordsOffset, true);
  for (let at = first; at < table.byteLength; at += WeaponDefRecord.bytes) {
    const flags = table.getUint32(at + WeaponDefRecord.flags, true);
    table.setUint32(at + WeaponDefRecord.flags, flags & ~WeaponFlags.Paralyser, true);
    table.setFloat32(at + WeaponDefRecord.damage, 0, true);
  }
}

function clearWind(states: DataView): void {
  for (let i = 0; i < 3; i++) states.setFloat32(TeamStateHeader.wind + i * 4, 0, true);
}

function clearExplosions(events: DataView): void {
  for (let at = 0; at < events.byteLength; at += EventRecord.bytes)
    if (events.getUint8(at + EventRecord.type) === EventType.Explosion)
      events.setUint8(at + EventRecord.flags, 0);
}

export class AdditionsRemover {
  private places: Places | null = null;

  /** Clears the additions in the frame's own bytes. */
  apply(raw: RawFrame): RawFrame {
    this.places ??= this.find(raw.patches);
    for (const patch of raw.patches) this.clear(patch, this.places);
    return raw;
  }

  // The first frame has the block's header and the event ring's.
  private find(patches: Patch[]): Places {
    const patchAt = (offset: number) => {
      const patch = patches.find((p) => p.offset === offset);
      if (!patch) throw new Error(`the recording's first frame writes nothing at ${offset}`);
      return viewOf(patch);
    };
    return placesOf(patchAt(0), patchAt);
  }

  private clear(patch: Patch, p: Places): void {
    const { offset } = patch;
    if (offset >= p.slots && offset < p.slotsEnd) clearUnits(viewOf(patch));
    else if (offset === p.weapons) clearWeapons(viewOf(patch));
    else if (offset === p.teamStates) clearWind(viewOf(patch));
    else if (offset > p.events && offset < p.eventsEnd) clearExplosions(viewOf(patch));
  }
}
