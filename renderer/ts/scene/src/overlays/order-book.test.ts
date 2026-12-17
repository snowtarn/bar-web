import assert from "node:assert/strict";
import { test } from "node:test";
import { OrdersAnswer, OrdersEntry, OrdersStatus } from "../reader/layout.ts";
import { Cmd } from "./command-kinds.ts";
import { OrderBook, type OrdersSource, type UnitList } from "./order-book.ts";

// A source that answers the latest request when told to: each unit asked for
// with `moves` moves to x = 10 · unit + k, and `rally` rally moves after them.
class FakeSource implements OrdersSource {
  readonly words = new Uint32Array(OrdersAnswer.bytes / 4);
  readonly bytes = new DataView(this.words.buffer);
  requests: number[][] = [];
  private requestSequence = 0;

  get ordersSequence(): number {
    return this.words[0] as number;
  }

  requestOrders(units: UnitList, count: number): number {
    this.requestSequence += 2;
    this.requests.push(Array.from({ length: count }, (_, i) => units.idAt(i)));
    return this.requestSequence;
  }

  readOrdersInto(into: Uint32Array): boolean {
    into.set(this.words);
    return true;
  }

  answer(moves: number, rally = 0, requestSequence = this.requestSequence): void {
    const ids = this.requests.at(-1) ?? [];
    this.words[OrdersAnswer.requestSequence / 4] = requestSequence;
    this.words[OrdersAnswer.count / 4] = ids.length;
    for (const [i, id] of ids.entries()) this.entry(i, id, i * (moves + rally), moves, rally);
    this.words[0] = (this.words[0] as number) + 2;
  }

  private entry(i: number, id: number, first: number, moves: number, rally: number): void {
    const at = OrdersAnswer.entries + i * OrdersEntry.bytes;
    this.bytes.setUint32(at + OrdersEntry.unitId, id, true);
    this.bytes.setUint16(at + OrdersEntry.first, first, true);
    this.bytes.setUint16(at + OrdersEntry.commandsWritten, moves, true);
    this.bytes.setUint8(at + OrdersEntry.rallyWritten, rally);
    this.bytes.setUint8(at + OrdersEntry.status, OrdersStatus.Ok);
    for (let k = 0; k < moves + rally; k++) {
      const record = OrdersAnswer.pool + (first + k) * 32;
      this.bytes.setInt32(record, Cmd.Move, true);
      this.bytes.setUint32(record + 8, 3, true);
      this.bytes.setFloat32(record + 12, 10 * id + k, true);
    }
  }
}

const list = (...ids: number[]): UnitList => ({ size: ids.length, idAt: (i) => ids[i] as number });

function setup() {
  const source = new FakeSource();
  const book = new OrderBook(source, 32000);
  return { source, book };
}

test("the selected units are asked for together, once while the selection stays", () => {
  const { source, book } = setup();
  book.update(list(1, 2, 3));
  book.update(list(1, 2, 3));
  assert.deepEqual(source.requests, [[1, 2, 3]]);
  book.update(list(1, 2));
  assert.deepEqual(source.requests, [
    [1, 2, 3],
    [1, 2],
  ]);
});

test("one answer gives every unit's queue", () => {
  const { source, book } = setup();
  book.update(list(1, 2, 3));
  source.answer(2);
  book.update(list(1, 2, 3));
  assert.deepEqual(
    [1, 2, 3].map((id) => book.queueOf(id)?.count),
    [2, 2, 2],
  );
  assert.equal(book.queueOf(3)?.place[4], 31);
});

test("a factory's rally orders follow its queue", () => {
  const { source, book } = setup();
  book.update(list(7));
  source.answer(0, 2);
  book.update(list(7));
  assert.equal(book.queueOf(7)?.count, 2);
  assert.equal(book.queueOf(7)?.place[0], 70);
});

test("a unit no longer selected is forgotten; nothing selected asks for none", () => {
  const { source, book } = setup();
  book.update(list(5));
  source.answer(1);
  book.update(list(5));
  book.update(list());
  assert.equal(book.queueOf(5), null);
  assert.deepEqual(source.requests.at(-1), []);
});

test("an answer to the request from before a seek is not taken", () => {
  const { source, book } = setup();
  book.update(list(5)); // request 2
  book.restart(); // asked again: request 4
  source.answer(1, 0, 2);
  book.update(list(5));
  assert.equal(book.queueOf(5), null);
  source.answer(1, 0, 4);
  book.update(list(5));
  assert.equal(book.queueOf(5)?.count, 1);
});

test("after a restart no queue from before is kept", () => {
  const { source, book } = setup();
  book.update(list(5));
  source.answer(3);
  book.update(list(5));
  book.restart();
  assert.equal(book.queueOf(5), null);
  assert.deepEqual(source.requests.at(-1), [5]);
});
