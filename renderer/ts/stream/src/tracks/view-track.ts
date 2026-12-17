// Every ally team's view as a recording carries it: for each ally team the
// view flags of each unit id (a byte), its line-of-sight grid (made every 15
// frames) and its radar contacts' position errors. The recorder stores what
// changed (engine/recorder/RecorderTracks.h); a chunk's view file holds the
// state at the chunk's start, then each frame's changes, so it decodes on its
// own. A player publishes one ally team's part of it into the block's view
// (on-request.ts), as the engine side does for the team a renderer asks for.
//
// Version 2: a radar contact's error is stored as its residual from its
// prediction (the last error plus its last step: the engine moves the error
// a constant step each frame between its slow updates), in 1/16 elmo unless
// the file is lossless.
import { ByteSink, ByteSource, unzigzag, WordColumn, zigzag } from "../format/columns.ts";
import { Predictor } from "../format/predictor.ts";
import {
  FLOAT_BITS,
  floatSteps,
  type Quantiser,
  residual,
  unresidual,
} from "../format/quantise.ts";
import {
  encodeTrackFile,
  readTrackHeader,
  type TrackKind,
  type TrackReader,
} from "./track-file.ts";

const VIEW_FILE: TrackKind = { name: "view", magic: 0x56535242 /* "BRSV" */, version: 2 };
const RADAR_STEPS = 16; // radar errors in 1/16 elmo (quantised files)

// Each ally team's radar errors as both sides hold them: a contact is
// predicted from its previous list only if it was in it.
class RadarErrors {
  private readonly teams: { values: Predictor; ids: Set<number> }[];
  private readonly q: Quantiser;

  constructor(allyTeams: number, quantised: boolean) {
    this.teams = Array.from({ length: allyTeams }, () => ({
      values: new Predictor(3),
      ids: new Set(),
    }));
    this.q = quantised ? floatSteps(RADAR_STEPS) : FLOAT_BITS;
  }

  // A new list's ids: contacts not in the team's previous list are not predicted.
  begin(allyTeam: number, ids: number[]): void {
    const team = this.teams[allyTeam];
    if (!team) return;
    const now = new Set(ids);
    for (const id of team.ids) if (!now.has(id)) team.values.forget(id);
    team.ids = now;
  }

  encode(allyTeam: number, id: number, c: number, word: number): number {
    const p = (this.teams[allyTeam] as { values: Predictor }).values;
    const v = this.q.toInt(word);
    const r = residual(this.q, v, p.predict(id, c));
    p.hold(id, c, v);
    return zigzag(r);
  }

  decode(allyTeam: number, id: number, c: number, stored: number): number {
    const p = (this.teams[allyTeam] as { values: Predictor }).values;
    const v = unresidual(this.q, p.predict(id, c), unzigzag(stored));
    p.hold(id, c, v);
    return this.q.fromInt(v);
  }

  known(allyTeam: number, id: number): void {
    this.teams[allyTeam]?.values.markKnown(id);
  }
}
const RADAR_WORDS = 4; // id, error x, y, z

export interface ViewTeamChange {
  allyTeam: number;
  flags: Uint32Array | null; // (id, flags) pairs
  grid: Uint8Array | null; // the new grid
  radar: Uint32Array | null; // the new list of radar contacts, RADAR_WORDS each
}

export interface ViewFrame {
  frame: number;
  teams: ViewTeamChange[]; // only teams with a change
}

interface ViewTeam {
  flags: Uint8Array; // per unit id
  grid: Uint8Array | null;
  radar: Uint32Array;
}

// Every ally team's view as of some frame.
export class ViewState {
  readonly teams: ViewTeam[];

  constructor(maxUnits: number, allyTeams: number) {
    this.teams = Array.from({ length: allyTeams }, () => ({
      flags: new Uint8Array(maxUnits),
      grid: null,
      radar: new Uint32Array(0),
    }));
  }

  get maxUnits(): number {
    return this.teams[0]?.flags.length ?? 0;
  }

  apply(f: ViewFrame): void {
    for (const change of f.teams) {
      const team = this.teams[change.allyTeam];
      if (!team) continue;
      const pairs = change.flags;
      if (pairs)
        for (let i = 0; i + 1 < pairs.length; i += 2)
          if ((pairs[i] as number) < team.flags.length)
            team.flags[pairs[i] as number] = pairs[i + 1] as number;
      if (change.grid) team.grid = change.grid;
      if (change.radar) team.radar = change.radar;
    }
  }

  // The whole state as changes from nothing (a chunk's start).
  asChanges(frame: number): ViewFrame {
    return {
      frame,
      teams: this.teams.map((team, allyTeam) => {
        const pairs: number[] = [];
        team.flags.forEach((value, id) => {
          if (value !== 0) pairs.push(id, value);
        });
        return {
          allyTeam,
          flags: Uint32Array.from(pairs),
          grid: team.grid,
          radar: team.radar,
        };
      }),
    };
  }
}

class ViewColumns {
  readonly counts = new ByteSink();
  readonly flagIds = new WordColumn();
  readonly flagValues = new WordColumn();
  readonly radarIds = new WordColumn();
  readonly radarValues = new WordColumn();
  readonly grids = new ByteSink();
  private readonly lastGrid = new Map<number, Uint8Array>();
  private readonly allyTeams: number;
  private readonly radarErrors: RadarErrors;

  constructor(allyTeams: number, quantised: boolean) {
    this.allyTeams = allyTeams;
    this.radarErrors = new RadarErrors(allyTeams, quantised);
  }

