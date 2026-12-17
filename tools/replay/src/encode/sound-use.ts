// The sounds a recording plays: its Sound events counted by sound id, and
// the files of those sounds in its sound item table (the block's, as recorded).

import {
  EventRecord,
  EventType,
  SoundItemRecord,
} from "../../../../renderer/ts/scene/src/reader/render-interface.generated.ts";
import { HeaderField } from "../../../../renderer/ts/stream/src/block/block-layout.ts";
import { cString, headerTable } from "./block-tables.ts";

const EVENT_WORDS = EventRecord.bytes / 4;
const TYPE_WORD = EventRecord.type / 4; // type | kind << 8 | sound << 16

export interface SoundUse {
  file: string; // lower case, as the table names it
  plays: number;
}

// Adds the Sound events among `events` (event records, in words) to `plays`, by sound id.
export function countSounds(events: Uint32Array, plays: Map<number, number>): void {
  for (let at = 0; at + EVENT_WORDS <= events.length; at += EVENT_WORDS) {
    const word = events[at + TYPE_WORD] as number;
    if ((word & 0xff) !== EventType.Sound) continue;
    const sound = word >>> 16;
    if (sound !== 0) plays.set(sound, (plays.get(sound) ?? 0) + 1);
  }
}

// The files of the sounds played, most played first (a file two items share counts both).
export function soundFiles(block: Uint8Array, plays: Map<number, number>): SoundUse[] {
  const view = new DataView(block.buffer, block.byteOffset, block.byteLength);
  const table = headerTable(view, HeaderField.soundItemsOffset);
  if (!table) return [];
  const byFile = new Map<string, number>();
  for (const [id, n] of plays) {
    if (id >= table.count) continue;
    const at = table.recordAt(id) + SoundItemRecord.file;
    const file = cString(block.subarray(at, at + SoundItemRecord.fileBytes));
    if (file) byFile.set(file, (byFile.get(file) ?? 0) + n);
  }
  return [...byFile]
    .map(([file, n]) => ({ file, plays: n }))
    .sort((a, b) => b.plays - a.plays || a.file.localeCompare(b.file));
}
