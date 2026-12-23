// Lists that the interface rewrites whole: the builders at work, the teams' resources, the players,
// the teams' statistics. A row is an entry's life in the chunk (a builder's while it is at work, a
// team's all along), as with units: from which frame to which, its first values, and its changes,
// here the new values as they are. Named `<list>.<field>` and `<list>.now.<field>`.
import {
  BuilderListHeader,
  BuilderRecord,
  Header,
  PlayerRecord,
  TableHeader,
  TeamStateHeader,
  TeamStateRecord,
  TeamStatisticsHeader,
  TeamStatisticsRecord,
} from "../../../scene/dist/interface.js";
import { REGION_FIELDS } from "../block/block-layout.ts";
import type { RegionWrite } from "../format/frame.ts";
import type { ColumnReader } from "./columns.ts";
import { EntriesReader } from "./entries.ts";
import type { Field, FieldType } from "./records.ts";

export interface List {
  name: string;
  region: number; // its place in REGION_FIELDS
  key: string | null; // the field that says which entry it is; none: its place in the list
  words: number; // a record's
  fields: Field[]; // by their bit in `<list>.now.fields`: the list only grows
  headerWords: number;
  /** The interface's header over `count` records in `frame`. */
  header(count: number, frame: number): [at: number, value: number][];
  /** Numbers of the header that are columns: rows of `<name>.frame` and the fields. */
  now?: { name: string; fields: Field[] };
}

const RESOURCE = ["stored", "storage", "pull", "income", "expense", "share", "excess"];
const NAME_WORDS = PlayerRecord.nameBytes / 4;

const fields = (type: FieldType, at: Record<string, number>): Field[] =>
  Object.entries(at).map(([name, at]) => ({ name, at, type }));
const resources = (of: string, at: number): Field[] =>
  RESOURCE.map((name, k) => ({ name: `${of}.${name}`, at: at + 4 * k, type: "f32" }));

export const BUILDERS: List = {
  name: "builder",
  region: REGION_FIELDS.indexOf(Header.buildersOffset),
  key: "unit",
  words: BuilderRecord.bytes / 4,
  fields: [
    ...fields("u32", { unit: BuilderRecord.builderId }),
    ...fields("u8", {
      action: BuilderRecord.action,
      targetType: BuilderRecord.targetType,
      nanoPieces: BuilderRecord.nanoPieceCount,
      team: BuilderRecord.team,
    }),
    ...fields("u32", { nano: BuilderRecord.nanoPieces, target: BuilderRecord.targetId }),
    ...fields("f32", {
      x: BuilderRecord.target,
      y: BuilderRecord.target + 4,
      z: BuilderRecord.target + 8,
      radius: BuilderRecord.targetRadius,
    }),
  ],
  headerWords: BuilderListHeader.bytes / 4,
  header: (count, frame) => [
    [BuilderListHeader.frame, frame],
    [BuilderListHeader.count, count],
    [BuilderListHeader.capacity, 32000],
    [BuilderListHeader.recordBytes, BuilderRecord.bytes],
    [BuilderListHeader.recordsOffset, BuilderListHeader.bytes],
  ],
};

export const TEAMS: List & Required<Pick<List, "now">> = {
  name: "team",
  region: REGION_FIELDS.indexOf(Header.teamStatesOffset),
  key: null,
  words: TeamStateRecord.bytes / 4,
  fields: [
    ...fields("u32", { flags: TeamStateRecord.flags, units: TeamStateRecord.unitCount }),
    ...resources("metal", TeamStateRecord.metal),
    ...resources("energy", TeamStateRecord.energy),
  ],
  headerWords: TeamStateHeader.bytes / 4,
  header: (count, frame) => [
    [TeamStateHeader.frame, frame],
    [TeamStateHeader.count, count],
    [TeamStateHeader.recordBytes, TeamStateRecord.bytes],
    [TeamStateHeader.recordsOffset, TeamStateHeader.bytes],
  ],
  now: {
    name: "wind",
    fields: fields("f32", {
      x: TeamStateHeader.wind,
      y: TeamStateHeader.wind + 4,
      z: TeamStateHeader.wind + 8,
    }),
  },
};

const PLAYERS: List = {
  name: "player",
  region: REGION_FIELDS.indexOf(Header.playersOffset),
  key: null,
  words: PlayerRecord.bytes / 4,
  fields: [
    ...fields("u32", {
      id: PlayerRecord.id,
      team: PlayerRecord.team,
      flags: PlayerRecord.flags,
      ping: PlayerRecord.ping,
      rank: PlayerRecord.rank,
      country: PlayerRecord.country,
    }),
    ...fields("f32", { cpu: PlayerRecord.cpuUsage }),
    ...Array.from(
      { length: NAME_WORDS },
      (_, k): Field => ({
        name: `name${k}`,
        at: PlayerRecord.name + 4 * k,
        type: "u32",
      }),
    ),
  ],
  headerWords: TableHeader.bytes / 4,
  header: (count) => [
    [TableHeader.count, count],
    [TableHeader.recordBytes, PlayerRecord.bytes],
    [TableHeader.recordsOffset, TableHeader.bytes],
  ],
};

