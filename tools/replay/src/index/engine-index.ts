// The engine index (replays/engine.json): replays mirrored from BAR's replay service
// without a recording, which the engine in a visitor's browser plays from their replay
// files. Same format as the replay index; each entry is `enhanced: false`, names its
// replay file under the content folder and says whether the bucket also holds the
// game version and the map the engine needs (`playable`). It also names what the engine
// page needs to open the replay without BAR's replay API: the full game version and the
// map's archive name. Pure: no files.
import { INDEX_FORMAT, INDEX_VERSION, shortGame } from "./entry.ts";

/** A mirrored replay as the bucket manifest keeps it. */
export interface MirroredReplay {
  id: string;
  /** The game's start, UTC, ISO 8601. */
  date: string;
  /** The map's name and its archive's name as BAR names them ("Isidis crack 1.1", "isidis_crack_1.1"). */
  map: string;
  mapFile: string;
  durationS: number;
  /** Player names by ally team. */
  teams: string[][];
  /** The full game version ("Beyond All Reason test-32128-210c5cc") and the engine version. */
  game: string;
  engine: string;
  /** The replay file under the content folder: demos/<file name>. */
  demo: string;
  bytes: number;
  /** When it was mirrored, UTC, ISO 8601. */
  uploaded: string;
}

export interface EngineEntry {
  id: string;
  date: string;
  uploaded: string;
  map: string;
  durationS: number;
  teams: string[][];
  game: string;
  /** The full game version, as the game's package index names it. */
  gameVersion: string;
  engine: string;
  enhanced: false;
  demo: string;
  /** The map's archive name, as BAR names it (the engine page lowercases it). */
  mapFile: string;
  playable: boolean;
  interest: number;
  /** The map's thumbnail (from replays/), where the bucket has pictures for the map. */
  thumb?: string;
  /** Its tags (tags.ts). */
  tags?: string[];
}

/** What the bucket says about a mirrored replay besides its own record. */
export interface Held {
  /** The bucket holds its game version and map. */
  playable: boolean;
}

export interface EngineIndex {
  format: string;
  version: number;
  generated: string;
  replays: EngineEntry[];
}

export const ENGINE_INDEX = "replays/engine.json";

export function engineEntry(r: MirroredReplay, held: Held): EngineEntry {
  const { playable } = held;
  return {
    id: r.id,
    date: r.date,
    uploaded: r.uploaded,
    map: r.map,
    durationS: r.durationS,
    teams: r.teams,
    game: shortGame(r.game),
    gameVersion: r.game,
    engine: r.engine,
    enhanced: false,
    demo: r.demo,
    mapFile: r.mapFile,
    playable,
    interest: 0,
  };
}

// Newest first, then by id (the same input gives the same file).
const newestFirst = (a: EngineEntry, b: EngineEntry) =>
  b.date.localeCompare(a.date) || a.id.localeCompare(b.id);

/** The index of `mirrored`; `held` says what the bucket holds for a replay (Held). */
export function buildEngineIndex(
  mirrored: MirroredReplay[],
  held: (r: MirroredReplay) => Held,
): EngineIndex {
  const replays = mirrored.map((r) => engineEntry(r, held(r))).sort(newestFirst);
  return {
    format: INDEX_FORMAT,
    version: INDEX_VERSION,
    generated: replays[0]?.date ?? "",
    replays,
  };
}
