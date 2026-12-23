// What a format 7 recording is written from: the game before its first frame, and its frames in
// their order. The recorder's raw file as such a game.
import type { MapHeights } from "../../../../../renderer/ts/stream/src/format/manifest.ts";
import { heightFilesOf, writeHeightFiles } from "../height-files.ts";
import { Recording, type Start as RecordingStart } from "../recording.ts";
import type { GameFrame } from "../replay.ts";
import { allyTeamsOf } from "../write.ts";
import type { Start } from "./chunk-writer.ts";

export interface GameStart extends Omit<Start, "tableChanges"> {
  interfaceVersion: number; // it was recorded through
  block: Uint8Array; // the render interface's, as the first frame left it
  /** Writes the map's height files; their entry in the recording's index. */
  writeHeights(dir: string, encoding: string): Promise<MapHeights>;
}

export interface Game extends Pick<Start, "tableChanges"> {
  start: GameStart;
  frames: AsyncIterable<GameFrame>;
}

/** The frames with their first one read already. */
export async function* startingWith<F>(first: F, rest: AsyncIterator<F>): AsyncGenerator<F> {
  yield first;
  yield* { [Symbol.asyncIterator]: () => rest };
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
    writeHeights: (dir, encoding) => writeHeightFiles(dir, files, encoding),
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
