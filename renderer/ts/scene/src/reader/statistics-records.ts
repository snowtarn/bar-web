// The team statistics and the game event log as plain values.
import {
  GameEventRecord,
  GameEvents,
  STATISTICS_FLOATS,
  STATISTICS_INTS,
  TeamStatistics as TeamStatisticsLayout,
  TeamStatisticsRecord,
} from "./layout.ts";

export type StatisticName = (typeof STATISTICS_FLOATS)[number] | (typeof STATISTICS_INTS)[number];

/** A team's running totals since the game's start (the engine's TeamStatistics). */
export type TeamStatistic = { team: number; present: boolean } & Record<StatisticName, number>;

export interface TeamStatistics {
  frame: number; // the frame the values are from (-1: never written)
  historyFrames: number; // the engine's own history interval
  teams: TeamStatistic[];
}

export interface GameEventInfo {
  frame: number;
  kind: number; // GameEventKind
  team: number; // 255: an ally team's event
  allyTeam: number;
  def: number; // unit definition, or weapon definition for a launch
  unitId: number;
}

export interface GameEventLog {
  count: number; // records in the log
  lost: number; // events after it was full
  events: GameEventInfo[]; // the records asked for
}

export function parseTeamStatistics(bytes: Uint8Array): TeamStatistics {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint32(TeamStatisticsLayout.count, true);
  const size = view.getUint32(TeamStatisticsLayout.recordBytes, true);
  const first = view.getUint32(TeamStatisticsLayout.recordsOffset, true);
  const teams: TeamStatistic[] = [];
  for (let team = 0; team < count; team++) {
    const at = first + team * size;
    const record = {
      team,
      present: (view.getUint32(at + TeamStatisticsRecord.flags, true) & 1) !== 0,
    } as TeamStatistic;
    STATISTICS_FLOATS.forEach((name, i) => {
      record[name] = view.getFloat32(at + TeamStatisticsRecord.floats + 4 * i, true);
    });
    STATISTICS_INTS.forEach((name, i) => {
      record[name] = view.getInt32(at + TeamStatisticsRecord.ints + 4 * i, true);
    });
    teams.push(record);
  }
  return {
    frame: view.getInt32(TeamStatisticsLayout.frame, true),
    historyFrames: view.getUint32(TeamStatisticsLayout.historyFrames, true),
    teams,
  };
}

/** The log's header and its records from index `from` on (`bytes`: the header, then those records). */
export function parseGameEvents(bytes: Uint8Array, from: number): GameEventLog {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint32(GameEvents.count, true);
  const start = Math.min(from, count);
  const events: GameEventInfo[] = [];
  for (let i = start; i < count; i++) {
    const at = GameEvents.headerBytes + (i - start) * GameEventRecord.bytes;
    const packed = view.getUint32(at + GameEventRecord.kindTeamAlly, true);
    events.push({
      frame: view.getInt32(at + GameEventRecord.frame, true),
      kind: packed & 0xff,
      team: (packed >>> 8) & 0xff,
      allyTeam: (packed >>> 16) & 0xff,
      def: view.getUint32(at + GameEventRecord.def, true),
      unitId: view.getUint32(at + GameEventRecord.unitId, true),
    });
  }
  return { count, lost: view.getUint32(GameEvents.lost, true), events };
}
