// What a recording is written from: the game before its first frame, and its frames in
// their order, as the recorder's raw file has them.
import { TableHeader } from "../../../../../renderer/ts/scene/dist/interface.js";
import { type HeightFiles, heightFilesOf } from "../height-files.ts";
import { Recording, type Start as RecordingStart } from "../recording.ts";
import type { GameFrame } from "../replay.ts";
import type { Start } from "./chunk-writer.ts";

export interface GameStart extends Omit<Start, "tableChanges"> {
  interfaceVersion: number; // it was recorded through
  block: Uint8Array; // the render interface's, as the first frame left it
  heightFiles: HeightFiles;
}

export interface Game extends Pick<Start, "tableChanges"> {
  start: GameStart;
  frames: AsyncIterable<GameFrame>;
}

/** The frames with their first one read already. */
async function* startingWith<F>(first: F, rest: AsyncIterator<F>): AsyncGenerator<F> {
  yield first;
  yield* { [Symbol.asyncIterator]: () => rest };
}

/** The ally teams of a team table's present teams (ally team ids 0..n-1). */
function allyTeamsOf(teams: Uint8Array): number {
  const view = new DataView(teams.buffer, teams.byteOffset, teams.byteLength);
  const count = view.getUint32(TableHeader.count, true);
  const recordBytes = view.getUint32(TableHeader.recordBytes, true);
  const recordsOffset = view.getUint32(TableHeader.recordsOffset, true);
  let n = 0;
  for (let t = 0; t < count; t++) {
    const at = recordsOffset + t * recordBytes;
    if ((view.getUint32(at + 12, true) & 1) !== 0)
      n = Math.max(n, view.getUint32(at + 4, true) + 1);
  }
  return n;
}

function rawStart({ base, features, header, replay, tables }: RecordingStart): GameStart {
  const files = heightFilesOf(base);
  return {
    interfaceVersion: header.interfaceVersion,
    block: replay.block,
    features,
    heights: files.heights,
    maxUnits: replay.layout.maxUnits,
    allyTeams: allyTeamsOf(tables[1] as Uint8Array),
    windKnown: header.additions > 0,
    heightFiles: files,
  };
}

export async function rawGame(
  path: string,
  { stablePlayers, follow }: { stablePlayers?: boolean; follow?: boolean },
): Promise<Game> {
  const recording = new Recording(stablePlayers);
  const frames = recording.frames(path, follow);
  const first = await frames.next();
  if (first.done) throw new Error(`${path}: no frames`);
  return {
    start: rawStart(recording.start as RecordingStart),
    tableChanges: recording.tableChanges,
    frames: startingWith(first.value, frames),
  };
}