const S = TeamStatisticsRecord;
const HISTORY_FRAMES = 450; // the engine's own interval: 15 seconds

const STATISTICS: List = {
  name: "statistics",
  region: REGION_FIELDS.indexOf(Header.teamStatisticsOffset),
  key: null,
  words: S.bytes / 4,
  fields: [
    ...fields("u32", { flags: S.flags }),
    ...fields("f32", {
      metalUsed: S.metalUsed,
      energyUsed: S.energyUsed,
      metalProduced: S.metalProduced,
      energyProduced: S.energyProduced,
      metalExcess: S.metalExcess,
      energyExcess: S.energyExcess,
      metalReceived: S.metalReceived,
      energyReceived: S.energyReceived,
      metalSent: S.metalSent,
      energySent: S.energySent,
      damageDealt: S.damageDealt,
      damageReceived: S.damageReceived,
    }),
    ...fields("u32", {
      unitsProduced: S.unitsProduced,
      unitsDied: S.unitsDied,
      unitsReceived: S.unitsReceived,
      unitsSent: S.unitsSent,
      unitsCaptured: S.unitsCaptured,
      unitsOutCaptured: S.unitsOutCaptured,
      unitsKilled: S.unitsKilled,
    }),
  ],
  headerWords: TeamStatisticsHeader.bytes / 4,
  header: (count, frame) => [
    [TeamStatisticsHeader.frame, frame],
    [TeamStatisticsHeader.count, count],
    [TeamStatisticsHeader.recordBytes, S.bytes],
    [TeamStatisticsHeader.recordsOffset, TeamStatisticsHeader.bytes],
    [TeamStatisticsHeader.historyFrames, HISTORY_FRAMES],
  ],
};

export const LISTS: List[] = [BUILDERS, TEAMS, PLAYERS, STATISTICS];

/** A region's sequence: even, and another one in every frame. */
export const sequenceIn = (frame: number): number => (2 * (frame + 2)) >>> 0;

/** The region of a list as the interface has it. */
export function regionOf(l: List, records: Uint32Array, frame: number): RegionWrite {
  const words = new Uint32Array(l.headerWords + records.length);
  words[0] = sequenceIn(frame);
  for (const [at, value] of l.header(records.length / l.words, frame)) words[at / 4] = value;
  words.set(records, l.headerWords);
  return { region: l.region, words };
}

/** What a list's header has besides, by the frame it changes in. */
class NowReader {
  private readonly frames: Uint32Array;
  private readonly columns: { at: number; bits: Uint32Array }[];
  private row = -1; // the one that holds

  constructor(c: ColumnReader, { name, fields }: NonNullable<List["now"]>) {
    this.frames = c.values(`${name}.frame`);
    this.columns = fields.map((f) => ({
      at: f.at / 4,
      bits: new Uint32Array(c.floats(`${name}.${f.name}`).buffer),
    }));
  }

  /** Goes on to frame `t`: whether it changes. */
  next(t: number): boolean {
    const before = this.row;
    while ((this.frames[this.row + 1] ?? Number.POSITIVE_INFINITY) <= t) this.row++;
    return this.row !== before;
  }

  putInto(region: Uint32Array): void {
    for (const { at, bits } of this.columns) region[at] = bits[this.row] ?? 0;
  }
}

/** One list, read frame by frame. */
export class ListReader {
  private readonly list: List;
  private readonly entries: EntriesReader;
  private readonly now: NowReader | null;

  constructor(c: ColumnReader, list: List) {
    this.list = list;
    this.now = list.now ? new NowReader(c, list.now) : null;
    this.entries = new EntriesReader(c, list.name, list.fields, list.words);
  }

  /**
   * Goes on to frame `t`, the one after the last; the region if it is another one now. In the
   * chunk's first frame it is given even if it is empty: what the chunk before left is over.
   */
  next(t: number, frame: number): RegionWrite | null {
    const e = this.entries;
    const another = this.now?.next(t) ?? false;
    const changed = e.next(t).length > 0 || t === 0 || e.comesOrGoes(t) || another;
    if (!changed) return null;
    const region = regionOf(this.list, e.records(t), frame);
    this.now?.putInto(region.words);
    return region;
  }
}
