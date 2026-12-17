// The selected units' orders, kept by unit, from the orders answers: the
// selection's first MAX_ORDER_UNITS units are asked for in one request,
// again whenever the selection changes, and the source answers all of them as
// of one frame (and again every 10 frames), so a group's orders are current
// together. Each unit's queue is followed by a factory's rally orders (BAR
// draws a factory's rally orders and not its build queue, which has no places).
// Nothing selected: the request is taken back. Queues of units no longer
// selected are forgotten; after a seek (restart) all are, since they are from
// the time before, and the request is asked again. Nothing is allocated per frame.
import {
  COMMAND_RECORD_WORDS,
  MAX_ORDER_UNITS,
  OrdersAnswer,
  OrdersEntry,
  OrdersStatus,
} from "../reader/layout.ts";
import { OrderQueue } from "./order-queue.ts";

export { MAX_ORDER_UNITS };

const NO_UNIT = 0xffffffff;

/** Where the orders are asked for and read (InterfaceReader has it). */
export interface OrdersSource {
  readonly ordersSequence: number;
  /** Asks for the first `count` units of `units`; returns the request's sequence. */
  requestOrders(units: UnitList, count: number): number;
  /** Copies the answer's words into `into`; false while it is being written. */
  readOrdersInto(into: Uint32Array): boolean;
}

/** The units wanted: the first MAX_ORDER_UNITS are kept. */
export interface UnitList {
  readonly size: number;
  idAt(i: number): number;
}

export class OrderBook {
  readonly queues: OrderQueue[] = Array.from({ length: MAX_ORDER_UNITS }, () => new OrderQueue());
  private readonly unitOf = new Uint32Array(MAX_ORDER_UNITS).fill(NO_UNIT);
  private readonly asked = new Uint32Array(MAX_ORDER_UNITS);
  private askedCount = 0;
  private since = 0; // the sequence of the request an answer must answer (or a later one)
  private readonly words = new Uint32Array(OrdersAnswer.bytes / 4);
  private readonly bytes = new DataView(this.words.buffer);
  private readonly answer = { words: this.words, floats: new Float32Array(this.words.buffer) };
  private readonly source: OrdersSource;
  private readonly maxUnits: number;
  private lastSequence = -1;

  constructor(source: OrdersSource, maxUnits: number) {
    this.source = source;
    this.maxUnits = maxUnits;
  }

  /** Unit `id`'s orders, if they were answered and it is still wanted. */
  queueOf(id: number): OrderQueue | null {
    const slot = this.unitOf.indexOf(id);
    return slot >= 0 ? (this.queues[slot] as OrderQueue) : null;
  }

  /** Once per drawn frame: asks again if the units changed, forgets units not wanted, reads a new answer. */
  update(units: UnitList): void {
    const count = Math.min(units.size, MAX_ORDER_UNITS);
    if (!this.askedFor(units, count)) this.ask(units, count);
    this.forgetOthers();
    this.read();
  }

  /** Time did not follow on: every queue kept is from the time before; the request is asked again. */
  restart(): void {
    this.unitOf.fill(NO_UNIT);
    this.lastSequence = -1;
    if (this.askedCount > 0) this.ask(this.askedList, this.askedCount);
  }

  private readonly askedList: UnitList = {
    size: MAX_ORDER_UNITS,
    idAt: (i: number) => this.asked[i] as number,
  };

  private askedFor(units: UnitList, count: number): boolean {
    if (count !== this.askedCount) return false;
    for (let i = 0; i < count; i++) if (units.idAt(i) !== this.asked[i]) return false;
    return true;
  }

  private ask(units: UnitList, count: number): void {
    for (let i = 0; i < count; i++) this.asked[i] = units.idAt(i);
    this.askedCount = count;
    this.since = this.source.requestOrders(units, count);
  }

  private forgetOthers(): void {
    for (let s = 0; s < MAX_ORDER_UNITS; s++) {
      const id = this.unitOf[s] as number;
      if (id !== NO_UNIT && !this.wanted(id)) this.unitOf[s] = NO_UNIT;
    }
  }

  private wanted(id: number): boolean {
    for (let i = 0; i < this.askedCount; i++) if (this.asked[i] === id) return true;
    return false;
  }

  // A new answer to the latest request: each wanted unit's queue and rally orders.
  private read(): void {
    const sequence = this.source.ordersSequence;
    if (sequence === this.lastSequence || (sequence & 1) !== 0) return;
    if (!this.source.readOrdersInto(this.words)) return;
    this.lastSequence = sequence;
    const w = this.words;
    if ((w[OrdersAnswer.requestSequence / 4] as number) < this.since) return;
    const count = Math.min(w[OrdersAnswer.count / 4] as number, MAX_ORDER_UNITS);
    for (let i = 0; i < count; i++) this.readEntry(OrdersAnswer.entries + i * OrdersEntry.bytes);
  }

  private readEntry(at: number): void {
    const b = this.bytes;
    if (b.getUint8(at + OrdersEntry.status) !== OrdersStatus.Ok) return;
    const id = b.getUint32(at + OrdersEntry.unitId, true);
    if (!this.wanted(id)) return;
    const slot = this.slotFor(id);
    if (slot < 0) return;
    const first = b.getUint16(at + OrdersEntry.first, true);
    const records =
      b.getUint16(at + OrdersEntry.commandsWritten, true) +
      b.getUint8(at + OrdersEntry.rallyWritten);
    const word = OrdersAnswer.pool / 4 + first * COMMAND_RECORD_WORDS;
    (this.queues[slot] as OrderQueue).decode(this.answer, word, records, this.maxUnits);
  }

  private slotFor(id: number): number {
    const slot = this.unitOf.indexOf(id);
    if (slot >= 0) return slot;
    const free = this.unitOf.indexOf(NO_UNIT);
    if (free >= 0) this.unitOf[free] = id;
    return free;
  }
}
