// The engine side's answers to what a renderer asks for, from a
// recording's tracks: the view of the ally team asked for (view-track.ts) and
// the details of the unit asked for (details-track.ts), written into the
// block's view and details regions as the exporter writes them
// (docs/snapshot.md, "The view" and "Unit details"). These regions are written
// only here (on the page's thread), never by the decoder.
import type { Layout } from "../block/block-layout.ts";
import type { DetailsFrame } from "./details-track.ts";
import { DetailsState } from "./details-track.ts";
import { OrdersAnswer } from "./orders-answer.ts";
import { UnitReports } from "./unit-reports.ts";
import { type ViewFrame, ViewState } from "./view-track.ts";

const NO_ALLY_TEAM = -1;
const NO_UNIT = 0xffffffff;
const RADAR_WORDS = 4;

// Words of the view status (ViewStatus) and of each part's header (ViewPartHeader).
const Status = {
  sequence: 0,
  allyTeam: 1,
  sinceFrame: 2,
  requestSequence: 3,
  flags: 4,
  grid: 6,
  radar: 10,
};
const Part = { sequence: 0, frame: 1, allyTeam: 2, count: 3, bytes: 16 };

// Details answer (DetailsAnswer): fields the player writes, and where the recorded bytes go.
const Answer = {
  bytes: 4096,
  sequence: 0,
  requestSequence: 4,
  unitId: 8,
  frame: 12,
  status: 16,
  commandsOffset: 80,
  commandBytes: 84,
  names: 128,
  namesEnd: 448,
  commands: 512,
};
const FIXED_BYTES = Answer.names - Answer.status; // the recorded bytes before the commands
const STATUS_NO_UNIT = 2;
const COMMAND_BYTES = 32;

// What answers from a track: its state from a chunk's start, then frame by frame.
export interface TrackAnswer<F> {
  reset(start: F, frame: number): void;
  apply(f: F): void;
}

// A sequence lock written by one writer: odd while writing.
function locked(u32: Uint32Array, at: number, write: () => void): void {
  const s = u32[at] as number;
  u32[at] = (s | 1) >>> 0;
  write();
  u32[at] = ((s | 1) + 1) >>> 0;
}

export class ViewAnswer implements TrackAnswer<ViewFrame> {
  readonly state: ViewState;
  private readonly u8: Uint8Array;
  private readonly u32: Uint32Array;
  private readonly view: number; // byte offset of the status
  private readonly request: number;
  private requestSequence = 0;
  private allyTeam = NO_ALLY_TEAM;
  private ready = false; // the track's state is there (it is asked for when first needed)

  constructor(buffer: ArrayBuffer, layout: Layout, allyTeams: number) {
    this.u8 = new Uint8Array(buffer);
    this.u32 = new Uint32Array(buffer);
    this.view = layout.view;
    this.request = layout.viewRequest;
    this.state = new ViewState(this.word(Status.flags + 1), allyTeams);
  }

  // The ally team shown (-1: none).
  get shown(): number {
    return this.allyTeam;
  }

  // A new request from the renderer, applied at once (also while paused);
  // returns whether there was one.
  readRequest(frame: number): boolean {
    const sequence = this.u32[this.request / 4] as number;
    if (sequence === this.requestSequence || (sequence & 1) !== 0) return false;
    this.requestSequence = sequence;
    const asked = (this.u32[this.request / 4 + 1] as number) | 0;
    this.allyTeam = asked >= 0 && asked < this.state.teams.length ? asked : NO_ALLY_TEAM;
    if (this.ready || this.allyTeam === NO_ALLY_TEAM) this.writeStatus(frame);
    return true;
  }

  // Answers the request: the status, then (for an ally team) all three parts.
  private writeStatus(frame: number): void {
    locked(this.u32, this.view / 4, () => {
      this.u32[this.view / 4 + Status.allyTeam] = this.allyTeam >>> 0;
      this.u32[this.view / 4 + Status.sinceFrame] = frame >>> 0;
      this.u32[this.view / 4 + Status.requestSequence] = this.requestSequence;
    });
    if (this.allyTeam !== NO_ALLY_TEAM) this.writeAll(frame);
  }

  // The track's state starts again (a chunk's start, after a seek or when it was asked for).
  reset(start: ViewFrame, frame: number): void {
    for (const team of this.state.teams) {
      team.flags.fill(0);
      team.grid = null;
      team.radar = new Uint32Array(0);
    }
    this.state.apply(start);
    const first = !this.ready;
    this.ready = true;
    if (first) this.writeStatus(frame);
    else if (this.allyTeam !== NO_ALLY_TEAM) this.writeAll(frame);
  }

  // A frame's changes; the ally team shown gets its flags, radar errors and new grid.
  apply(f: ViewFrame): void {
    this.state.apply(f);
    if (this.allyTeam === NO_ALLY_TEAM || !this.ready) return;
    const change = f.teams.find((t) => t.allyTeam === this.allyTeam);
    this.writeFlags(f.frame, change?.flags ?? null);
    this.writeRadar(f.frame);
    if (change?.grid) this.writeGrid(f.frame);
  }

  private word(index: number): number {
    return this.u32[this.view / 4 + index] as number;
  }

  private part(statusWord: number): number {
    return this.view + this.word(statusWord);
  }

  private writeAll(frame: number): void {
    this.writeFlags(frame, null);
    this.writeGrid(frame);
    this.writeRadar(frame);
  }