  frame(f: ViewFrame): void {
    const byTeam = new Map(f.teams.map((t) => [t.allyTeam, t]));
    for (let t = 0; t < this.allyTeams; t++) this.team(t, byTeam.get(t));
  }

  private team(allyTeam: number, change: ViewTeamChange | undefined): void {
    const pairs = change?.flags ?? new Uint32Array(0);
    this.counts.varint(pairs.length / 2);
    let lastId = 0;
    for (let i = 0; i + 1 < pairs.length; i += 2) {
      this.flagIds.push(zigzag((pairs[i] as number) - lastId));
      lastId = pairs[i] as number;
      this.flagValues.push(pairs[i + 1] as number);
    }
    const radar = change?.radar ?? null;
    this.counts.varint(radar ? 1 + radar.length / RADAR_WORDS : 0);
    let lastRadar = 0;
    if (radar) this.radarErrors.begin(allyTeam, radarIdsOf(radar));
    for (let i = 0; radar && i < radar.length; i += RADAR_WORDS) {
      const id = radar[i] as number;
      this.radarIds.push(zigzag(id - lastRadar));
      lastRadar = id;
      for (let k = 1; k < RADAR_WORDS; k++)
        this.radarValues.push(this.radarErrors.encode(allyTeam, id, k - 1, radar[i + k] as number));
      this.radarErrors.known(allyTeam, id);
    }
    const grid = change?.grid ?? null;
    this.counts.varint(grid ? 1 : 0);
    if (!grid) return;
    const before = this.lastGrid.get(allyTeam);
    const xored = grid.map((cell, i) => cell ^ (before?.[i] ?? 0));
    this.grids.raw(xored);
    this.lastGrid.set(allyTeam, grid);
  }

  encode(sink: ByteSink): void {
    sink.raw(this.counts.bytes());
    for (const c of [this.flagIds, this.flagValues, this.radarIds, this.radarValues])
      sink.words(c.values());
    sink.raw(this.grids.bytes());
  }
}

const radarIdsOf = (radar: Uint32Array) =>
  Array.from({ length: radar.length / RADAR_WORDS }, (_, i) => radar[i * RADAR_WORDS] as number);

// A chunk's view file: the state at its start, then frames [firstFrame, firstFrame + count).
export function encodeViewChunk(
  start: ViewState,
  firstFrame: number,
  count: number,
  frames: ViewFrame[],
  quantised = false,
): Uint8Array {
  const columns = new ViewColumns(start.teams.length, quantised);
  columns.frame(start.asChanges(firstFrame - 1));
  return encodeTrackFile(
    VIEW_FILE,
    { firstFrame, count },
    [start.teams.length, start.maxUnits, quantised ? 1 : 0],
    columns,
    frames,
    (frame) => ({ frame, teams: [] }),
  );
}

export function viewChunkReader(
  bytes: Uint8Array,
): TrackReader<ViewFrame> & { allyTeams: number; maxUnits: number } {
  const source = new ByteSource(bytes);
  const { firstFrame, count, own } = readTrackHeader(source, VIEW_FILE);
  const [allyTeams, maxUnits, quantised] = own;
  const counts = new ByteSource(source.raw());
  const [flagIds, flagValues, radarIds, radarValues] = [0, 1, 2, 3].map(() =>
    cursorOf(source.words()),
  ) as [Next, Next, Next, Next];
  const grids = new ByteSource(source.raw());
  const lastGrid = new Map<number, Uint8Array>();
  const errors = new RadarErrors(allyTeams, quantised === 1);
  const team = (allyTeam: number): ViewTeamChange | null => {
    const nFlags = counts.varint();
    const flags = new Uint32Array(nFlags * 2);
    let id = 0;
    for (let i = 0; i < nFlags; i++) {
      id += unzigzag(flagIds());
      flags[2 * i] = id;
      flags[2 * i + 1] = flagValues();
    }
    const radarCount = counts.varint();
    let radar: Uint32Array | null = null;
    if (radarCount > 0) {
      radar = new Uint32Array((radarCount - 1) * RADAR_WORDS);
      let rid = 0;
      for (let i = 0; i < radar.length; i += RADAR_WORDS) {
        rid += unzigzag(radarIds());
        radar[i] = rid;
      }
      errors.begin(allyTeam, radarIdsOf(radar));
      for (let i = 0; i < radar.length; i += RADAR_WORDS) {
        const id = radar[i] as number;
        for (let k = 1; k < RADAR_WORDS; k++)
          radar[i + k] = errors.decode(allyTeam, id, k - 1, radarValues());
        errors.known(allyTeam, id);
      }
    }
    let grid: Uint8Array | null = null;
    if (counts.varint() === 1) {
      const before = lastGrid.get(allyTeam);
      grid = grids.raw().map((cell, i) => cell ^ (before?.[i] ?? 0));
      lastGrid.set(allyTeam, grid);
    }
    return nFlags > 0 || radar || grid
      ? { allyTeam, flags: nFlags > 0 ? flags : null, grid, radar }
      : null;
  };
  const frame = (n: number): ViewFrame => {
    const teams: ViewTeamChange[] = [];
    for (let t = 0; t < allyTeams; t++) {
      const change = team(t);
      if (change) teams.push(change);
    }
    return { frame: n, teams };
  };
  const start = frame(firstFrame - 1);
  let at = 0;
  const next = () => {
    if (at >= count) throw new Error("view chunk read past its end");
    return frame(firstFrame + at++);
  };
  return { firstFrame, count, allyTeams, maxUnits, start, next };
}

type Next = () => number;

function cursorOf(values: Uint32Array): Next {
  let at = 0;
  return () => {
    if (at >= values.length) throw new Error("view column read past its end");
    return values[at++] as number;
  };
}
