// The sounds of a chunk.
import { EventRecord } from "../../../scene/dist/interface.js";
import type { SoundFrame } from "../tracks/sound-track.ts";
import type { TrackReader } from "../tracks/track-file.ts";
import type { ColumnReader } from "./columns.ts";
import { agesAndFrames, FramedRecords } from "./records.ts";
import { SOUND } from "./tables.ts";

export function soundReader(
  c: ColumnReader,
  firstFrame: number,
  count: number,
): TrackReader<SoundFrame> {
  const written = new FramedRecords(c, SOUND, count);
  agesAndFrames(
    written.records,
    SOUND.words,
    EventRecord.frame,
    (row) => firstFrame + (written.frames[row] as number),
  );
  let at = 0;
  const next = (): SoundFrame => {
    const t = at++;
    return { frame: firstFrame + t, events: written.between(t, t) };
  };
  return { firstFrame, count, next };
}