  private header(at: number, frame: number, count: number): void {
    this.u32[at / 4 + Part.frame] = frame >>> 0;
    this.u32[at / 4 + Part.allyTeam] = this.allyTeam >>> 0;
    this.u32[at / 4 + Part.count] = count;
  }

  // The changed bytes, or (pairs null) every byte of the team's flags.
  private writeFlags(frame: number, pairs: Uint32Array | null): void {
    const at = this.part(Status.flags);
    const team = this.state.teams[this.allyTeam];
    if (!team) return;
    locked(this.u32, at / 4, () => {
      const bytes = at + Part.bytes;
      if (pairs)
        for (let i = 0; i + 1 < pairs.length; i += 2) {
          const id = pairs[i] as number;
          if (id < team.flags.length) this.u8[bytes + id] = pairs[i + 1] as number;
        }
      else this.u8.set(team.flags, bytes);
      this.header(at, frame, pairs ? pairs.length / 2 : team.flags.length);
    });
  }

  private writeGrid(frame: number): void {
    const team = this.state.teams[this.allyTeam];
    if (!team?.grid) return;
    const at = this.part(Status.grid);
    const grid = team.grid;
    locked(this.u32, at / 4, () => {
      this.u8.set(grid.subarray(0, this.cells), at + Part.bytes);
      this.header(at, frame, 0);
    });
  }

  private get cells(): number {
    return this.word(Status.grid + 1) * this.word(Status.grid + 2);
  }

  private writeRadar(frame: number): void {
    const team = this.state.teams[this.allyTeam];
    if (!team) return;
    const at = this.part(Status.radar);
    const capacity = this.word(Status.radar + 1);
    const records = Math.min(team.radar.length / RADAR_WORDS, capacity);
    locked(this.u32, at / 4, () => {
      this.u32.set(team.radar.subarray(0, records * RADAR_WORDS), (at + Part.bytes) / 4);
      this.header(at, frame, records);
    });
  }
}

// The details of the unit asked for, and (from the same track's state) the
// orders of the units asked for together.
export class DetailsAnswer implements TrackAnswer<DetailsFrame> {
  readonly state = new DetailsState();
  readonly reports = new UnitReports();
  readonly orders: OrdersAnswer;
  private readonly u8: Uint8Array;
  private readonly u32: Uint32Array;
  private readonly answer: number;
  private readonly request: number;
  private requestSequence = 0;
  private unitId = NO_UNIT;
  private ready = false; // the track's state is there

  constructor(buffer: ArrayBuffer, layout: Layout) {
    this.u8 = new Uint8Array(buffer);
    this.u32 = new Uint32Array(buffer);
    this.answer = layout.details;
    this.request = layout.detailsRequest;
    this.orders = new OrdersAnswer(buffer, layout, this.state);
  }

  // The unit asked for (NO_UNIT: none).
  get asked(): number {
    return this.unitId;
  }

  // A new request from the renderer, answered at once; returns whether there was one.
  readRequest(frame: number): boolean {
    const sequence = this.u32[this.request / 4] as number;
    if (sequence === this.requestSequence || (sequence & 1) !== 0) return false;
    this.requestSequence = sequence;
    this.unitId = this.u32[this.request / 4 + 1] as number;
    if (this.unitId !== NO_UNIT && this.ready) this.write(frame);
    return true;
  }

  reset(start: DetailsFrame, frame: number): void {
    this.reports.reset();
    this.reports.apply(start);
    this.state.units.clear();
    this.state.apply(start);
    this.ready = true;
    if (this.unitId !== NO_UNIT) this.write(frame);
    this.orders.reset(frame);
  }

  // A frame's changes; the unit asked for is answered again when its details changed or it went.
  apply(f: DetailsFrame): void {
    this.state.apply(f);
    this.reports.apply(f);
    this.orders.changed(f);
    if (this.unitId === NO_UNIT || !this.ready) return;
    if (f.units.some((u) => u.id === this.unitId) || f.gone.includes(this.unitId))
      this.write(f.frame);
  }

  private write(frame: number): void {
    const at = this.answer;
    const bytes = this.state.units.get(this.unitId);
    locked(this.u32, at / 4, () => {
      this.u8.fill(0, at + 4, at + Answer.bytes);
      this.u32[(at + Answer.requestSequence) / 4] = this.requestSequence;
      this.u32[(at + Answer.unitId) / 4] = this.unitId;
      this.u32[(at + Answer.frame) / 4] = frame >>> 0;
      if (!bytes) {
        this.u32[(at + Answer.status) / 4] = STATUS_NO_UNIT;
        return;
      }
      this.u8.set(bytes.subarray(0, FIXED_BYTES), at + Answer.status);
      const def = new DataView(bytes.buffer, bytes.byteOffset).getUint16(4, true);
      const names = this.state.names.get(def)?.bytes;
      if (names) this.u8.set(names.subarray(0, Answer.namesEnd - Answer.names), at + Answer.names);
      const commands = bytes.subarray(FIXED_BYTES, FIXED_BYTES + Answer.bytes - Answer.commands);
      this.u8.set(commands, at + Answer.commands);
      this.u32[(at + Answer.commandsOffset) / 4] = Answer.commands;
      this.u32[(at + Answer.commandBytes) / 4] = COMMAND_BYTES;
    });
  }
}
