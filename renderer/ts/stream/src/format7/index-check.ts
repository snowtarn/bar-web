// Whether an index is one the player can work with: every number it goes by is there and in its
// range. What is wrong is named by its place (chunks[3].frames).

import type { ChunkEntry, Index } from "./index-file.ts";
import { MAX_ALLY_TEAMS, MAX_CHUNKS } from "./limits.ts";
import { SECOND, SECONDS } from "./series.ts";

const MAX_FILE_BYTES = 1 << 28; // unpacked
const MAX_FRAME = 2 ** 31 - 1;
const MAX_RATE = 1000; // frames a second
const MAX_COLUMNS = 1 << 16;

function wrong(what: string): never {
  throw new Error(`the recording's index is damaged (${what})`);
}

function whole(value: unknown, from: number, to: number, what: string): void {
  if (!Number.isInteger(value) || (value as number) < from || (value as number) > to) wrong(what);
}

function list(value: unknown, most: number, what: string): void {
  if (!Array.isArray(value) || value.length > most) wrong(what);
}

function text(value: unknown, what: string): void {
  if (typeof value !== "string" || value === "") wrong(what);
}

function fileIsSound(f: { file: unknown; bytes: unknown } | undefined, what: string): void {
  text(f?.file, `${what}.file`);
  whole(f?.bytes, 0, MAX_FILE_BYTES, `${what}.bytes`);
}

function columnFileIsSound(f: Index["start"] | undefined, what: string): void {
  fileIsSound(f, what);
  whole(f?.unpacked, 0, MAX_FILE_BYTES, `${what}.unpacked`);
}

/** The chunks follow one another from the first frame to the last. */
function chunksAreSound({ chunks, worlds, frames }: Index): void {
  let next = frames.first;
  chunks.forEach((c: ChunkEntry, k) => {
    const what = `chunks[${k}]`;
    columnFileIsSound(c, what);
    whole(c.firstFrame, next, next, `${what}.firstFrame`);
    whole(c.frames, 1, SECOND * SECONDS, `${what}.frames`);
    whole(c.world, 0, worlds.length - 1, `${what}.world`);
    next += c.frames;
  });
  whole(frames.last, next - 1, next - 1, "frames.last");
}

export function checkShape(index: Index): void {
  const { frames, chunks, worlds, columns, heights, allyTeams } = index;
  whole(frames?.first, -MAX_FRAME, MAX_FRAME, "frames.first");
  whole(frames.last, frames.first, MAX_FRAME, "frames.last");
  whole(
    frames.count,
    frames.last - frames.first + 1,
    frames.last - frames.first + 1,
    "frames.count",
  );
  whole(frames.perSecond, 1, MAX_RATE, "frames.perSecond");
  whole(allyTeams ?? 0, 0, MAX_ALLY_TEAMS, "allyTeams");
  list(chunks, MAX_CHUNKS, "chunks");
  list(worlds, MAX_CHUNKS, "worlds");
  list(columns, MAX_COLUMNS, "columns");
  columnFileIsSound(index.start, "start");
  fileIsSound(heights?.full, "heights.full");
  fileIsSound(heights?.coarse, "heights.coarse");
  worlds.forEach((w, k) => {
    columnFileIsSound(w, `worlds[${k}]`);
  });
  columns.forEach((c, k) => {
    text(c?.name, `columns[${k}].name`);
    text(c.encoding, `columns[${k}].encoding`);
    if (c.step !== undefined && !Number.isFinite(c.step)) wrong(`columns[${k}].step`);
  });
  chunksAreSound(index);
}
