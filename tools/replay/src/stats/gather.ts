// A replay's statistics gathered frame by frame from a block a renderer reads
// as the engine viewer gathers them live
// (pages/player/data/live-stats.mjs): units per team from the team states,
// damage from the engine's team statistics, markers from its game event log.
// The block comes from the decoded stream (sources.ts streamFrames) or, while
// a replay is recorded, from the raw recording (rawFrames): the
// statistics read only fields that the stream keeps exactly.

import { LiveStats, liveFeeder } from "../../../../pages/player/data/live-stats.mjs";
import { InterfaceReader } from "../../../../renderer/ts/scene/src/reader/interface-reader.ts";
import type { PlayerInfo } from "../../../../renderer/ts/scene/src/reader/team-records.ts";
import { notePlayers } from "./players.ts";

export interface FrameRange {
  first: number;
  last: number;
  perSecond: number;
}

// The block after one frame, with that frame's number.
export interface BlockFrame {
  frame: number;
  block: ArrayBuffer;
}

export interface Gathered {
  result: Record<string, unknown>;
  reader: InterfaceReader;
  frames: FrameRange;
  /** Everyone in the player table at any frame; who played at any frame is a player (players.ts). */
  players: PlayerInfo[];
}

/** Feeds every frame's block to the statistics; the range is known only at the end. */
export async function gather(frames: AsyncIterable<BlockFrame>, perSecond = 30): Promise<Gathered> {
  let reader: InterfaceReader | null = null;
  let live: LiveStats | null = null;
  let feed: (() => void) | null = null;
  let teams: ReturnType<InterfaceReader["readTeams"]> = null;
  const players = new Map<number, PlayerInfo>();
  let playersSequence = -1;
  const range: FrameRange = { first: 0, last: 0, perSecond };
  for await (const f of frames) {
    if (!reader || !live || !feed) {
      const r = new InterfaceReader(f.block, 0);
      reader = r;
      range.first = f.frame;
      live = new LiveStats({ firstFrame: f.frame, lastFrame: () => range.last, perSecond });
      feed = liveFeeder(
        {
          teams: () => teams,
          teamStates: () => r.readTeamStates(),
          teamStatistics: () => r.readTeamStatistics(),
          gameEvents: (from: number) => r.readGameEvents(from),
        },
        live,
      );
    }
    range.last = f.frame;
    teams ??= reader.readTeams();
    if (reader.playersSequence !== playersSequence) {
      playersSequence = reader.playersSequence;
      notePlayers(players, reader.readPlayers());
    }
    feed();
  }
  if (!reader || !live) throw new Error("no frames");
  const result = live.result() as unknown as Record<string, unknown>;
  return { result, reader, frames: range, players: [...players.values()] };
}
