// The engine side's answer to an orders request (several units' queues and
// rally orders as of one frame, docs/snapshot.md "Several units' orders"),
// from the units' details as the recording's details track holds them:
// written into the block's orders answer as the exporter writes it. Each unit
// gets the exporter's share of the pool, its rally orders first given room.
import {
  OrdersAnswer as Answer,
  DetailsAnswer as Details,
  OrdersEntry as Entry,
  MAX_DETAIL_COMMANDS,
  MAX_ORDER_UNITS,
  MAX_RALLY_COMMANDS,
  ORDER_POOL_RECORDS,
  OrdersStatus,
  OrdersRequest as Request,
} from "../../../scene/dist/interface.js";
import type { DetailsFrame, DetailsState } from "./details-track.ts";

const COMMAND_BYTES = 32;
const FIXED_BYTES = Details.humanName - Details.status; // the recorded bytes before the commands
// Words of the recorded bytes (from the details answer's `status`).
const Recorded = {
  commandCount: (Details.commandCount - Details.status) / 4,
  commandsWritten: (Details.commandsWritten - Details.status) / 4,
  rallyCount: (Details.rallyCount - Details.status) / 4,
  rallyWritten: (Details.rallyWritten - Details.status) / 4,
};

export interface OrderCounts {
  commandCount: number;
  commandsWritten: number;
  rallyCount: number;
  rallyWritten: number;
}

/** How `capacity` records are shared by a queue and rally orders (the exporter's rule). */
export function shareRecords(capacity: number, queue: number, rally: number): OrderCounts {
  const rallyWritten = Math.min(rally, MAX_RALLY_COMMANDS, capacity);
  return {
    commandCount: queue,
    commandsWritten: Math.min(queue, capacity - rallyWritten),
    rallyCount: rally,
    rallyWritten,
  };
}

/** The records each of `count` units may take of the pool. */
export function recordsPerUnit(count: number): number {
  return Math.min(MAX_DETAIL_COMMANDS, Math.floor(ORDER_POOL_RECORDS / Math.max(count, 1)));
}

// Word `i` of recorded bytes (little-endian, at any byte offset).
function wordAt(bytes: Uint8Array, i: number): number {
  const b = i * 4;
  return (
    ((bytes[b] as number) |
      ((bytes[b + 1] as number) << 8) |
      ((bytes[b + 2] as number) << 16) |
      ((bytes[b + 3] as number) << 24)) >>>
    0
  );
}

export class OrdersAnswer {
  private readonly u8: Uint8Array;
  private readonly u32: Uint32Array;
  private readonly view: DataView;
  private readonly at: number; // the answer's offset (0: not in this block)
  private readonly request: number;
  private readonly state: DetailsState;
  private readonly units = new Uint32Array(MAX_ORDER_UNITS);
  private count = 0;
  private requestSequence = 0;
  private ready = false; // the details track's state is there

  constructor(
    buffer: ArrayBuffer,
    layout: { orders: number; ordersRequest: number },
    state: DetailsState,
  ) {
    this.u8 = new Uint8Array(buffer);
    this.u32 = new Uint32Array(buffer);
    this.view = new DataView(buffer);
    this.at = layout.orders;
    this.request = layout.ordersRequest;
    this.state = state;
    if (this.at !== 0) this.writeConstants();
  }

  /** Whether units are asked for. */
  get asking(): boolean {
    return this.count > 0;
  }

  /** A new request from the renderer, answered at once; returns whether there was one. */
  readRequest(frame: number): boolean {
    if (this.request === 0) return false;
    const sequence = this.u32[this.request / 4] as number;
    if (sequence === this.requestSequence || (sequence & 1) !== 0) return false;
    this.requestSequence = sequence;
    this.count = Math.min(this.u32[(this.request + Request.count) / 4] as number, MAX_ORDER_UNITS);
    const ids = (this.request + Request.unitIds) / 4;
    this.units.set(this.u32.subarray(ids, ids + this.count));
    if (this.ready || this.count === 0) this.write(frame);
    return true;
  }

  /** The details track's state was set afresh (a chunk's start, a seek). */
  reset(frame: number): void {
    this.ready = true;
    if (this.count > 0) this.write(frame);
  }

  /** A frame of details changes: answered again if a unit asked for changed or went. */
  changed(f: DetailsFrame): void {
    if (!this.ready || this.count === 0) return;
    if (f.units.some((u) => this.asks(u.id)) || f.gone.some((id) => this.asks(id)))
      this.write(f.frame);
  }

  private asks(id: number): boolean {
    for (let i = 0; i < this.count; i++) if (this.units[i] === id) return true;
    return false;
  }

  private writeConstants(): void {
    this.u32[(this.at + Answer.poolOffset) / 4] = Answer.pool;
    this.u32[(this.at + Answer.poolCapacity) / 4] = ORDER_POOL_RECORDS;
    this.u32[(this.at + Answer.commandBytes) / 4] = COMMAND_BYTES;
  }

  private write(frame: number): void {
    if (this.at === 0) return;
    const share = recordsPerUnit(this.count);
    const at = this.at;
    const s = this.u32[at / 4] as number;
    this.u32[at / 4] = (s | 1) >>> 0;
    let used = 0;
    for (let i = 0; i < this.count; i++)
      used += this.writeUnit(i, this.units[i] as number, used, share);
    this.u32[(at + Answer.requestSequence) / 4] = this.requestSequence;
    this.u32[(at + Answer.frame) / 4] = frame >>> 0;
    this.u32[(at + Answer.count) / 4] = this.count;
    this.u32[(at + Answer.recordsWritten) / 4] = used;
    this.u32[at / 4] = ((s | 1) + 1) >>> 0;
  }

  // Entry `i` for unit `id`, its records from pool record `first`; returns the records used.
  private writeUnit(i: number, id: number, first: number, share: number): number {
    const entry = this.at + Answer.entries + i * Entry.bytes;
    this.u8.fill(0, entry, entry + Entry.bytes);
    this.u32[(entry + Entry.unitId) / 4] = id;
    this.view.setUint16(entry + Entry.first, first, true);
    const bytes = this.state.units.get(id);
    if (!bytes) {
      this.u8[entry + Entry.status] = OrdersStatus.NoUnit;
      return 0;
    }
    const written = wordAt(bytes, Recorded.commandsWritten);
    const counts = shareRecords(
      share,
      wordAt(bytes, Recorded.commandCount),
      wordAt(bytes, Recorded.rallyCount),
    );
    const queue = Math.min(counts.commandsWritten, written);
    const rally = Math.min(counts.rallyWritten, wordAt(bytes, Recorded.rallyWritten));
    const pool = this.at + Answer.pool + first * COMMAND_BYTES;
    const commands = FIXED_BYTES;
    const rallyFrom = commands + written * COMMAND_BYTES;
    this.u8.set(bytes.subarray(commands, commands + queue * COMMAND_BYTES), pool);
    this.u8.set(
      bytes.subarray(rallyFrom, rallyFrom + rally * COMMAND_BYTES),
      pool + queue * COMMAND_BYTES,
    );
    this.view.setUint16(entry + Entry.commandsWritten, queue, true);
    this.view.setUint16(entry + Entry.commandCount, Math.min(counts.commandCount, 0xffff), true);
    this.u8[entry + Entry.rallyWritten] = rally;
    this.u8[entry + Entry.rallyCount] = Math.min(counts.rallyCount, 0xff);
    this.u8[entry + Entry.status] = OrdersStatus.Ok;
    return queue + rally;
  }
}
