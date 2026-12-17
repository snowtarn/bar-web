import assert from "node:assert/strict";
import { test } from "node:test";
import {
  OrdersAnswer as Answer,
  DetailsAnswer as Details,
  OrdersEntry as Entry,
  OrdersStatus,
  OrdersRequest as Request,
} from "../../../scene/dist/interface.js";
import { DetailsState } from "./details-track.ts";
import { OrdersAnswer, recordsPerUnit, shareRecords } from "./orders-answer.ts";

const LAYOUT = { ordersRequest: 64, orders: 512 };
const FIXED = Details.humanName - Details.status;

// A unit's recorded details: `queue` and `rally` commands written, each command's first parameter its index.
function recorded(queue: number, rally: number): Uint8Array {
  const bytes = new Uint8Array(FIXED + (queue + rally) * 32);
  const words = new Uint32Array(bytes.buffer);
  const word = (field: number) => (field - Details.status) / 4;
  words[word(Details.commandCount)] = queue;
  words[word(Details.commandsWritten)] = queue;
  words[word(Details.rallyCount)] = rally;
  words[word(Details.rallyWritten)] = rally;
  const floats = new Float32Array(bytes.buffer);
  for (let i = 0; i < queue + rally; i++) floats[FIXED / 4 + i * 8 + 3] = i;
  return bytes;
}

function setup(units: Record<number, Uint8Array>) {
  const buffer = new ArrayBuffer(LAYOUT.orders + Answer.bytes);
  const state = new DetailsState();
  for (const [id, bytes] of Object.entries(units)) state.units.set(Number(id), bytes);
  const answer = new OrdersAnswer(buffer, LAYOUT, state);
  const u32 = new Uint32Array(buffer);
  const ask = (sequence: number, ids: number[]) => {
    u32[LAYOUT.ordersRequest / 4] = sequence;
    u32[(LAYOUT.ordersRequest + Request.count) / 4] = ids.length;
    u32.set(ids, (LAYOUT.ordersRequest + Request.unitIds) / 4);
  };
  const view = new DataView(buffer);
  const entry = (i: number) => {
    const at = LAYOUT.orders + Answer.entries + i * Entry.bytes;
    return {
      unitId: view.getUint32(at + Entry.unitId, true),
      first: view.getUint16(at + Entry.first, true),
      written: view.getUint16(at + Entry.commandsWritten, true),
      rally: view.getUint8(at + Entry.rallyWritten),
      status: view.getUint8(at + Entry.status),
    };
  };
  const word = (field: number) => u32[(LAYOUT.orders + field) / 4];
  const param = (record: number) =>
    view.getFloat32(LAYOUT.orders + Answer.pool + record * 32 + 12, true);
  return { answer, ask, entry, word, param };
}

test("rally orders get room first, the queue the rest", () => {
  assert.deepEqual(shareRecords(112, 200, 2), {
    commandCount: 200,
    commandsWritten: 110,
    rallyCount: 2,
    rallyWritten: 2,
  });
  assert.equal(shareRecords(112, 200, 40).rallyWritten, 16);
});

test("each unit's share of the pool shrinks with the units asked for", () => {
  assert.deepEqual([recordsPerUnit(1), recordsPerUnit(18), recordsPerUnit(64)], [112, 112, 32]);
});

test("a request is answered from the details state, unit by unit in one pool", () => {
  const { answer, ask, entry, word, param } = setup({ 1: recorded(3, 2), 2: recorded(5, 0) });
  answer.reset(10);
  ask(2, [1, 9, 2]);
  assert.equal(answer.readRequest(10), true);
  assert.equal(word(Answer.count), 3);
  assert.equal(word(Answer.recordsWritten), 10);
  assert.deepEqual(entry(0), {
    unitId: 1,
    first: 0,
    written: 3,
    rally: 2,
    status: OrdersStatus.Ok,
  });
  assert.deepEqual(entry(1), {
    unitId: 9,
    first: 5,
    written: 0,
    rally: 0,
    status: OrdersStatus.NoUnit,
  });
  assert.deepEqual(entry(2), {
    unitId: 2,
    first: 5,
    written: 5,
    rally: 0,
    status: OrdersStatus.Ok,
  });
  assert.deepEqual([param(3), param(4), param(5)], [3, 4, 0]); // unit 1's rally orders, then unit 2's queue
});

test("the answer follows the details of the units asked for, and only theirs", () => {
  const { answer, ask, word } = setup({ 1: recorded(3, 0), 2: recorded(1, 0) });
  answer.reset(10);
  ask(2, [1]);
  answer.readRequest(10);
  const sequence = word(Answer.sequence);
  answer.changed({ frame: 20, units: [{ id: 2, bytes: recorded(2, 0) }], gone: [] });
  assert.equal(word(Answer.sequence), sequence);
  answer.changed({ frame: 30, units: [], gone: [1] });
  assert.equal(word(Answer.frame), 30);
});

test("the pool and record size are written once the block has an orders answer", () => {
  const { word } = setup({});
  assert.deepEqual([word(Answer.poolOffset), word(Answer.commandBytes)], [Answer.pool, 32]);
});
