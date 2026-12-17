// The sound item table as plain values.

import { SoundItem, SoundItemFlags } from "./layout.ts";
import { fixedString, tableRecords } from "./records.ts";

/** A sound a Sound event names (by its index in the table; 0 is "no sound"). */
export interface SoundItemInfo {
  present: boolean;
  in3d: boolean; // played at its position; else at the listener
  gain: number;
  gainMod: number; // 0..1: the gain is drawn from gain · (1 ± gainMod)
  pitch: number;
  pitchMod: number;
  rolloff: number; // the distance model's rolloff is 5 · rolloff · the height factor
  maxDist: number; // elmos; 0: no limit
  priority: number;
  maxConcurrent: number;
  name: string;
  file: string; // the asset to fetch
}

function parseSoundItem(record: Uint8Array): SoundItemInfo {
  const view = new DataView(record.buffer, record.byteOffset, record.byteLength);
  const f32 = (offset: number) => view.getFloat32(offset, true);
  const flags = view.getUint32(SoundItem.flags, true);
  return {
    present: (flags & SoundItemFlags.Present) !== 0,
    in3d: (flags & SoundItemFlags.In3d) !== 0,
    gain: f32(SoundItem.gain),
    gainMod: f32(SoundItem.gainMod),
    pitch: f32(SoundItem.pitch),
    pitchMod: f32(SoundItem.pitchMod),
    rolloff: f32(SoundItem.rolloff),
    maxDist: f32(SoundItem.maxDist),
    priority: view.getInt32(SoundItem.priority, true),
    maxConcurrent: view.getUint32(SoundItem.maxConcurrent, true),
    name: fixedString(record, SoundItem.name, SoundItem.nameBytes),
    file: fixedString(record, SoundItem.file, SoundItem.fileBytes),
  };
}

export function parseSoundItems(table: Uint8Array): SoundItemInfo[] {
  return tableRecords(table, parseSoundItem);
}
